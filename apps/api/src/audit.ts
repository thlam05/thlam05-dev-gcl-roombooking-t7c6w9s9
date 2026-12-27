import { auditLog, db } from "@scaffold/db";

/** Record who did what to which row. Ids only: never names, addresses or free text. */
export async function audit(
  actorId: number | null,
  action: string,
  targetType: string,
  targetId: number | null,
): Promise<void> {
  await db.insert(auditLog).values({ actorUserId: actorId, action, targetType, targetId });
}
