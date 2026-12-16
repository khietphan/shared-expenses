// nexxo-fp: 4fe448d6
import { withApi } from "@/server/http/with-api";
import { createExpense, expenseInput } from "@/server/ledger";

export const POST = withApi(
  async (ctx) =>
    Response.json(
      await createExpense(ctx.db, { groupId: ctx.params.id, userId: ctx.userId as string }, ctx.body),
      { status: 201 },
    ),
  { schema: expenseInput, member: true, idempotent: true },
);
