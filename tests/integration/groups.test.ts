// nexxo-fp: a35e2547
import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { auditEvents, expenseShares, expenses, invites, members, settlements, voids } from "@/db/schema";
import { POST as createGroupRoute } from "@/app/api/groups/route";
import { POST as createInviteRoute } from "@/app/api/groups/[id]/invites/route";
import { POST as joinRoute } from "@/app/api/invites/[token]/join/route";
import { createGroup, listGroupsWithBalance } from "@/server/groups";
import { apiRequest, createGroupWithMembers, createSession, createUser } from "./helpers";

const db = getDb();
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const idParams = (id: string) => ({ params: Promise.resolve({ id }) });
const tokenParams = (token: string) => ({ params: Promise.resolve({ token }) });
const noParams = { params: Promise.resolve({}) };

const postGroup = (token: string, body: unknown) =>
  createGroupRoute(apiRequest("/api/groups", { body, token }), noParams);
const postInvite = (groupId: string, token: string) =>
  createInviteRoute(apiRequest(`/api/groups/${groupId}/invites`, { token }), idParams(groupId));
const postJoin = (inviteToken: string, token: string) =>
  joinRoute(apiRequest(`/api/invites/${inviteToken}/join`, { token }), tokenParams(inviteToken));

const countAudit = async (groupId: string, type: string) => {
  const [r] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(auditEvents)
    .where(and(eq(auditEvents.groupId, groupId), eq(auditEvents.type, type)));
  return r.c;
};
const countMembers = async (groupId: string) => {
  const [r] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(members)
    .where(eq(members.groupId, groupId));
  return r.c;
};

async function insertExpense(
  groupId: string,
  payerId: string,
  amount: number,
  shares: [string, number][],
) {
  const [e] = await db
    .insert(expenses)
    .values({
      groupId,
      payerId,
      description: "dinner",
      amount,
      spentOn: "2026-01-01",
      splitType: "exact",
      createdBy: payerId,
    })
    .returning({ id: expenses.id });
  await db
    .insert(expenseShares)
    .values(shares.map(([userId, a]) => ({ expenseId: e.id, groupId, userId, amount: a })));
  return e.id;
}

afterAll(async () => {
  await (db as unknown as { $client: Pool }).$client.end();
});

describe("POST /api/groups", () => {
  let token: string;
  let userId: string;

  beforeAll(async () => {
    userId = (await createUser()).id;
    token = await createSession(userId);
  });

  it("creates a group, adds creator as member and writes audit events", async () => {
    const res = await postGroup(token, { name: "Trip", currency: "USD" });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ name: "Trip", currency: "USD" });

    const rows = await db.select().from(members).where(eq(members.groupId, body.id));
    expect(rows.map((m) => m.userId)).toEqual([userId]);
    expect(await countAudit(body.id, "group.created")).toBe(1);
    expect(await countAudit(body.id, "member.joined")).toBe(1);
  });

  it("trims the name", async () => {
    const res = await postGroup(token, { name: "  Padded  ", currency: "USD" });
    expect(res.status).toBe(201);
    expect((await res.json()).name).toBe("Padded");
  });

  it("rejects an unsupported currency with 400", async () => {
    const res = await postGroup(token, { name: "Coins", currency: "BTC" });
    expect(res.status).toBe(400);
  });

  it("rejects an empty name with 400", async () => {
    const res = await postGroup(token, { name: "", currency: "USD" });
    expect(res.status).toBe(400);
  });

  it("rejects a whitespace-only name with 400", async () => {
    const res = await postGroup(token, { name: "   ", currency: "USD" });
    expect(res.status).toBe(400);
  });

  it("returns 401 without a session", async () => {
    const res = await createGroupRoute(
      apiRequest("/api/groups", { body: { name: "X", currency: "USD" } }),
      noParams,
    );
    expect(res.status).toBe(401);
  });
});

describe("POST /api/groups/[id]/invites", () => {
  it("lets a member create an invite and returns a url with the token", async () => {
    const { groupId, userIds } = await createGroupWithMembers(1);
    const token = await createSession(userIds[0]);
    const res = await postInvite(groupId, token);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.token).toBeTruthy();
    expect(body.url).toContain(body.token);
    expect(body.url).toContain("/invite/");
  });

  it("returns 404 for a non-member", async () => {
    const { groupId } = await createGroupWithMembers(1);
    const token = await createSession((await createUser()).id);
    const res = await postInvite(groupId, token);
    expect(res.status).toBe(404);
    const rows = await db.select().from(invites).where(eq(invites.groupId, groupId));
    expect(rows).toHaveLength(0);
  });

  it("stores only the sha256 hash of the token", async () => {
    const { groupId, userIds } = await createGroupWithMembers(1);
    const token = await createSession(userIds[0]);
    const { token: inviteToken } = await (await postInvite(groupId, token)).json();

    const rows = await db.select().from(invites).where(eq(invites.groupId, groupId));
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(sha256(inviteToken));
    const [raw] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(invites)
      .where(eq(invites.tokenHash, inviteToken));
    expect(raw.c).toBe(0);
  });
});

