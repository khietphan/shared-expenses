// nexxo-fp: c84b1032
import { z } from "zod";
import { CURRENCIES } from "@/domain/money";
import { createGroup } from "@/server/groups";
import { withApi } from "@/server/http/with-api";

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  currency: z.enum(Object.keys(CURRENCIES) as [keyof typeof CURRENCIES]),
});

export const POST = withApi(
  async ({ db, userId, body }) => {
    const group = await createGroup(db, userId as string, body.name, body.currency);
    return Response.json(group, { status: 201 });
  },
  { schema },
);
