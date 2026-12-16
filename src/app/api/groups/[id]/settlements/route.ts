// nexxo-fp: 3cf3e00d
import { withApi } from "@/server/http/with-api";
import { createSettlement, settlementInput } from "@/server/ledger";

export const POST = withApi(
  async (ctx) =>
    Response.json(
      await createSettlement(ctx.db, { groupId: ctx.params.id, userId: ctx.userId as string }, ctx.body),
      { status: 201 },
    ),
  { schema: settlementInput, member: true, idempotent: true },
);
