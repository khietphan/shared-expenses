// nexxo-fp: fd4cae2f
import { z } from "zod";
import { clientIp, requestCode } from "@/server/auth/otp";
import { withApi } from "@/server/http/with-api";

const schema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
});

export const POST = withApi(
  async (ctx) => {
    await requestCode(ctx.db, ctx.body.email, clientIp(ctx.req));
    return Response.json({ ok: true });
  },
  { schema, public: true },
);
