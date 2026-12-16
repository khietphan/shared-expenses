// nexxo-fp: 553ac7ee
import { eq } from "drizzle-orm";
import { z } from "zod";
import { users } from "@/db/schema";
import { withApi } from "@/server/http/with-api";

const schema = z.object({ displayName: z.string().trim().min(1).max(50) });

export const POST = withApi(
  async (ctx) => {
    await ctx.db
      .update(users)
      .set({ displayName: ctx.body.displayName })
      .where(eq(users.id, ctx.userId as string));
    return Response.json({ ok: true });
  },
  { schema },
);
