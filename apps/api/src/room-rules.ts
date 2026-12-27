import type { ROOM_STATUSES } from "@scaffold/db";

/** A closed room keeps its history and reports but takes no new bookings. */
export function roomAcceptsBookings(room: { status: (typeof ROOM_STATUSES)[number] }): boolean {
  return room.status === "open";
}
