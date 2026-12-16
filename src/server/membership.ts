// nexxo-fp: 37823454
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { members } from "@/db/schema";
import { NotFound } from "@/server/http/errors";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requireMember(db: Db, groupId: string, userId: string): Promise<void> {
  if (!UUID_RE.test(groupId)) throw new NotFound();
  const rows = await db
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.groupId, groupId), eq(members.userId, userId)))
    .limit(1);
  if (rows.length === 0) throw new NotFound();
}
