// nexxo-fp: 660e97a4
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { type Db, getDb } from "@/db/client";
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

const db = getDb();

afterAll(async () => {
  await (db as unknown as { $client: Pool }).$client.end();
});

async function errorText(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    return `${err.message} | ${err.cause?.message ?? ""}`;
  }
  throw new Error("expected rejection, but statement succeeded");
}

async function seedGroup(memberCount = 2) {
  const userIds: string[] = [];
  for (let i = 0; i < memberCount; i++) {
    const [u] = await db
      .insert(users)
      .values({ email: `${randomUUID()}@example.test` })
      .returning();
    userIds.push(u.id);
  }
  const [g] = await db
    .insert(groups)
    .values({ name: "g", currency: "USD", createdBy: userIds[0] })
    .returning();
  await db
    .insert(members)
    .values(userIds.map((userId) => ({ groupId: g.id, userId })));
  return { groupId: g.id, userIds };
}

async function addExpense(groupId: string, payerId: string, shareUsers: string[]) {
  const [e] = await db
    .insert(expenses)
    .values({
      groupId,
      payerId,
      description: "dinner",
      amount: 1000,
      spentOn: "2026-01-01",
      splitType: "equal",
      createdBy: payerId,
    })
    .returning();
  await db.insert(expenseShares).values(
    shareUsers.map((userId) => ({
      expenseId: e.id,
      groupId,
      userId,
      amount: 500,
    })),
  );
  return e;
}

async function addSettlement(groupId: string, from: string, to: string) {
  const [s] = await db
    .insert(settlements)
    .values({ groupId, fromUser: from, toUser: to, amount: 300, createdBy: from })
    .returning();
  return s;
}

describe("append-only triggers", () => {
  const tables = [
    "expenses",
    "expense_shares",
    "settlements",
    "voids",
    "audit_events",
  ] as const;

  async function seedAllTables() {
    const { groupId, userIds } = await seedGroup();
    await addExpense(groupId, userIds[0], userIds);
    await addSettlement(groupId, userIds[1], userIds[0]);
    const s2 = await addSettlement(groupId, userIds[0], userIds[1]);
    await db.insert(voids).values({
      groupId,
      settlementId: s2.id,
      voidedBy: userIds[0],
    });
    await db.insert(auditEvents).values({
      groupId,
      actorId: userIds[0],
      type: "test",
      payload: {},
    });
    return { groupId };
  }

  const updates: Record<(typeof tables)[number], string> = {
    expenses: "SET description = 'x'",
    expense_shares: "SET amount = 1",
    settlements: "SET amount = 1",
    voids: "SET voided_by = voided_by",
    audit_events: "SET type = 'x'",
  };

  describe.each(tables)("%s", (table) => {
    it("rejects UPDATE", async () => {
      const { groupId } = await seedAllTables();
      const text = await errorText(
        db.execute(
          sql.raw(`UPDATE ${table} ${updates[table]} WHERE group_id = '${groupId}'`),
        ),
      );
      expect(text).toContain(`table ${table} is append-only: UPDATE`);
    });

    it("rejects DELETE", async () => {
      const { groupId } = await seedAllTables();
      const text = await errorText(
        db.execute(sql.raw(`DELETE FROM ${table} WHERE group_id = '${groupId}'`)),
      );
      expect(text).toContain(`table ${table} is append-only: DELETE`);
    });

    it("rejects TRUNCATE", async () => {
      await seedAllTables();
      const text = await errorText(
        db.execute(sql.raw(`TRUNCATE TABLE ${table} CASCADE`)),
      );
      expect(text).toContain(`table ${table} is append-only: TRUNCATE`);
    });
  });

  describe("groups", () => {
    it("rejects UPDATE of name", async () => {
      const { groupId } = await seedGroup();
      const text = await errorText(
        db.execute(sql`UPDATE groups SET name = 'renamed' WHERE id = ${groupId}`),
      );
      expect(text).toContain("table groups is append-only: UPDATE");
    });

    it("rejects currency change", async () => {
      const { groupId } = await seedGroup();
      const text = await errorText(
        db.execute(sql`UPDATE groups SET currency = 'EUR' WHERE id = ${groupId}`),
      );
      expect(text).toContain("table groups is append-only: UPDATE");
    });

    it("rejects DELETE", async () => {
      const { groupId } = await seedGroup();
      const text = await errorText(
        db.execute(sql`DELETE FROM groups WHERE id = ${groupId}`),
      );
      expect(text).toContain("table groups is append-only: DELETE");
    });
  });
});

