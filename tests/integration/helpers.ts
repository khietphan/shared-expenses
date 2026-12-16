// nexxo-fp: 6163caa4
import { randomUUID } from "node:crypto";
import { getDb } from "@/db/client";
import { groups, members, users } from "@/db/schema";
import { createSession as createSessionRow } from "@/server/auth/session";

export async function createUser(opts: { email?: string; displayName?: string } = {}) {
  const [u] = await getDb()
    .insert(users)
    .values({
      email: opts.email ?? `${randomUUID()}@example.test`,
      displayName: opts.displayName ?? "Test User",
    })
    .returning();
  return u;
}

export async function createSession(userId: string): Promise<string> {
  const { token } = await createSessionRow(getDb(), userId);
  return token;
}

export async function createGroupWithMembers(n: number) {
  const db = getDb();
  const userIds: string[] = [];
  for (let i = 0; i < n; i++) userIds.push((await createUser()).id);
  const [g] = await db
    .insert(groups)
    .values({ name: "Test group", currency: "USD", createdBy: userIds[0] })
    .returning({ id: groups.id });
  if (n > 0) {
    await db.insert(members).values(userIds.map((userId) => ({ groupId: g.id, userId })));
  }
  return { groupId: g.id, userIds };
}

export type ApiRequestOpts = {
  method?: string;
  body?: unknown;
  token?: string;
  origin?: string | null;
  idempotencyKey?: string;
  rawBody?: Uint8Array;
};

export function apiRequest(path: string, opts: ApiRequestOpts = {}): Request {
  const {
    method = "POST",
    body,
    token,
    origin = process.env.APP_ORIGIN ?? "http://localhost:3000",
    idempotencyKey,
    rawBody,
  } = opts;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (origin !== null) headers.Origin = origin;
  if (token) headers.cookie = `sid=${token}`;
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const payload = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers,
    body: payload as BodyInit | undefined,
  });
}
