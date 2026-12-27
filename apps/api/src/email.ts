// Stand-in for the outbound mail queue until C3 (GRT-4) lands. Same call shape as the real
// enqueueEmail(kind, ...): C3 replaces this module's body, callers stay as they are.
export type QueuedEmail = {
  kind: "booking_cancelled_staff";
  toUserId: number;
  payload: Record<string, unknown>;
};

export const outbox: QueuedEmail[] = [];

export async function enqueueEmail(
  kind: QueuedEmail["kind"],
  toUserId: number,
  payload: Record<string, unknown>,
): Promise<void> {
  outbox.push({ kind, toUserId, payload });
}
