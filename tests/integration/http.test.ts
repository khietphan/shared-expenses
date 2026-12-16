// nexxo-fp: 2f6c62cc
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { getDb } from "@/db/client";
import { auditEvents, idempotencyKeys, sessions } from "@/db/schema";
import { hashToken, revokeSession } from "@/server/auth/session";
import { NotFound } from "@/server/http/errors";
import { withApi, type ApiContext } from "@/server/http/with-api";
import { apiRequest, createGroupWithMembers, createSession, createUser } from "./helpers";

const db = getDb();
const schema = z.object({ note: z.string() });

const insertAudit = (ctx: ApiContext<unknown>, note: string) =>
  ctx.db
    .insert(auditEvents)
    .values({
      groupId: ctx.params.id,
      actorId: ctx.userId as string,
      type: "test.dummy",
      payload: { note },
    })
    .returning({ id: auditEvents.id });

const dummy = withApi(
  async (ctx) => {
    const [row] = await insertAudit(ctx, ctx.body.note);
    return Response.json({ id: row.id, note: ctx.body.note }, { status: 201 });
  },
  { schema, member: true, idempotent: true },
);

const failing = withApi(
  async (ctx) => {
    await insertAudit(ctx, ctx.body.note);
    throw new NotFound();
  },
  { schema, member: true, idempotent: true },
);

const noContent = withApi(
  async (ctx) => {
    await insertAudit(ctx, ctx.body.note);
    return new Response(null, { status: 204 });
  },
  { schema, member: true, idempotent: true },
);

const publicHandler =withApi(async () => Response.json({ ok: true }), { public: true });

let groupId: string;
let userId: string;
let outsiderToken: string;
let token: string;

const route = (id: string = groupId) => ({ params: Promise.resolve({ id }) });
const path = (id: string = groupId) => `/api/groups/${id}/dummy`;
const newNote = () => `note-${randomUUID()}`;

const auditCount = async (note: string) => {
  const [r] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(auditEvents)
    .where(sql`${auditEvents.payload}->>'note' = ${note}`);
  return r.c;
};

const keyCount = async (key: string) => {
  const [r] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(idempotencyKeys)
    .where(eq(idempotencyKeys.key, key));
  return r.c;
};

const call = (note: string, opts: { key?: string | null; token?: string | null } = {}) =>
  dummy(
    apiRequest(path(), {
      body: { note },
      token: opts.token === null ? undefined : (opts.token ?? token),
      idempotencyKey: opts.key === null ? undefined : (opts.key ?? randomUUID()),
    }),
    route(),
  );

beforeAll(async () => {
  const g = await createGroupWithMembers(1);
  groupId = g.groupId;
  userId = g.userIds[0];
  token = await createSession(userId);
  outsiderToken = await createSession((await createUser()).id);
});

afterAll(async () => {
  await (db as unknown as { $client: Pool }).$client.end();
});

describe("origin check", () => {
  it("rejects a missing Origin with 403", async () => {
    const res = await dummy(
      apiRequest(path(), { body: { note: "x" }, token, origin: null, idempotencyKey: randomUUID() }),
      route(),
    );
    expect(res.status).toBe(403);
  });

  it("rejects a wrong Origin with 403", async () => {
    const res = await dummy(
      apiRequest(path(), {
        body: { note: "x" },
        token,
        origin: "http://evil.example",
        idempotencyKey: randomUUID(),
      }),
      route(),
    );
    expect(res.status).toBe(403);
  });
});

describe("authentication", () => {
  it("returns 401 without a session cookie", async () => {
    const res = await call(newNote(), { token: null });
    expect(res.status).toBe(401);
  });

  it("returns 401 for an unknown token", async () => {
    const res = await call(newNote(), { token: "not-a-real-token" });
    expect(res.status).toBe(401);
  });

  it("returns 401 for a session older than 30 days", async () => {
    const t = await createSession(userId);
    await db
      .update(sessions)
      .set({ createdAt: sql`now() - interval '31 days'` })
      .where(eq(sessions.tokenHash, hashToken(t)));
    const res = await call(newNote(), { token: t });
    expect(res.status).toBe(401);
  });

  it("returns 401 for a revoked session", async () => {
    const t = await createSession(userId);
    const [row] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(t)));
    expect((await call(newNote(), { token: t })).status).toBe(201);
    await revokeSession(db, row.id);
    const res = await call(newNote(), { token: t });
    expect(res.status).toBe(401);
  });
});

