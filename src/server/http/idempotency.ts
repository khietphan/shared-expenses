// nexxo-fp: 43349e0d
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { idempotencyKeys } from "@/db/schema";
import { ValidationError } from "@/domain/money";
import { IdempotencyMismatch } from "./errors";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StoredResponse = { status: number; body: unknown };

class Unstored extends Error {
  constructor(readonly result: StoredResponse) {
    super("unstored");
  }
}

export function parseIdempotencyKey(req: Request): string {
  const key = req.headers.get("Idempotency-Key");
  if (!key || !UUID_RE.test(key)) {
    throw new ValidationError("Idempotency-Key header must be a UUID");
  }
  return key.toLowerCase();
}

export function idempotencyEndpoint(req: Request): string {
  return `${req.method} ${new URL(req.url).pathname}`;
}

export async function runIdempotent(
  db: Db,
  k: { userId: string; endpoint: string; key: string; requestHash: string },
  fn: (tx: Db) => Promise<StoredResponse>,
): Promise<StoredResponse> {
  const pk = and(
    eq(idempotencyKeys.userId, k.userId),
    eq(idempotencyKeys.endpoint, k.endpoint),
    eq(idempotencyKeys.key, k.key),
  );
  try {
    return await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(idempotencyKeys)
        .values(k)
        .onConflictDoNothing()
        .returning({ key: idempotencyKeys.key });
      if (inserted.length > 0) {
        const r = await fn(tx);
        if (r.status < 200 || r.status >= 300) throw new Unstored(r);
        const [row] = await tx
          .update(idempotencyKeys)
          .set({ responseStatus: r.status, responseBody: r.body })
          .where(pk)
          .returning({ responseBody: idempotencyKeys.responseBody });
        return { status: r.status, body: row.responseBody };
      }
      const [stored] = await tx.select().from(idempotencyKeys).where(pk);
      if (stored.requestHash !== k.requestHash) throw new IdempotencyMismatch();
      return { status: stored.responseStatus as number, body: stored.responseBody };
    });
  } catch (err) {
    if (err instanceof Unstored) return err.result;
    throw err;
  }
}
