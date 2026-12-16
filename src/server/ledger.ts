// nexxo-fp: bc24743f
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { loadActiveLedger } from "@/db/active-ledger";
import {
  auditEvents,
  expenseShares,
  expenses,
  groups,
  members,
  settlements,
  users,
  voids,
} from "@/db/schema";
import { computeBalances } from "@/domain/balances";
import { CURRENCIES, ValidationError, parseAmount } from "@/domain/money";
import { settlementPlan } from "@/domain/plan";
import { allocateEqual, validateExact, type Share } from "@/domain/split";
import { AlreadyVoided, NotFound } from "@/server/http/errors";

type Ctx = { groupId: string; userId: string };

const uuid = z.uuid().transform((s) => s.toLowerCase());

export const expenseInput = z.object({
  description: z.string().trim().min(1).max(200),
  amount: z.string(),
  payerId: uuid,
  spentOn: z.iso.date(),
  participantIds: z.array(uuid).max(100),
  splitType: z.enum(["equal", "exact"]),
  shares: z.array(z.object({ userId: uuid, amount: z.string() })).max(100).optional(),
});

export const settlementInput = z.object({
  fromUserId: uuid,
  toUserId: uuid,
  amount: z.string(),
});

export const voidInput = z.object({
  type: z.enum(["expense", "settlement"]),
  id: uuid,
});

export type ExpenseInput = z.infer<typeof expenseInput>;
export type SettlementInput = z.infer<typeof settlementInput>;
export type VoidInput = z.infer<typeof voidInput>;

async function groupExponent(db: Db, groupId: string): Promise<number> {
  const [group] = await db
    .select({ currency: groups.currency })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  if (!group) throw new NotFound();
  return CURRENCIES[group.currency as keyof typeof CURRENCIES].exponent;
}

async function requireAllMembers(db: Db, groupId: string, ids: string[]): Promise<void> {
  const rows = await db
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.groupId, groupId), inArray(members.userId, ids)));
  const found = new Set(rows.map((r) => r.userId));
  if (ids.some((id) => !found.has(id))) throw new ValidationError("User is not a group member");
}

async function audit(db: Db, ctx: Ctx, type: string, payload: unknown): Promise<void> {
  await db
    .insert(auditEvents)
    .values({ groupId: ctx.groupId, actorId: ctx.userId, type, payload });
}

export async function createExpense(conn: Db, ctx: Ctx, input: ExpenseInput) {
  return conn.transaction(async (db) => {
    const exponent = await groupExponent(db, ctx.groupId);
    const total = parseAmount(input.amount, exponent);
    let shares: Share[];
    if (input.splitType === "equal") {
      shares = allocateEqual(total, input.participantIds);
    } else {
      if (!input.shares) throw new ValidationError("Shares required for exact split");
      shares = validateExact(
        total,
        input.participantIds,
        input.shares.map((s) => ({ userId: s.userId, amount: parseAmount(s.amount, exponent) })),
      );
    }
    await requireAllMembers(db, ctx.groupId, [
      ...new Set([input.payerId, ...input.participantIds]),
    ]);

    const [expense] = await db
      .insert(expenses)
      .values({
        groupId: ctx.groupId,
        payerId: input.payerId,
        description: input.description,
        amount: total,
        spentOn: input.spentOn,
        splitType: input.splitType,
        createdBy: ctx.userId,
      })
      .returning();
    const shareRows = await db
      .insert(expenseShares)
      .values(
        shares.map((s) => ({
          expenseId: expense.id,
          groupId: ctx.groupId,
          userId: s.userId,
          amount: s.amount,
        })),
      )
      .returning();
    const created = { ...expense, shares: shareRows };
    await audit(db, ctx, "expense.created", created);
    return created;
  });
}

