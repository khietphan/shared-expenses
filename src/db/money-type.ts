// nexxo-fp: 315be9e0
import { customType } from "drizzle-orm/pg-core";

export function fromDbInt(v: string): number {
  const n = BigInt(v);
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (n > max || n < -max) {
    throw new RangeError(`Amount ${v} exceeds Number.MAX_SAFE_INTEGER`);
  }
  return Number(n);
}

export function toDbInt(n: number): string {
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`Amount ${n} is not a safe integer`);
  }
  return String(n);
}

export const money = customType<{ data: number; driverData: string }>({
  dataType: () => "bigint",
  fromDriver: (v) => fromDbInt(v),
  toDriver: (n) => toDbInt(n),
});
