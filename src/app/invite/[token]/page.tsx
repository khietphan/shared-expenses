// nexxo-fp: 981b34f0
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { JoinButton } from "@/components/join-button";
import { getDb } from "@/db/client";
import { members } from "@/db/schema";
import { requireUser } from "@/server/auth/require-user";
import { findInvite } from "@/server/groups";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser(`/invite/${token}`);
  const db = getDb();
  const invite = await findInvite(db, token);
  if (!invite) notFound();

  const [existing] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.groupId, invite.groupId), eq(members.userId, user.id)))
    .limit(1);
  if (existing) redirect(`/groups/${invite.groupId}`);

  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold">Join {invite.groupName}</h1>
      <p className="text-gray-600">You have been invited to join this group.</p>
      <JoinButton token={token} />
    </main>
  );
}
