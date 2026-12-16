// nexxo-fp: ad596e10
import { createHash, randomUUID } from "node:crypto";
import type { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { ValidationError } from "@/domain/money";
import { getSessionFromRequest } from "@/server/auth/session";
import { requireMember } from "@/server/membership";
import { ForbiddenOrigin, Unauthenticated, errorResponse } from "./errors";
import { idempotencyEndpoint, parseIdempotencyKey, runIdempotent } from "./idempotency";

export type ApiContext<T> = {
  req: Request;
  params: Record<string, string>;
  userId: string | null;
  sessionId: string | null;
  body: T;
  db: Db;
};

type Opts<S> = { schema?: S; public?: boolean; member?: boolean; idempotent?: boolean };

// Browsers omit Origin on same-origin GET/HEAD; those never write (R2.6, R2.7).
const SAFE_METHODS = new Set(["GET", "HEAD"]);

function checkOrigin(req: Request): void {
  const allowed = [new URL(process.env.APP_ORIGIN as string).origin];
  if (process.env.VERCEL_URL) allowed.push(`https://${process.env.VERCEL_URL}`);
  const origin = req.headers.get("Origin");
  if (!origin && SAFE_METHODS.has(req.method)) return;
  if (!origin || !allowed.includes(origin)) throw new ForbiddenOrigin();
}

const isNullBody = (status: number) => status === 204 || status === 205;

function decodeBody(bytes: ArrayBuffer): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new ValidationError("Body must be valid UTF-8 JSON");
  }
}

export function withApi<S extends z.ZodType = z.ZodUndefined>(
  handler: (ctx: ApiContext<z.infer<S>>) => Promise<Response>,
  opts: Opts<S> = {},
) {
  return async (
    req: Request,
    route?: { params: Promise<Record<string, string>> },
  ): Promise<Response> => {
    try {
      checkOrigin(req);
      const params = (await route?.params) ?? {};
      let userId: string | null = null;
      let sessionId: string | null = null;
      if (!opts.public) {
        const session = await getSessionFromRequest(getDb(), req);
        if (!session) throw new Unauthenticated();
        ({ userId, sessionId } = session);
        if (opts.member) await requireMember(getDb(), params.id, userId);
      }

      const bytes = await req.arrayBuffer();
      const requestHash = createHash("sha256").update(Buffer.from(bytes)).digest("hex");
      const body = (opts.schema ? opts.schema.parse(decodeBody(bytes)) : undefined) as z.infer<S>;
      const ctx: ApiContext<z.infer<S>> = { req, params, userId, sessionId, body, db: getDb() };

      if (opts.idempotent && userId) {
        const key = parseIdempotencyKey(req);
        const { status, body: out } = await runIdempotent(
          getDb(),
          { userId, endpoint: idempotencyEndpoint(req), key, requestHash },
          async (tx) => {
            const res = await handler({ ...ctx, db: tx });
            return { status: res.status, body: isNullBody(res.status) ? null : await res.json() };
          },
        );
        return isNullBody(status) ? new Response(null, { status }) : Response.json(out, { status });
      }
      return await handler(ctx);
    } catch (err) {
      const mapped = errorResponse(err);
      if (mapped) return mapped;
      const requestId = randomUUID();
      console.error(
        "[api]",
        requestId,
        err instanceof Error ? err.name + ": " + err.message : "unknown error",
      );
      return Response.json({ error: "internal", requestId }, { status: 500 });
    }
  };
}
