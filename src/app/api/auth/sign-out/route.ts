// nexxo-fp: fb59fab6
import { NextResponse } from "next/server";
import { clearSessionCookie, revokeSession } from "@/server/auth/session";
import { withApi } from "@/server/http/with-api";

export const POST = withApi(async (ctx) => {
  await revokeSession(ctx.db, ctx.sessionId as string);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
});
