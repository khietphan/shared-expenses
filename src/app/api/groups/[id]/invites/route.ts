// nexxo-fp: 879b187c
import { createInvite } from "@/server/groups";
import { withApi } from "@/server/http/with-api";

export const POST = withApi(
  async ({ db, params, userId }) => {
    const token = await createInvite(db, params.id, userId as string);
    const url = `${new URL(process.env.APP_ORIGIN as string).origin}/invite/${token}`;
    return Response.json({ url, token }, { status: 201 });
  },
  { member: true },
);
