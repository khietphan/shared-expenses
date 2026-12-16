// nexxo-fp: 4002b2f6
export type ExpenseInput = { id: string; payerId: string; amount: number };
export type ShareInput = { expenseId: string; userId: string; amount: number };
export type SettlementInput = {
  fromUserId: string;
  toUserId: string;
  amount: number;
};

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

// Positive = owed money (creditor), negative = owes (debtor).
// Sums in bigint so totals are exact; throws RangeError on a non-integer
// amount or a balance outside the safe-integer range.
export function computeBalances(
  memberIds: string[],
  expenses: ExpenseInput[],
  shares: ShareInput[],
  settlements: SettlementInput[],
): Map<string, number> {
  const totals = new Map<string, bigint>(memberIds.map((id) => [id, 0n]));
  const add = (userId: string, delta: bigint) =>
    totals.set(userId, (totals.get(userId) ?? 0n) + delta);

  for (const e of expenses) add(e.payerId, BigInt(e.amount));
  for (const s of shares) add(s.userId, -BigInt(s.amount));
  for (const s of settlements) {
    add(s.fromUserId, BigInt(s.amount));
    add(s.toUserId, -BigInt(s.amount));
  }

  const balances = new Map<string, number>();
  for (const [userId, total] of totals) {
    if (total > MAX_SAFE || total < -MAX_SAFE) {
      throw new RangeError(`Balance ${total} exceeds Number.MAX_SAFE_INTEGER`);
    }
    balances.set(userId, Number(total));
  }
  return balances;
}
