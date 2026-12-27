import { db, emails } from "@scaffold/db";
import { asc, desc, gt } from "drizzle-orm";

export type StoredMail = { kind: string; address: string; userId: number | null; data: Record<string, unknown> };

let baseline = 0;

/** Forget everything stored so far; `mailSince` then returns only newer rows. */
export async function markMail(): Promise<void> {
  const [last] = await db.select({ id: emails.id }).from(emails).orderBy(desc(emails.id)).limit(1);
  baseline = last?.id ?? 0;
}

/** Emails stored by the real outbox since the last `markMail`, oldest first. */
export async function mailSince(): Promise<StoredMail[]> {
  const rows = await db.select().from(emails).where(gt(emails.id, baseline)).orderBy(asc(emails.id));
  return rows.map((r) => ({
    kind: r.kind,
    address: r.toAddress,
    userId: r.toUserId,
    data: (r.payload as { data?: Record<string, unknown> }).data ?? {},
  }));
}
