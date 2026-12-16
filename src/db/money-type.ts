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

export const money = customType<{ data: number; driverData: string }>({
  dataType: () => "bigint",
  fromDriver: (v) => fromDbInt(v),
  toDriver: (n) => String(n),
});