describe("constraints", () => {
  it("rejects a void in group B referencing an expense of group A", async () => {
    const a = await seedGroup();
    const b = await seedGroup();
    const e = await addExpense(a.groupId, a.userIds[0], a.userIds);
    const text = await errorText(
      db.insert(voids).values({
        groupId: b.groupId,
        expenseId: e.id,
        voidedBy: b.userIds[0],
      }),
    );
    expect(text).toContain("voids_group_id_expense_id_expenses_fk");
  });

  it("rejects an expense_share with group_id B for an expense of A", async () => {
    const a = await seedGroup();
    const b = await seedGroup();
    const e = await addExpense(a.groupId, a.userIds[0], [a.userIds[0]]);
    const text = await errorText(
      db.insert(expenseShares).values({
        expenseId: e.id,
        groupId: b.groupId,
        userId: b.userIds[0],
        amount: 1,
      }),
    );
    expect(text).toContain("expense_shares_group_id_expense_id_expenses_fk");
  });

  it("rejects an expense whose payer is not a group member", async () => {
    const a = await seedGroup();
    const outsider = await seedGroup(1);
    const text = await errorText(
      db.insert(expenses).values({
        groupId: a.groupId,
        payerId: outsider.userIds[0],
        description: "x",
        amount: 100,
        spentOn: "2026-01-01",
        splitType: "equal",
        createdBy: a.userIds[0],
      }),
    );
    expect(text).toContain("expenses_group_id_payer_id_members_fk");
  });

  it("rejects a second void of the same expense", async () => {
    const { groupId, userIds } = await seedGroup();
    const e = await addExpense(groupId, userIds[0], userIds);
    await db
      .insert(voids)
      .values({ groupId, expenseId: e.id, voidedBy: userIds[0] });
    const text = await errorText(
      db.insert(voids).values({ groupId, expenseId: e.id, voidedBy: userIds[1] }),
    );
    expect(text).toContain("voids_expense_id_unique");
  });

  it("rejects an unsafe amount in the money codec before it reaches the database", async () => {
    const { groupId, userIds } = await seedGroup();
    await expect(
      db.insert(settlements).values({
        groupId,
        fromUser: userIds[0],
        toUser: userIds[1],
        amount: Number.MAX_SAFE_INTEGER + 1,
        createdBy: userIds[0],
      }),
    ).rejects.toThrow(RangeError);
  });

  describe.each([
    ["expenses", "expenses_amount_check"],
    ["expense_shares", "expense_shares_amount_check"],
    ["settlements", "settlements_amount_check"],
  ] as const)("%s amount upper bound", (table, constraint) => {
    it("rejects an amount above MAX_SAFE_INTEGER written without the codec", async () => {
      const { groupId, userIds } = await seedGroup();
      const e = await addExpense(groupId, userIds[0], [userIds[0]]);
      const unsafe = "9007199254740992";
      const statements = {
        expenses: sql`INSERT INTO expenses (group_id, payer_id, description, amount, spent_on, split_type, created_by)
          VALUES (${groupId}, ${userIds[0]}, 'x', ${unsafe}::bigint, '2026-01-01', 'equal', ${userIds[0]})`,
        expense_shares: sql`INSERT INTO expense_shares (expense_id, group_id, user_id, amount)
          VALUES (${e.id}, ${groupId}, ${userIds[1]}, ${unsafe}::bigint)`,
        settlements: sql`INSERT INTO settlements (group_id, from_user, to_user, amount, created_by)
          VALUES (${groupId}, ${userIds[0]}, ${userIds[1]}, ${unsafe}::bigint, ${userIds[0]})`,
      };
      const text = await errorText(db.execute(statements[table]));
      expect(text).toContain(constraint);
    });
  });

  it("accepts a zero expense share", async () => {
    const { groupId, userIds } = await seedGroup();
    const e = await addExpense(groupId, userIds[0], [userIds[0]]);
    await db
      .insert(expenseShares)
      .values({ expenseId: e.id, groupId, userId: userIds[1], amount: 0 });
  });
});

describe("loadActiveLedger", () => {
  it("excludes voided expenses, their shares and voided settlements", async () => {
    const { groupId, userIds } = await seedGroup();
    const kept = await addExpense(groupId, userIds[0], userIds);
    const voided = await addExpense(groupId, userIds[1], userIds);
    const keptSettlement = await addSettlement(groupId, userIds[0], userIds[1]);
    const voidedSettlement = await addSettlement(groupId, userIds[1], userIds[0]);
    await db.insert(voids).values([
      { groupId, expenseId: voided.id, voidedBy: userIds[0] },
      { groupId, settlementId: voidedSettlement.id, voidedBy: userIds[0] },
    ]);

    const ledger = (await loadActiveLedger(db, [groupId])).get(groupId);

    expect(ledger?.expenses.map((e) => e.id)).toEqual([kept.id]);
    expect(ledger?.shares).toHaveLength(2);
    expect(ledger?.shares.every((s) => s.expenseId === kept.id)).toBe(true);
    expect(ledger?.settlements.map((s) => s.id)).toEqual([keptSettlement.id]);
    expect(ledger?.expenses[0].amount).toBe(1000);
  });

  it("keeps ledgers separate per group", async () => {
    const a = await seedGroup();
    const b = await seedGroup();
    const ea = await addExpense(a.groupId, a.userIds[0], a.userIds);
    const eb = await addExpense(b.groupId, b.userIds[0], b.userIds);

    const map = await loadActiveLedger(db, [a.groupId, b.groupId]);

    expect(map.get(a.groupId)?.expenses.map((e) => e.id)).toEqual([ea.id]);
    expect(map.get(b.groupId)?.expenses.map((e) => e.id)).toEqual([eb.id]);
  });

  it("returns an empty entry for a group with no records", async () => {
    const { groupId } = await seedGroup();
    const map = await loadActiveLedger(db, [groupId]);
    expect(map.get(groupId)).toEqual({ expenses: [], shares: [], settlements: [] });
  });

  it("returns an empty map for no groups", async () => {
    expect((await loadActiveLedger(db, [])).size).toBe(0);
  });

  it("reads expenses, shares and settlements in one repeatable-read snapshot", async () => {
    const { groupId, userIds } = await seedGroup();
    const e = await addExpense(groupId, userIds[0], userIds);
    const configs: unknown[] = [];
    const spy = {
      select: (() => {
        throw new Error("ledger read outside the snapshot transaction");
      }) as Db["select"],
      transaction: ((fn, config) => {
        configs.push(config);
        return db.transaction(fn, config);
      }) as Db["transaction"],
    } as Pick<Db, "select" | "transaction"> as Db;

    const ledger = (await loadActiveLedger(spy, [groupId])).get(groupId);

    expect(configs).toEqual([
      { isolationLevel: "repeatable read", accessMode: "read only" },
    ]);
    expect(ledger?.expenses.map((x) => x.id)).toEqual([e.id]);
    expect(ledger?.shares).toHaveLength(2);
  });
});
