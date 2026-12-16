// nexxo-fp: 6779d151
import { withApi } from "@/server/http/with-api";
import { voidInput, voidRecord } from "@/server/ledger";

export const POST = withApi(
  async (ctx) =>
    Response.json(
      await voidRecord(ctx.db, { groupId: ctx.params.id, userId: ctx.userId as string }, ctx.body),
      { status: 201 },
    ),
  { schema: voidInput, member: true, idempotent: true },
);
