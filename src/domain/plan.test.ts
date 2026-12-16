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

describe("settlementPlan properties", () => {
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