describe("POST /api/invites/[token]/join", () => {
  let groupId: string;
  let ownerId: string;
  let inviteToken: string;

  beforeAll(async () => {
    const g = await createGroupWithMembers(1);
    groupId = g.groupId;
    ownerId = g.userIds[0];
    const res = await postInvite(groupId, await createSession(ownerId));
    inviteToken = (await res.json()).token;
  });

  it("adds a non-member and writes one member.joined audit", async () => {
    const joiner = await createUser();
    const before = await countAudit(groupId, "member.joined");
    const res = await postJoin(inviteToken, await createSession(joiner.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ groupId });

    const [m] = await db
      .select()
      .from(members)
      .where(and(eq(members.groupId, groupId), eq(members.userId, joiner.id)));
    expect(m).toBeDefined();
    expect(await countAudit(groupId, "member.joined")).toBe(before + 1);
  });

  it("is idempotent for an existing member", async () => {
    const joiner = await createUser();
    const t = await createSession(joiner.id);
    await postJoin(inviteToken, t);
    const membersBefore = await countMembers(groupId);
    const auditBefore = await countAudit(groupId, "member.joined");

    const res = await postJoin(inviteToken, t);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ groupId });
    expect(await countMembers(groupId)).toBe(membersBefore);
    expect(await countAudit(groupId, "member.joined")).toBe(auditBefore);
  });

  it("returns 404 for an unknown token", async () => {
    const t = await createSession((await createUser()).id);
    const res = await postJoin(`unknown-${randomUUID()}`, t);
    expect(res.status).toBe(404);
  });

  it("returns 404 for an invite older than 7 days and does not add the member", async () => {
    const expiredToken = `expired-${randomUUID()}`;
    await db.insert(invites).values({
      groupId,
      tokenHash: sha256(expiredToken),
      createdBy: ownerId,
      createdAt: sql`now() - interval '8 days'` as unknown as Date,
    });
    const joiner = await createUser();
    const before = await countMembers(groupId);
    const res = await postJoin(expiredToken, await createSession(joiner.id));
    expect(res.status).toBe(404);
    expect(await countMembers(groupId)).toBe(before);
  });

  it("returns 401 without a session", async () => {
    const res = await joinRoute(
      apiRequest(`/api/invites/${inviteToken}/join`),
      tokenParams(inviteToken),
    );
    expect(res.status).toBe(401);
  });
});

describe("listGroupsWithBalance", () => {
  it("returns an empty list for a user with no groups", async () => {
    const u = await createUser();
    expect(await listGroupsWithBalance(db, u.id)).toEqual([]);
  });

  it("returns balance 0 for a fresh group", async () => {
    const u = await createUser();
    const g = await createGroup(db, u.id, "Fresh", "USD");
    const list = await listGroupsWithBalance(db, u.id);
    expect(list).toEqual([{ id: g.id, name: "Fresh", currency: "USD", balance: 0 }]);
  });

  it("computes net balance per user from expenses and shares", async () => {
    const { groupId, userIds } = await createGroupWithMembers(2);
    const [a, b] = userIds;
    await insertExpense(groupId, a, 1000, [
      [a, 500],
      [b, 500],
    ]);

    const forA = (await listGroupsWithBalance(db, a)).find((g) => g.id === groupId);
    const forB = (await listGroupsWithBalance(db, b)).find((g) => g.id === groupId);
    expect(forA?.balance).toBe(500);
    expect(forB?.balance).toBe(-500);
  });

  it("excludes voided expenses", async () => {
    const { groupId, userIds } = await createGroupWithMembers(2);
    const [a, b] = userIds;
    const expenseId = await insertExpense(groupId, a, 1000, [
      [a, 500],
      [b, 500],
    ]);
    await db.insert(voids).values({ groupId, expenseId, voidedBy: a });

    const forA = (await listGroupsWithBalance(db, a)).find((g) => g.id === groupId);
    const forB = (await listGroupsWithBalance(db, b)).find((g) => g.id === groupId);
    expect(forA?.balance).toBe(0);
    expect(forB?.balance).toBe(0);
  });

  it("nets a settlement against the balances", async () => {
    const { groupId, userIds } = await createGroupWithMembers(2);
    const [a, b] = userIds;
    await insertExpense(groupId, a, 1000, [
      [a, 500],
      [b, 500],
    ]);
    await db.insert(settlements).values({ groupId, fromUser: b, toUser: a, amount: 500, createdBy: b });

    const forA = (await listGroupsWithBalance(db, a)).find((g) => g.id === groupId);
    const forB = (await listGroupsWithBalance(db, b)).find((g) => g.id === groupId);
    expect(forA?.balance).toBe(0);
    expect(forB?.balance).toBe(0);
  });

  it("ignores a voided settlement", async () => {
    const { groupId, userIds } = await createGroupWithMembers(2);
    const [a, b] = userIds;
    await insertExpense(groupId, a, 1000, [
      [a, 500],
      [b, 500],
    ]);
    const [s] = await db
      .insert(settlements)
      .values({ groupId, fromUser: b, toUser: a, amount: 500, createdBy: b })
      .returning({ id: settlements.id });
    await db.insert(voids).values({ groupId, settlementId: s.id, voidedBy: b });

    const forA = (await listGroupsWithBalance(db, a)).find((g) => g.id === groupId);
    const forB = (await listGroupsWithBalance(db, b)).find((g) => g.id === groupId);
    expect(forA?.balance).toBe(500);
    expect(forB?.balance).toBe(-500);
  });

  it("lists only the user's own groups", async () => {
    const mine = await createGroupWithMembers(1);
    const other = await createGroupWithMembers(1);
    const ids = (await listGroupsWithBalance(db, mine.userIds[0])).map((g) => g.id);
    expect(ids).toContain(mine.groupId);
    expect(ids).not.toContain(other.groupId);
  });
});
