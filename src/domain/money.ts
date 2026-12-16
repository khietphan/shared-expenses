// nexxo-fp: a347bcad
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export const CURRENCIES = {
  USD: { exponent: 2 },
  EUR: { exponent: 2 },
  GBP: { exponent: 2 },
  JPY: { exponent: 0 },
  VND: { exponent: 0 },
} as const satisfies Record<
  "USD" | "EUR" | "GBP" | "JPY" | "VND",
  { exponent: 0 | 2 }
>;

export type Currency = keyof typeof CURRENCIES;

const MAX_MINOR = 1_000_000_000;

export function parseAmount(input: string, exponent: number): number {
  if (!/^[0-9]+(\.[0-9]+)?$/.test(input)) {
    throw new ValidationError("Invalid amount format");
  }
  const [intPart, fraction = ""] = input.split(".");
  if (fraction.length > exponent) {
    throw new ValidationError("Too many decimal places");
  }
  const minor = Number.parseInt(intPart + fraction.padEnd(exponent, "0"), 10);
  if (minor === 0) {
    throw new ValidationError("Amount must be greater than zero");
  }
  if (minor > MAX_MINOR) {
    throw new ValidationError("Amount exceeds maximum");
  }
  return minor;
}

export function formatAmount(minor: number, currency: Currency): string {
  const { exponent } = CURRENCIES[currency];
  const digits = Math.abs(minor).toString().padStart(exponent + 1, "0");
  const body =
    exponent > 0
      ? `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`
      : digits;
  return minor < 0 ? `-${body}` : body;
}
