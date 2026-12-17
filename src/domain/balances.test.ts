// nexxo-fp: 44e79f66
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  computeBalances,
  type ExpenseInput,
  type SettlementInput,
  type ShareInput,
} from "./balances";

describe("computeBalances", () => {
  it("computes balances for equal + exact expenses and a settlement", () => {
    const members = ["a", "b", "c", "d"];
    const expenses: ExpenseInput[] = [
      { id: "e1", payerId: "a", amount: 100 },
      { id: "e2", payerId: "b", amount: 60 },
    ];
    const shares: ShareInput[] = [
      // e1 equal split a,b,c: 34/33/33
      { expenseId: "e1", userId: "a", amount: 34 },
      { expenseId: "e1", userId: "b", amount: 33 },
      { expenseId: "e1", userId: "c", amount: 33 },
      // e2 exact split a,c
      { expenseId: "e2", userId: "a", amount: 10 },
      { expenseId: "e2", userId: "c", amount: 50 },
    ];
    const settlements: SettlementInput[] = [
      { fromUserId: "c", toUserId: "a", amount: 40 },
    ];

    const balances = computeBalances(members, expenses, shares, settlements);

    expect(Object.fromEntries(balances)).toEqual({ a: 16, b: 27, c: -43, d: 0 });
  });

  it("returns zero for every member when there is no activity", () => {
    const balances = computeBalances(["a", "b"], [], [], []);
    expect(Object.fromEntries(balances)).toEqual({ a: 0, b: 0 });
  });

  it("returns an empty map for no members and no activity", () => {
    expect(computeBalances([], [], [], []).size).toBe(0);
  });

  it("keeps exact totals when a running sum passes MAX_SAFE_INTEGER", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const expenses: ExpenseInput[] = [
      { id: "e1", payerId: "a", amount: max },
      { id: "e2", payerId: "a", amount: 2 },
    ];
    const shares: ShareInput[] = [
      { expenseId: "e1", userId: "a", amount: max },
      { expenseId: "e2", userId: "a", amount: 2 },
    ];
    const settlements: SettlementInput[] = [
      { fromUserId: "b", toUserId: "a", amount: max },
      { fromUserId: "b", toUserId: "a", amount: 2 },
      { fromUserId: "a", toUserId: "b", amount: max },
      { fromUserId: "a", toUserId: "b", amount: 2 },
    ];

    const balances = computeBalances(["a", "b"], expenses, shares, settlements);

    expect(Object.fromEntries(balances)).toEqual({ a: 0, b: 0 });
  });

  it("throws RangeError when a final balance exceeds MAX_SAFE_INTEGER", () => {
    const expenses: ExpenseInput[] = [
      { id: "e1", payerId: "a", amount: Number.MAX_SAFE_INTEGER },
      { id: "e2", payerId: "a", amount: 2 },
    ];
    expect(() => computeBalances(["a"], expenses, [], [])).toThrow(RangeError);
  });

  it("throws RangeError when a settlement pushes a balance out of range", () => {
    const settlements: SettlementInput[] = [
      { fromUserId: "a", toUserId: "b", amount: Number.MAX_SAFE_INTEGER },
      { fromUserId: "a", toUserId: "b", amount: 1 },
    ];
    expect(() => computeBalances(["a", "b"], [], [], settlements)).toThrow(
      RangeError,
    );
  });

  it("throws RangeError for a non-integer amount", () => {
    const expenses: ExpenseInput[] = [{ id: "e1", payerId: "a", amount: 1.5 }];
    expect(() => computeBalances(["a"], expenses, [], [])).toThrow(RangeError);
  });
});

const equalSplit = (total: number, ids: string[]): Map<string, number> => {
  const sorted = [...ids].sort();
  const base = Math.floor(total / sorted.length);
  const remainder = total % sorted.length;
  return new Map(sorted.map((id, i) => [id, base + (i < remainder ? 1 : 0)]));
};

const amount = fc.integer({ min: 1, max: 1_000_000_000 });

const expenseSpec = (n: number) =>
  fc.record({
    voided: fc.boolean(),
    payer: fc.nat(n - 1),
    kind: fc.constantFrom("equal", "exact"),
    total: amount,
    parts: fc.uniqueArray(
      fc.tuple(fc.nat(n - 1), fc.integer({ min: 1, max: 100_000_000 })),
      { selector: ([i]) => i, minLength: 1, maxLength: n },
    ),
  });

const settlementSpec = (n: number) =>
  fc.record({
    voided: fc.boolean(),
    from: fc.nat(n - 1),
    offset: fc.integer({ min: 1, max: n - 1 }),
    amount,
  });

const scenario = fc.integer({ min: 2, max: 6 }).chain((n) =>
  fc.record({
    n: fc.constant(n),
    expenses: fc.array(expenseSpec(n), { maxLength: 8 }),
    settlements: fc.array(settlementSpec(n), { maxLength: 8 }),
  }),
);

describe("computeBalances properties", () => {
  it("balances sum to 0 for any non-voided expenses and settlements (R5.2)", () => {
    fc.assert(
      fc.property(scenario, ({ n, expenses, settlements }) => {
        const members = Array.from({ length: n }, (_, i) => `u${i}`);
        const expenseInputs: ExpenseInput[] = [];
        const shareInputs: ShareInput[] = [];

        expenses.forEach((e, idx) => {
          if (e.voided) return;
          const id = `e${idx}`;
          let total = e.total;
          let split: Map<string, number>;
          if (e.kind === "equal") {
            split = equalSplit(
              total,
              e.parts.map(([i]) => `u${i}`),
            );
          } else {
            split = new Map(e.parts.map(([i, a]) => [`u${i}`, a]));
            total = e.parts.reduce((s, [, a]) => s + a, 0);
          }
          expenseInputs.push({ id, payerId: `u${e.payer}`, amount: total });
          for (const [userId, a] of split) {
            shareInputs.push({ expenseId: id, userId, amount: a });
          }
        });

        const settlementInputs: SettlementInput[] = settlements
          .filter((s) => !s.voided)
          .map((s) => ({
            fromUserId: `u${s.from}`,
            toUserId: `u${(s.from + s.offset) % n}`,
            amount: s.amount,
          }));

        const balances = computeBalances(
          members,
          expenseInputs,
          shareInputs,
          settlementInputs,
        );

        const sum = [...balances.values()].reduce((a, b) => a + b, 0);
        expect(sum).toBe(0);
      }),
    );
  });
});
