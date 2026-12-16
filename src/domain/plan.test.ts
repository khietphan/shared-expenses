// nexxo-fp: 64b57dbe
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { settlementPlan } from "./plan";

const t = (fromUserId: string, toUserId: string, amount: number) => ({
  fromUserId,
  toUserId,
  amount,
});

describe("settlementPlan", () => {
  it("settles a simple 3-person case", () => {
    const plan = settlementPlan(new Map([["a", 70], ["b", -30], ["c", -40]]));
    expect(plan).toEqual([t("c", "a", 40), t("b", "a", 30)]);
  });

  it("splits a debtor across several creditors greedily", () => {
    const plan = settlementPlan(new Map([["a", 50], ["b", 30], ["c", -80]]));
    expect(plan).toEqual([t("c", "a", 50), t("c", "b", 30)]);
  });

  it("returns [] for all-zero balances", () => {
    expect(settlementPlan(new Map([["a", 0], ["b", 0]]))).toEqual([]);
  });

  it("returns [] for an empty map", () => {
    expect(settlementPlan(new Map())).toEqual([]);
  });

  it("picks the lower id among equal debtor magnitudes (code-unit order)", () => {
    const plan = settlementPlan(new Map([["a", -10], ["B", -10], ["z", 20]]));
    expect(plan).toEqual([t("B", "z", 10), t("a", "z", 10)]);
  });

  it("picks the lower id among equal creditor magnitudes (code-unit order)", () => {
    const plan = settlementPlan(new Map([["a", 10], ["B", 10], ["z", -20]]));
    expect(plan).toEqual([t("z", "B", 10), t("z", "a", 10)]);
  });

  it("re-orders creditors mid-plan after a partial transfer", () => {
    const plan = settlementPlan(
      new Map([["p", 60], ["q", 30], ["x", -50], ["y", -40]]),
    );
    expect(plan).toEqual([t("x", "p", 50), t("y", "q", 30), t("y", "p", 10)]);
  });

  it("applies the tie-break after a transfer makes a partial balance tie", () => {
    const plan = settlementPlan(
      new Map([["z", 90], ["a", 30], ["m", -60], ["n", -60]]),
    );
    expect(plan).toEqual([t("m", "z", 60), t("n", "a", 30), t("n", "z", 30)]);
  });

  it("does not mutate the input map", () => {
    const input = new Map([["a", 70], ["b", -30], ["c", -40]]);
    settlementPlan(input);
    expect([...input]).toEqual([["a", 70], ["b", -30], ["c", -40]]);
  });
});

const balanceEntries = fc
  .uniqueArray(fc.stringMatching(/^[A-Za-z0-9]{1,3}$/), {
    minLength: 1,
    maxLength: 8,
  })
  .chain((ids) =>
    fc
      .array(fc.integer({ min: -1_000_000, max: 1_000_000 }), {
        minLength: ids.length - 1,
        maxLength: ids.length - 1,
      })
      .map((vals): [string, number][] => {
        const last = 0 - vals.reduce((s, v) => s + v, 0);
        return ids.map((id, i) => [id, i < vals.length ? vals[i] : last]);
      }),
  );

const pickLargest = (remaining: Map<string, number>, sign: 1 | -1) =>
  [...remaining]
    .filter(([, v]) => v * sign > 0)
    .reduce<[string, number] | null>(
      (best, cur) =>
        best === null ||
        Math.abs(cur[1]) > Math.abs(best[1]) ||
        (Math.abs(cur[1]) === Math.abs(best[1]) && cur[0] < best[0])
          ? cur
          : best,
      null,
    );

const replayRule = (balances: Map<string, number>) => {
  const remaining = new Map(balances);
  const expected: { fromUserId: string; toUserId: string; amount: number }[] = [];
  for (;;) {
    const debtor = pickLargest(remaining, -1);
    const creditor = pickLargest(remaining, 1);
    if (debtor === null || creditor === null) return expected;
    const amount = Math.min(-debtor[1], creditor[1]);
    expected.push(t(debtor[0], creditor[0], amount));
    remaining.set(debtor[0], debtor[1] + amount);
    remaining.set(creditor[0], creditor[1] - amount);
  }
};

describe("settlementPlan properties", () => {
  it("each transfer pairs the largest debtor with the largest creditor (ties: lowest id)", () => {
    fc.assert(
      fc.property(balanceEntries, (entries) => {
        const balances = new Map(entries);
        expect(settlementPlan(balances)).toEqual(replayRule(balances));
      }),
    );
  });

  it("applying the plan zeroes every balance", () => {
    fc.assert(
      fc.property(balanceEntries, (entries) => {
        const result = new Map(entries);
        for (const x of settlementPlan(new Map(entries))) {
          result.set(x.fromUserId, (result.get(x.fromUserId) ?? 0) + x.amount);
          result.set(x.toUserId, (result.get(x.toUserId) ?? 0) - x.amount);
        }
        expect([...result.values()].every((v) => v === 0)).toBe(true);
      }),
    );
  });

  it("every transfer has amount > 0 and from != to", () => {
    fc.assert(
      fc.property(balanceEntries, (entries) => {
        const plan = settlementPlan(new Map(entries));
        expect(plan.every((x) => x.amount > 0 && x.fromUserId !== x.toUserId)).toBe(true);
      }),
    );
  });

  it("uses at most nonzero members - 1 transfers (R5.6)", () => {
    fc.assert(
      fc.property(balanceEntries, (entries) => {
        const nonzero = entries.filter(([, v]) => v !== 0).length;
        const plan = settlementPlan(new Map(entries));
        expect(plan.length).toBeLessThanOrEqual(Math.max(0, nonzero - 1));
      }),
    );
  });

  it("is deterministic regardless of insertion order", () => {
    fc.assert(
      fc.property(
        balanceEntries.chain((entries) =>
          fc.tuple(
            fc.constant(entries),
            fc.shuffledSubarray(entries, {
              minLength: entries.length,
              maxLength: entries.length,
            }),
          ),
        ),
        ([entries, shuffled]) => {
          const first = settlementPlan(new Map(entries));
          expect(settlementPlan(new Map(entries))).toEqual(first);
          expect(settlementPlan(new Map(shuffled))).toEqual(first);
        },
      ),
    );
  });
});
