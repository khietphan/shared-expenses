// nexxo-fp: 2864aec3
import { describe, it, expect } from "vitest";
import {
  CURRENCIES,
  ValidationError,
  formatAmount,
  parseAmount,
  type Currency,
} from "./money";

describe("parseAmount", () => {
  it.each<[string, number]>([
    ["0", 2],
    ["0.00", 2],
    ["1.234", 2],
    ["1.", 2],
    [".5", 2],
    ["-1", 2],
    ["1e3", 2],
    [" 1", 2],
    ["１２", 2],
    ["", 2],
    ["1,000", 2],
    ["1.5", 0],
    ["1.0", 0],
    ["1000000000.01", 2],
    ["1000000001", 0],
  ])("rejects %j (exponent %i)", (input, exponent) => {
    expect(() => parseAmount(input, exponent)).toThrow(ValidationError);
  });

  it.each<[string, number, number]>([
    ["1", 2, 100],
    ["1.5", 2, 150],
    ["1.05", 2, 105],
    ["0.01", 2, 1],
    ["10000000.00", 2, 1_000_000_000],
    ["1000000000", 0, 1_000_000_000],
    ["1500", 0, 1500],
    ["007", 0, 7],
  ])("accepts %j (exponent %i) -> %i", (input, exponent, expected) => {
    expect(parseAmount(input, exponent)).toBe(expected);
  });

  it("throws ValidationError with name ValidationError", () => {
    let error: unknown;
    try {
      parseAmount("0", 2);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toBeInstanceOf(Error);
    expect((error as ValidationError).name).toBe("ValidationError");
  });
});

describe("CURRENCIES", () => {
  it.each<[Currency, number]>([
    ["USD", 2],
    ["EUR", 2],
    ["GBP", 2],
    ["JPY", 0],
    ["VND", 0],
  ])("%s has exponent %i", (currency, exponent) => {
    expect(CURRENCIES[currency].exponent).toBe(exponent);
  });
});

describe("formatAmount", () => {
  it.each<[number, Currency, string]>([
    [1234, "USD", "12.34"],
    [5, "USD", "0.05"],
    [0, "EUR", "0.00"],
    [-250, "GBP", "-2.50"],
    [1500, "JPY", "1500"],
    [-7, "VND", "-7"],
  ])("formats %i %s as %j", (minor, currency, expected) => {
    expect(formatAmount(minor, currency)).toBe(expected);
  });

  it.each([1, 5, 99, 100, 1234, 123_456_789, 1_000_000_000])(
    "round-trips %i USD minor units",
    (n) => {
      expect(parseAmount(formatAmount(n, "USD"), 2)).toBe(n);
    },
  );
});
