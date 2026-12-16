// nexxo-fp: 6f45b799
import { describe, expect, it } from "vitest";
import { fromDbInt, toDbInt } from "./money-type";

describe("fromDbInt", () => {
  it.each([
    ["0", 0],
    ["123", 123],
    ["-456", -456],
    [String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER],
    [String(-Number.MAX_SAFE_INTEGER), -Number.MAX_SAFE_INTEGER],
  ])("parses %s", (input, expected) => {
    expect(fromDbInt(input)).toBe(expected);
  });

  it.each([
    ["MAX_SAFE_INTEGER + 1", (BigInt(Number.MAX_SAFE_INTEGER) + 1n).toString()],
    ["MIN_SAFE_INTEGER - 1", (-BigInt(Number.MAX_SAFE_INTEGER) - 1n).toString()],
    ["very large", "9".repeat(40)],
  ])("throws RangeError for %s", (_label, input) => {
    expect(() => fromDbInt(input)).toThrow(RangeError);
  });
});

describe("toDbInt", () => {
  it.each([0, 123, -456, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])(
    "serializes %s",
    (n) => {
      expect(toDbInt(n)).toBe(String(n));
    },
  );

  it.each([
    ["MAX_SAFE_INTEGER + 1", Number.MAX_SAFE_INTEGER + 1],
    ["MIN_SAFE_INTEGER - 1", -Number.MAX_SAFE_INTEGER - 1],
    ["fraction", 1.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("throws RangeError for %s", (_label, n) => {
    expect(() => toDbInt(n)).toThrow(RangeError);
  });
});
