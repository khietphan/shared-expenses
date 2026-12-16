// nexxo-fp: 2d0df670
export type Transfer = { fromUserId: string; toUserId: string; amount: number };

// Largest absolute balance first; ties by ascending user id (code-unit order).
const byMagnitude = (a: [string, number], b: [string, number]) =>
  Math.abs(b[1]) - Math.abs(a[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

export function settlementPlan(balances: Map<string, number>): Transfer[] {
  const entries = [...balances];
  const debtors = entries.filter(([, v]) => v < 0).sort(byMagnitude);
  const creditors = entries.filter(([, v]) => v > 0).sort(byMagnitude);
  const transfers: Transfer[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    const debtor = debtors[0];
    const creditor = creditors[0];
    const amount = Math.min(-debtor[1], creditor[1]);
    transfers.push({ fromUserId: debtor[0], toUserId: creditor[0], amount });
    debtor[1] += amount;
    creditor[1] -= amount;
    if (debtor[1] === 0) debtors.shift();
    if (creditor[1] === 0) creditors.shift();
    debtors.sort(byMagnitude);
    creditors.sort(byMagnitude);
  }
  return transfers;
}
