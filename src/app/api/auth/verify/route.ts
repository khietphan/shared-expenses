// nexxo-fp: 9d2d6e4a
import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCode } from "@/server/auth/otp";
import { setSessionCookie } from "@/server/auth/session";
import { withApi } from "@/server/http/with-api";

const schema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  code: z.string().regex(/^\d{6}$/),
});

export const POST = withApi(
  async (ctx) => {
    const { token } = await verifyCode(ctx.db, ctx.body.email, ctx.body.code);
    const res = NextResponse.json({ ok: true });
    setSessionCookie(res, token);
    return res;
  },
  { schema, public: true },
);