export async function createSettlement(conn: Db, ctx: Ctx, input: SettlementInput) {
  return conn.transaction(async (db) => {
    if (input.fromUserId === input.toUserId) {
      throw new ValidationError("Cannot settle with yourself");
    }
    const exponent = await groupExponent(db, ctx.groupId);
    const amount = parseAmount(input.amount, exponent);
    await requireAllMembers(db, ctx.groupId, [input.fromUserId, input.toUserId]);
    const [settlement] = await db
      .insert(settlements)
      .values({
        groupId: ctx.groupId,
        fromUser: input.fromUserId,
        toUser: input.toUserId,
        amount,
        createdBy: ctx.userId,
      })
      .returning();
    await audit(db, ctx, "settlement.created", settlement);
    return settlement;
  });
}

export async function voidRecord(conn: Db, ctx: Ctx, input: VoidInput) {
  return conn.transaction(async (db) => {
    const table = input.type === "expense" ? expenses : settlements;
    const [target] = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, input.id), eq(table.groupId, ctx.groupId)))
      .limit(1);
    if (!target) throw new NotFound();
    const [row] = await db
      .insert(voids)
      .values({
        groupId: ctx.groupId,
        expenseId: input.type === "expense" ? input.id : null,
        settlementId: input.type === "settlement" ? input.id : null,
        voidedBy: ctx.userId,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new AlreadyVoided();
    await audit(db, ctx, `${input.type}.voided`, row);
    return row;
  });
}

// All reads share one repeatable-read snapshot so `voided` flags agree with
// balances/plan. A caller passing a transaction must run it at repeatable read.
export async function getGroupView(conn: Db, groupId: string) {
  const [memberRows, expenseRows, shareRows, settlementRows, voidRows, activity, ledger] =
    await conn.transaction(
      (db) =>
        Promise.all([
          db
            .select({ userId: users.id, displayName: users.displayName, email: users.email })
            .from(members)
            .innerJoin(users, eq(users.id, members.userId))
            .where(eq(members.groupId, groupId)),
          db
            .select()
            .from(expenses)
            .where(eq(expenses.groupId, groupId))
            .orderBy(desc(expenses.createdAt), desc(expenses.id)),
          db.select().from(expenseShares).where(eq(expenseShares.groupId, groupId)),
          db
            .select()
            .from(settlements)
            .where(eq(settlements.groupId, groupId))
            .orderBy(desc(settlements.createdAt), desc(settlements.id)),
          db.select().from(voids).where(eq(voids.groupId, groupId)),
          db
            .select()
            .from(auditEvents)
            .where(eq(auditEvents.groupId, groupId))
            .orderBy(desc(auditEvents.id)),
          loadActiveLedger(db, [groupId]),
        ]),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );

  const voidedIds = new Set(voidRows.map((v) => v.expenseId ?? v.settlementId));
  const sharesByExpense = new Map<string, typeof shareRows>();
  for (const s of shareRows) {
    const list = sharesByExpense.get(s.expenseId);
    if (list) list.push(s);
    else sharesByExpense.set(s.expenseId, [s]);
  }
  const active = ledger.get(groupId);
  const balances = computeBalances(
    memberRows.map((m) => m.userId),
    (active?.expenses ?? []).map((e) => ({ id: e.id, payerId: e.payerId, amount: e.amount })),
    (active?.shares ?? []).map((s) => ({
      expenseId: s.expenseId,
      userId: s.userId,
      amount: s.amount,
    })),
    (active?.settlements ?? []).map((s) => ({
      fromUserId: s.fromUser,
      toUserId: s.toUser,
      amount: s.amount,
    })),
  );

  return {
    members: memberRows,
    expenses: expenseRows.map((e) => ({
      ...e,
      shares: sharesByExpense.get(e.id) ?? [],
      voided: voidedIds.has(e.id),
    })),
    settlements: settlementRows.map((s) => ({ ...s, voided: voidedIds.has(s.id) })),
    balances: Object.fromEntries(balances),
    plan: settlementPlan(balances),
    activity,
  };
}