describe("membership", () => {
  it("returns 404 for a non-member", async () => {
    const note = newNote();
    const res = await call(note, { token: outsiderToken });
    expect(res.status).toBe(404);
    expect(await auditCount(note)).toBe(0);
  });

  it("returns 404 for a non-UUID group id", async () => {
    const res = await dummy(
      apiRequest(path("not-a-uuid"), {
        body: { note: "x" },
        token,
        idempotencyKey: randomUUID(),
      }),
      route("not-a-uuid"),
    );
    expect(res.status).toBe(404);
  });
});

describe("idempotency key header", () => {
  it("returns 400 when missing", async () => {
    const res = await call(newNote(), { key: null });
    expect(res.status).toBe(400);
  });

  it("returns 400 when not a UUID", async () => {
    const res = await call(newNote(), { key: "not-a-uuid" });
    expect(res.status).toBe(400);
  });
});

describe("body validation", () => {
  it("returns 400 for invalid JSON", async () => {
    const res = await dummy(
      apiRequest(path(), {
        rawBody: new TextEncoder().encode("{not json"),
        token,
        idempotencyKey: randomUUID(),
      }),
      route(),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid UTF-8 bytes", async () => {
    const res = await dummy(
      apiRequest(path(), {
        rawBody: new Uint8Array([
          ...new TextEncoder().encode('{"note":"'),
          0xff,
          0xfe,
          ...new TextEncoder().encode('"}'),
        ]),
        token,
        idempotencyKey: randomUUID(),
      }),
      route(),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 for a schema-invalid body", async () => {
    const res = await dummy(
      apiRequest(path(), { body: { note: 5 }, token, idempotencyKey: randomUUID() }),
      route(),
    );
    expect(res.status).toBe(400);
  });
});

describe("idempotent writes", () => {
  it("replays the stored response for the same key and identical body", async () => {
    const note = newNote();
    const key = randomUUID();
    const first = await call(note, { key });
    const second = await call(note, { key });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(await first.json());
    expect(await auditCount(note)).toBe(1);
  });

  it("returns 422 for the same key with a different body", async () => {
    const key = randomUUID();
    const a = newNote();
    const b = newNote();
    expect((await call(a, { key })).status).toBe(201);
    const res = await call(b, { key });
    expect(res.status).toBe(422);
    expect(await auditCount(b)).toBe(0);
  });

  it("never replays when bodies differ only by a leading UTF-8 BOM", async () => {
    const note = newNote();
    const key = randomUUID();
    const json = new TextEncoder().encode(JSON.stringify({ note }));
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...json]);
    const first = await dummy(
      apiRequest(path(), { rawBody: json, token, idempotencyKey: key }),
      route(),
    );
    expect(first.status).toBe(201);
    const second = await dummy(
      apiRequest(path(), { rawBody: withBom, token, idempotencyKey: key }),
      route(),
    );
    expect(second.status).toBe(422);
    expect(await auditCount(note)).toBe(1);
  });

  it("handles 10 parallel identical requests with exactly one write", async () => {
    const note = newNote();
    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 10 }, () => call(note, { key })));
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect(bodies.every((b) => JSON.stringify(b) === JSON.stringify(bodies[0]))).toBe(true);
    expect(await auditCount(note)).toBe(1);
    expect(await keyCount(key)).toBe(1);
  });

  it("rolls back audit row and key row when the handler fails", async () => {
    const note = newNote();
    const key = randomUUID();
    const res = await failing(
      apiRequest(path(), { body: { note }, token, idempotencyKey: key }),
      route(),
    );
    expect(res.status).toBe(404);
    expect(await auditCount(note)).toBe(0);
    expect(await keyCount(key)).toBe(0);
  });

  it("commits and replays a 204 response with no body", async () => {
    const note = newNote();
    const key = randomUUID();
    const send = () =>
      noContent(apiRequest(path(), { body: { note }, token, idempotencyKey: key }), route());
    const first = await send();
    const second = await send();
    expect(first.status).toBe(204);
    expect(second.status).toBe(204);
    expect(await second.text()).toBe("");
    expect(await auditCount(note)).toBe(1);
    expect(await keyCount(key)).toBe(1);
  });
});

describe("public option", () => {
  it("succeeds without a cookie", async () => {
    const res = await publicHandler(apiRequest("/api/public", {}));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("still returns 403 without Origin", async () => {
    const res = await publicHandler(apiRequest("/api/public", { origin: null }));
    expect(res.status).toBe(403);
  });

  it.each(["GET", "HEAD"])("allows %s without Origin", async (method) => {
    const res = await publicHandler(apiRequest("/api/public", { method, origin: null }));
    expect(res.status).toBe(200);
  });

  it.each(["GET", "HEAD"])("returns 403 for %s with a foreign Origin", async (method) => {
    const res = await publicHandler(
      apiRequest("/api/public", { method, origin: "http://evil.example" }),
    );
    expect(res.status).toBe(403);
  });
});
