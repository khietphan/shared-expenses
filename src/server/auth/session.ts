// nexxo-fp: 9468a087
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { getDb, type Db } from "@/db/client";
import { sessions, users } from "@/db/schema";

export const SESSION_COOKIE = "sid";
export const SESSION_MAX_AGE = 2592000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(db: Db, userId: string): Promise<{ token: string }> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token) });
  return { token };
}

const validSession = (token: string) =>
  and(
    eq(sessions.tokenHash, hashToken(token)),
    isNull(sessions.revokedAt),
    gt(sessions.createdAt, sql`now() - interval '30 days'`),
  );

async function findSession(db: Db, token: string) {
  const [row] = await db
    .select({ sessionId: sessions.id, userId: sessions.userId })
    .from(sessions)
    .where(validSession(token))
    .limit(1);
  return row ?? null;
}

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

export async function getSessionFromRequest(
  db: Db,
  req: Request,
): Promise<{ sessionId: string; userId: string } | null> {
  const token = parseCookie(req.headers.get("cookie"), SESSION_COOKIE);
  return token ? findSession(db, token) : null;
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
});

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MAX_AGE });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
}

export async function getSessionUser(): Promise<{
  id: string;
  email: string;
  displayName: string | null;
  sessionId: string;
} | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await getDb()
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(validSession(token))
    .limit(1);
  return row ?? null;
}
