// nexxo-fp: 2d10075e
import { joinByInvite } from "@/server/groups";
import { withApi } from "@/server/http/with-api";

export const POST = withApi(async ({ db, params, userId }) => {
  const { groupId } = await joinByInvite(db, params.token, userId as string);
  return Response.json({ groupId });
});
