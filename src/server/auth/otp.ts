// nexxo-fp: af10204d
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { InvalidCode, RateLimited } from "@/server/http/errors";
import { sendCode } from "@/server/mailer";
import { createSession } from "./session";

export function normalizeEmail(s: string): string {
  return s.trim().toLowerCase();
}

export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || "unknown";
}

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return secret;
}

function codeHmac(id: string, code: string): string {
  return createHmac("sha256", authSecret()).update(`${id}:${code}`).digest("hex");
}

async function count(tx: Db, query: ReturnType<typeof sql>): Promise<number> {
  const res = await tx.execute(query);
  return Number((res.rows[0] as { n: number | string }).n);
}

export async function requestCode(db: Db, email: string, ip: string): Promise<void> {
  const addr = normalizeEmail(email);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const id = randomUUID();
  const hmac = codeHmac(id, code);

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"login:" + addr}))`);
    const byEmail = await count(
      tx,
      sql`SELECT count(*)::int AS n FROM login_requests WHERE email = ${addr} AND created_at > now() - interval '15 minutes'`,
    );
    if (byEmail >= 5) throw new RateLimited();
    const byIp = await count(
      tx,
      sql`SELECT count(*)::int AS n FROM login_requests WHERE ip = ${ip} AND created_at > now() - interval '15 minutes'`,
    );
    if (byIp >= 20) throw new RateLimited();
    await tx.execute(
      sql`UPDATE login_requests SET invalidated_at = now() WHERE email = ${addr} AND consumed_at IS NULL AND invalidated_at IS NULL`,
    );
    await tx.execute(
      sql`INSERT INTO login_requests (id, email, ip, code_hmac) VALUES (${id}, ${addr}, ${ip}, ${hmac})`,
    );
  });

  await sendCode(addr, code);
}

type VerifyResult = { ok: false } | { ok: true; userId: string; token: string };

export async function verifyCode(
  db: Db,
  email: string,
  code: string,
): Promise<{ userId: string; token: string }> {
  const addr = normalizeEmail(email);

  const result = await db.transaction(async (tx): Promise<VerifyResult> => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"login:" + addr}))`);
    const failures = await count(
      tx,
      sql`SELECT count(*)::int AS n FROM login_failures WHERE email = ${addr} AND created_at > now() - interval '1 hour'`,
    );
    if (failures >= 10) throw new RateLimited();

    const reserved = await tx.execute(sql`
      UPDATE login_requests SET attempts = attempts + 1
      WHERE id = (
        SELECT id FROM login_requests
        WHERE email = ${addr} AND consumed_at IS NULL AND invalidated_at IS NULL
          AND created_at > now() - interval '10 minutes'
        ORDER BY created_at DESC LIMIT 1
      ) AND attempts < 5
      RETURNING id, attempts, code_hmac
    `);
    const row = reserved.rows[0] as { id: string; attempts: number; code_hmac: string } | undefined;
    if (!row) return { ok: false };

    const expected = Buffer.from(row.code_hmac, "hex");
    const actual = Buffer.from(codeHmac(row.id, code), "hex");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      if (row.attempts >= 5) {
        await tx.execute(sql`UPDATE login_requests SET invalidated_at = now() WHERE id = ${row.id}`);
      }
      await tx.execute(sql`INSERT INTO login_failures (email) VALUES (${addr})`);
      return { ok: false };
    }

    const consumed = await tx.execute(sql`
      UPDATE login_requests SET consumed_at = now()
      WHERE id = ${row.id} AND consumed_at IS NULL AND invalidated_at IS NULL
        AND created_at > now() - interval '10 minutes'
      RETURNING id
    `);
    if (consumed.rows.length === 0) return { ok: false };

    await tx.insert(users).values({ email: addr }).onConflictDoNothing({ target: users.email });
    const found = await tx.execute(sql`SELECT id FROM users WHERE email = ${addr}`);
    const userId = (found.rows[0] as { id: string }).id;
    const { token } = await createSession(tx, userId);
    return { ok: true, userId, token };
  });

  if (!result.ok) throw new InvalidCode();
  return { userId: result.userId, token: result.token };
}
