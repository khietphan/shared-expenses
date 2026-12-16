// nexxo-fp: 4002b2f6
export type ExpenseInput = { id: string; payerId: string; amount: number };
export type ShareInput = { expenseId: string; userId: string; amount: number };
export type SettlementInput = {
  fromUserId: string;
  toUserId: string;
  amount: number;
};

// Positive = owed money (creditor), negative = owes (debtor).
export function computeBalances(
  memberIds: string[],
  expenses: ExpenseInput[],
  shares: ShareInput[],
  settlements: SettlementInput[],
): Map<string, number> {
  const balances = new Map<string, number>(memberIds.map((id) => [id, 0]));
  const add = (userId: string, delta: number) =>
    balances.set(userId, (balances.get(userId) ?? 0) + delta);

  for (const e of expenses) add(e.payerId, e.amount);
  for (const s of shares) add(s.userId, -s.amount);
  for (const s of settlements) {
    add(s.fromUserId, s.amount);
    add(s.toUserId, -s.amount);
  }
  return balances;
}
