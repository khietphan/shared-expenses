// nexxo-fp: dd82974d
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { ValidationError } from "./money";
import { allocateEqual, validateExact } from "./split";

describe("allocateEqual", () => {
  it("gives remainder to ascending ids and sorts output", () => {
    expect(allocateEqual(1000, ["c", "a", "b"])).toEqual([
      { userId: "a", amount: 334 },
      { userId: "b", amount: 333 },
      { userId: "c", amount: 333 },
    ]);
  });

  it("allocates 1 across 3 as 1,0,0", () => {
    expect(allocateEqual(1, ["a", "b", "c"]).map((s) => s.amount)).toEqual([1, 0, 0]);
  });

  it("splits exact division evenly", () => {
    expect(allocateEqual(900, ["a", "b", "c"]).map((s) => s.amount)).toEqual([300, 300, 300]);
  });

  it("rejects empty ids", () => {
    expect(() => allocateEqual(100, [])).toThrow(ValidationError);
  });

  it("rejects duplicate ids", () => {
    expect(() => allocateEqual(100, ["a", "a"])).toThrow(ValidationError);
  });

  it("does not mutate input", () => {
    const ids = ["c", "a", "b"];
    allocateEqual(1000, ids);
    expect(ids).toEqual(["c", "a", "b"]);
  });

  it("property: sums to total, spread <= 1, one per id, sorted larger first", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000_000 }),
        fc.uniqueArray(fc.string(), { minLength: 1, maxLength: 20 }),
        (total, ids) => {
          const shares = allocateEqual(total, ids);
          const amounts = shares.map((s) => s.amount);
          const sortedIds = [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
          expect(amounts.reduce((a, b) => a + b, 0)).toBe(total);
          expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
          expect(shares.map((s) => s.userId)).toEqual(sortedIds);
          expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
        },
      ),
    );
  });
});

describe("validateExact", () => {
  const ids = ["a", "b"];

  it("returns shares sorted by userId", () => {
    expect(
      validateExact(100, ids, [
        { userId: "b", amount: 40 },
        { userId: "a", amount: 60 },
      ]),
    ).toEqual([
      { userId: "a", amount: 60 },
      { userId: "b", amount: 40 },
    ]);
  });

  it("rejects empty participants", () => {
    expect(() => validateExact(100, [], [])).toThrow(ValidationError);
  });

  it("rejects duplicate participants", () => {
    expect(() =>
      validateExact(100, ["a", "a"], [{ userId: "a", amount: 100 }]),
    ).toThrow(ValidationError);
  });

  it("rejects duplicate share userId", () => {
    expect(() =>
      validateExact(100, ids, [
        { userId: "a", amount: 50 },
        { userId: "a", amount: 50 },
      ]),
    ).toThrow(ValidationError);
  });

  it("rejects share for non-participant", () => {
    expect(() =>
      validateExact(100, ids, [
        { userId: "a", amount: 50 },
        { userId: "z", amount: 50 },
      ]),
    ).toThrow(ValidationError);
  });

  it("rejects missing participant share", () => {
    expect(() => validateExact(100, ids, [{ userId: "a", amount: 100 }])).toThrow(
      ValidationError,
    );
  });

  it.each<[string, number]>([
    ["zero", 0],
    ["negative", -10],
    ["non-integer", 1.5],
  ])("rejects %s share", (_name, amount) => {
    expect(() =>
      validateExact(100, ids, [
        { userId: "a", amount },
        { userId: "b", amount: 100 - amount },
      ]),
    ).toThrow(ValidationError);
  });

  it("rejects sum over total", () => {
    expect(() =>
      validateExact(100, ids, [
        { userId: "a", amount: 60 },
        { userId: "b", amount: 50 },
      ]),
    ).toThrow(ValidationError);
  });

  it("rejects sum under total", () => {
    expect(() =>
      validateExact(100, ids, [
        { userId: "a", amount: 40 },
        { userId: "b", amount: 50 },
      ]),
    ).toThrow(ValidationError);
  });
});
