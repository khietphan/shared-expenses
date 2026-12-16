// nexxo-fp: 6f45b799
import { describe, expect, it } from "vitest";
import { fromDbInt } from "./money-type";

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
