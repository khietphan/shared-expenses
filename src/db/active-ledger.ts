// nexxo-fp: 822047e2
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "./client";
import { expenseShares, expenses, settlements, voids } from "./schema";

export type LedgerExpense = typeof expenses.$inferSelect;
export type LedgerShare = typeof expenseShares.$inferSelect;
export type LedgerSettlement = typeof settlements.$inferSelect;

export type ActiveLedger = {
  expenses: LedgerExpense[];
  shares: LedgerShare[];
  settlements: LedgerSettlement[];
};

export async function loadActiveLedger(
  db: Db,
  groupIds: string[],
): Promise<Map<string, ActiveLedger>> {
  const result = new Map<string, ActiveLedger>();
  if (groupIds.length === 0) return result;
  for (const id of groupIds) {
    result.set(id, { expenses: [], shares: [], settlements: [] });
  }

  // One repeatable-read snapshot so a concurrent void cannot split an expense
  // from its shares. If `db` is already a transaction, drizzle opens a
  // savepoint instead and the caller's isolation level applies.
  const [expenseRows, shareRows, settlementRows] = await db.transaction(
    (tx) =>
      Promise.all([
        tx
          .select({ row: expenses })
          .from(expenses)
          .leftJoin(voids, eq(voids.expenseId, expenses.id))
          .where(and(inArray(expenses.groupId, groupIds), isNull(voids.id))),
        tx
          .select({ row: expenseShares })
          .from(expenseShares)
          .innerJoin(expenses, eq(expenses.id, expenseShares.expenseId))
          .leftJoin(voids, eq(voids.expenseId, expenses.id))
          .where(and(inArray(expenseShares.groupId, groupIds), isNull(voids.id))),
        tx
          .select({ row: settlements })
          .from(settlements)
          .leftJoin(voids, eq(voids.settlementId, settlements.id))
          .where(and(inArray(settlements.groupId, groupIds), isNull(voids.id))),
      ]),
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );

  for (const { row } of expenseRows) result.get(row.groupId)?.expenses.push(row);
  for (const { row } of shareRows) result.get(row.groupId)?.shares.push(row);
  for (const { row } of settlementRows) {
    result.get(row.groupId)?.settlements.push(row);
  }
  return result;
}
