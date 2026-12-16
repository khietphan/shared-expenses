// nexxo-fp: 6218e103
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { loginFailures, loginRequests, sessions, users } from "@/db/schema";
import { POST as requestCodeRoute } from "@/app/api/auth/request-code/route";
import { POST as verifyRoute } from "@/app/api/auth/verify/route";
import { POST as signOutRoute } from "@/app/api/auth/sign-out/route";
import { POST as displayNameRoute } from "@/app/api/me/display-name/route";
import { apiRequest, createSession, createUser } from "./helpers";

const db = getDb();

const newEmail = () => `${randomUUID()}@example.test`;
const newIp = () =>
  `10.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;
const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

function req(
  p: string,
  body: unknown,
  opts: { ip?: string; origin?: string | null; token?: string } = {},
): Request {
  const r = apiRequest(p, { body, origin: opts.origin, token: opts.token });
  r.headers.set("x-real-ip", opts.ip ?? newIp());
  return r;
}

const requestCode = (email: string, ip?: string) =>
  requestCodeRoute(req("/api/auth/request-code", { email }, { ip }));
const verify = (email: string, code: string) =>
  verifyRoute(req("/api/auth/verify", { email, code }));

function lastCode(email: string): string {
  const file = path.join(process.cwd(), ".tmp", "outbox.jsonl");
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  const mine = lines
    .map((l) => JSON.parse(l) as { to: string; code: string })
    .filter((m) => m.to === email);
  return mine[mine.length - 1].code;
}

async function requestAndGetCode(email: string): Promise<string> {
  const res = await requestCode(email);
  expect(res.status).toBe(200);
  return lastCode(email);
}

const requestRows = (email: string) =>
  db.select().from(loginRequests).where(eq(loginRequests.email, email));

const sessionCount = async (userId: string) => {
  const rows = await db.select().from(sessions).where(eq(sessions.userId, userId));
  return rows.length;
};

const userByEmail = async (email: string) =>
  (await db.select().from(users).where(eq(users.email, email)))[0];

describe("POST /api/auth/request-code", () => {
  it("returns identical status and body for known and unknown email", async () => {
    const known = await createUser();
    const a = await requestCode(known.email);
    const b = await requestCode(newEmail());
    expect(a.status).toBe(200);
    expect(a.status).toBe(b.status);
    expect(await a.json()).toEqual(await b.json());
  });

  it("normalizes email: stored and sent lowercase, verify works with other casing", async () => {
    const base = newEmail();
    const res = await requestCode(`  ${base.toUpperCase()} `);
    expect(res.status).toBe(200);
    const rows = await requestRows(base);
    expect(rows).toHaveLength(1);
    const code = lastCode(base);
    const ok = await verify(` ${base.toUpperCase()} `, code);
    expect(ok.status).toBe(200);
  });

  it("allows 5 requests per email and rejects the 6th with 429", async () => {
    const email = newEmail();
    for (let i = 0; i < 5; i++) {
      expect((await requestCode(email)).status).toBe(200);
    }
    const sixth = await requestCode(email);
    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toEqual({ error: "rate_limited" });
  });

  it("allows 20 requests per IP and rejects the 21st with 429", async () => {
    const ip = newIp();
    for (let i = 0; i < 20; i++) {
      expect((await requestCode(newEmail(), ip)).status).toBe(200);
    }
    const res = await requestCode(newEmail(), ip);
    expect(res.status).toBe(429);
  });

  it("rejects a missing Origin with 403", async () => {
    const res = await requestCodeRoute(
      req("/api/auth/request-code", { email: newEmail() }, { origin: null }),
    );
    expect(res.status).toBe(403);
  });

  it("stores a 64-hex HMAC that is not the plain code", async () => {
    const email = newEmail();
    const code = await requestAndGetCode(email);
    const [row] = await requestRows(email);
    expect(row.codeHmac).toMatch(/^[0-9a-f]{64}$/);
    expect(row.codeHmac).not.toBe(code);
  });
});

describe("POST /api/auth/verify", () => {
  it("creates the user for a new email and sets an HttpOnly sid cookie", async () => {
    const email = newEmail();
    expect(await userByEmail(email)).toBeUndefined();
    const code = await requestAndGetCode(email);
    const res = await verify(email, code);
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^sid=[^;]+/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=2592000/);
    const user = await userByEmail(email);
    expect(user).toBeDefined();
    expect(await sessionCount(user.id)).toBe(1);
  });

  it("rejects an earlier code after a new request and accepts the new one", async () => {
    const email = newEmail();
    const first = await requestAndGetCode(email);
    let second = await requestAndGetCode(email);
    while (second === first) second = await requestAndGetCode(email);
    const bad = await verify(email, first);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_code" });
    expect((await verify(email, second)).status).toBe(200);
  });

  it("rejects an expired code (created 11 minutes ago)", async () => {
    const email = newEmail();
    const code = await requestAndGetCode(email);
    await db.execute(
      sql`UPDATE login_requests SET created_at = now() - interval '11 minutes' WHERE email = ${email}`,
    );
    const res = await verify(email, code);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_code" });
  });

  it("invalidates the request after 5 wrong codes", async () => {
    const email = newEmail();
    const code = await requestAndGetCode(email);
    for (let i = 0; i < 5; i++) {
      expect((await verify(email, wrongCode(code))).status).toBe(400);
    }
    const res = await verify(email, code);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_code" });
    const [row] = await requestRows(email);
    expect(row.invalidatedAt).not.toBeNull();
    expect(await userByEmail(email)).toBeUndefined();
  });

  it("returns 429 after 10 wrong codes in an hour, even with the correct code", async () => {
    const email = newEmail();
    for (let round = 0; round < 2; round++) {
      const code = await requestAndGetCode(email);
      for (let i = 0; i < 5; i++) await verify(email, wrongCode(code));
    }
    const failures = await db.select().from(loginFailures).where(eq(loginFailures.email, email));
    expect(failures).toHaveLength(10);
    const code = await requestAndGetCode(email);
    const res = await verify(email, code);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });

  it("caps attempts at 5 under 20 parallel wrong codes", async () => {
    const email = newEmail();
    const code = await requestAndGetCode(email);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => verify(email, wrongCode(code))),
    );
    expect(results.every((r) => r.status === 400)).toBe(true);
    const [row] = await requestRows(email);
    expect(row.attempts).toBeLessThanOrEqual(5);
  });

  it("yields exactly one 200 and one session for 2 parallel correct submissions", async () => {
    const email = newEmail();
    const code = await requestAndGetCode(email);
    const results = await Promise.all([verify(email, code), verify(email, code)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    const user = await userByEmail(email);
    expect(await sessionCount(user.id)).toBe(1);
  });
});

describe("POST /api/auth/sign-out", () => {
  it("revokes the session and rejects a later sign-out with 401", async () => {
    const user = await createUser();
    const token = await createSession(user.id);
    const res = await signOutRoute(req("/api/auth/sign-out", undefined, { token }));
    expect(res.status).toBe(200);
    const cleared = res.headers.get("set-cookie") ?? "";
    expect(cleared).toMatch(/^sid=;/);
    expect(cleared).toMatch(/Max-Age=0/);
    const [row] = await db.select().from(sessions).where(eq(sessions.userId, user.id));
    expect(row.revokedAt).not.toBeNull();
    const again = await signOutRoute(req("/api/auth/sign-out", undefined, { token }));
    expect(again.status).toBe(401);
  });
});

describe("POST /api/me/display-name", () => {
  it("sets users.display_name", async () => {
    const user = await createUser({ displayName: "Old" });
    const token = await createSession(user.id);
    const res = await displayNameRoute(
      req("/api/me/display-name", { displayName: "  New Name " }, { token }),
    );
    expect(res.status).toBe(200);
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row.displayName).toBe("New Name");
  });
});
