import { logger } from "./logger";

export type BookingEmailKind = "booking_made" | "booking_cancelled_member";
export type BookingEmailData = Record<string, string | number | null | undefined>;

/**
 * Same signature as enqueueEmail in outbox.ts (GRT-4). Until that lands on main this is a thin
 * stand-in that logs the id only; switching is a one-line change of the implementation here.
 */
export async function enqueueEmail(
  kind: BookingEmailKind,
  opts: { userId: number; data?: BookingEmailData },
): Promise<number> {
  logger.info({ kind, userId: opts.userId }, "email enqueued (stand-in)");
  return 0;
}
