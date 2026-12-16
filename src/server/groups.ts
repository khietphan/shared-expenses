// nexxo-fp: fd43e1ca
import { randomBytes } from "node:crypto";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { loadActiveLedger } from "@/db/active-ledger";
import { auditEvents, groups, invites, members } from "@/db/schema";
import { computeBalances } from "@/domain/balances";
import type { Currency } from "@/domain/money";
import { NotFound } from "@/server/http/errors";
import { hashToken } from "@/server/auth/session";

const validInvite = (token: string) =>
  and(
    eq(invites.tokenHash, hashToken(token)),
    gt(invites.createdAt, sql`now() - interval '7 days'`),
  );

export async function createGroup(
  db: Db,
  userId: string,
  name: string,
  currency: Currency,
): Promise<{ id: string; name: string; currency: string }> {
  return db.transaction(async (tx) => {
    const [group] = await tx
      .insert(groups)
      .values({ name, currency, createdBy: userId })
      .returning();
    await tx.insert(members).values({ groupId: group.id, userId });
    await tx.insert(auditEvents).values([
      { groupId: group.id, actorId: userId, type: "group.created", payload: group },
      {
        groupId: group.id,
        actorId: userId,
        type: "member.joined",
        payload: { groupId: group.id, userId },
      },
    ]);
    return { id: group.id, name: group.name, currency: group.currency };
  });
}

export async function createInvite(db: Db, groupId: string, userId: string): Promise<string> {
  const token = randomBytes(16).toString("base64url");
  await db.insert(invites).values({ groupId, tokenHash: hashToken(token), createdBy: userId });
  return token;
}

export async function findInvite(
  db: Db,
  token: string,
): Promise<{ groupId: string; groupName: string } | null> {
  const [row] = await db
    .select({ groupId: groups.id, groupName: groups.name })
    .from(invites)
    .innerJoin(groups, eq(groups.id, invites.groupId))
    .where(validInvite(token))
    .limit(1);
  return row ?? null;
}

export async function joinByInvite(
  db: Db,
  token: string,
  userId: string,
): Promise<{ groupId: string }> {
  const [invite] = await db
    .select({ id: invites.id, groupId: invites.groupId })
    .from(invites)
    .where(validInvite(token))
    .limit(1);
  if (!invite) throw new NotFound();

  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(members)
      .values({ groupId: invite.groupId, userId })
      .onConflictDoNothing()
      .returning({ userId: members.userId });
    if (inserted.length === 0) return;
    await tx.insert(auditEvents).values({
      groupId: invite.groupId,
      actorId: userId,
      type: "member.joined",
      payload: { groupId: invite.groupId, userId, inviteId: invite.id },
    });
  });
  return { groupId: invite.groupId };
}

export async function listGroupsWithBalance(
  db: Db,
  userId: string,
): Promise<{ id: string; name: string; currency: string; balance: number }[]> {
  const mine = await db
    .select({ id: groups.id, name: groups.name, currency: groups.currency })
    .from(members)
    .innerJoin(groups, eq(groups.id, members.groupId))
    .where(eq(members.userId, userId))
    .orderBy(asc(groups.createdAt), asc(groups.id));
  if (mine.length === 0) return [];

  const ids = mine.map((g) => g.id);
  const [memberRows, ledgers] = await Promise.all([
    db
      .select({ groupId: members.groupId, userId: members.userId })
      .from(members)
      .where(inArray(members.groupId, ids)),
    loadActiveLedger(db, ids),
  ]);
  const memberIds = new Map<string, string[]>();
  for (const m of memberRows) {
    memberIds.set(m.groupId, [...(memberIds.get(m.groupId) ?? []), m.userId]);
  }

  return mine.map((g) => {
    const ledger = ledgers.get(g.id);
    const balances = computeBalances(
      memberIds.get(g.id) ?? [],
      ledger?.expenses ?? [],
      ledger?.shares ?? [],
      (ledger?.settlements ?? []).map((s) => ({
        fromUserId: s.fromUser,
        toUserId: s.toUser,
        amount: s.amount,
      })),
    );
    return { ...g, balance: balances.get(userId) ?? 0 };
  });
}
