import { addDays, localDate, localMinutes, parseHHMM } from "./time";

// Pure booking rules: no database, no clock. The route feeds in what it loaded.

export type BookingErrorCode =
  | "BAD_REQUEST"
  | "PAST"
  | "TOO_FAR"
  | "OUTSIDE_HOURS"
  | "ROOM_CLOSED"
  | "BLOCKED"
  | "OVER_LIMIT"
  | "SLOT_TAKEN";

export const BOOKING_MESSAGES = {
  BAD_REQUEST: "Choose a start and end time on the half hour, between 30 and 120 minutes apart.",
  PAST: "That time has already passed. Choose a time in the future.",
  TOO_FAR: "Rooms can only be booked up to 14 days ahead.",
  OUTSIDE_HOURS: "The library is closed at that time. Choose a time within opening hours.",
  ROOM_CLOSED: "This room is closed and cannot be booked.",
  BLOCKED: "This room is unavailable at that time. Choose another time or room.",
  OVER_LIMIT: "You can book at most 120 minutes per day.",
  SLOT_TAKEN: "Someone else has just booked that slot. Pick another room or time.",
} as const satisfies Record<BookingErrorCode, string>;

export type BookingSettings = { horizonDays: number; maxMinutesPerDay: number; stepMinutes: number };
export const MIN_MINUTES = 30;
export const MAX_MINUTES = 120;

export const DEFAULT_SETTINGS: BookingSettings = { horizonDays: 14, maxMinutesPerDay: 120, stepMinutes: 30 };

export type Hours = { opens: string; closes: string } | undefined;
export type Interval = { startsAt: Date; endsAt: Date };

export class BookingError extends Error {
  constructor(
    readonly code: BookingErrorCode,
    message: string = BOOKING_MESSAGES[code],
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
  get status(): number {
    return this.code === "SLOT_TAKEN" ? 409 : 422;
  }
}

export const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;
export const overlaps = (a: Interval, b: Interval) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

export type CheckInput = Interval & {
  now: Date;
  roomOpen: boolean;
  /** Opening hours for the local weekday of the start; undefined = closed that day. */
  hours: Hours;
  /** Active blocks on this room. */
  blocks: Interval[];
  /** Minutes this member already has confirmed or completed on the same local day. */
  bookedMinutes: number;
  settings: BookingSettings;
};

/** Throws the first broken rule. SLOT_TAKEN is decided by the database constraint, not here. */
export function checkBooking(input: CheckInput): void {
  const { startsAt, endsAt, now, settings } = input;
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new BookingError("BAD_REQUEST");
  const minutes = minutesBetween(startsAt, endsAt);
  const grid = settings.stepMinutes;
  const onGrid = (d: Date) => localMinutes(d) % grid === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  if (minutes < MIN_MINUTES || minutes > MAX_MINUTES || minutes % grid !== 0 || !onGrid(startsAt) || !onGrid(endsAt)) {
    throw new BookingError("BAD_REQUEST");
  }
  if (startsAt <= now) throw new BookingError("PAST");
  const lastDay = addDays(localDate(now), settings.horizonDays);
  if (localDate(startsAt) > lastDay) throw new BookingError("TOO_FAR");
  if (!input.roomOpen) throw new BookingError("ROOM_CLOSED");
  if (!input.hours || localDate(startsAt) !== localDate(new Date(endsAt.getTime() - 1))) {
    throw new BookingError("OUTSIDE_HOURS");
  }
  const endMinutes = localMinutes(new Date(endsAt.getTime() - 1)) + 1;
  if (localMinutes(startsAt) < parseHHMM(input.hours.opens) || endMinutes > parseHHMM(input.hours.closes)) {
    throw new BookingError("OUTSIDE_HOURS");
  }
  if (input.blocks.some((b) => overlaps(b, input))) throw new BookingError("BLOCKED");
  const left = Math.max(0, settings.maxMinutesPerDay - input.bookedMinutes);
  if (minutes > left) {
    throw new BookingError("OVER_LIMIT", `${BOOKING_MESSAGES.OVER_LIMIT} You have ${left} minutes left today.`, {
      minutesLeft: left,
    });
  }
}

export type Alternative = { roomId: number; roomName: string; startsAt: string; endsAt: string };

/**
 * Free options near a request that lost the race: the same time in other rooms first, then
 * the same room shifted by whole steps. At most `limit`.
 */
export function findAlternatives(args: {
  request: Interval & { roomId: number };
  rooms: { id: number; name: string; open: boolean }[];
  busy: (Interval & { roomId: number })[];
  hours: Hours;
  stepMinutes: number;
  now: Date;
  limit?: number;
}): Alternative[] {
  const { request, rooms, busy, hours, stepMinutes, now, limit = 4 } = args;
  if (!hours) return [];
  const length = minutesBetween(request.startsAt, request.endsAt);
  const opens = parseHHMM(hours.opens);
  const closes = parseHHMM(hours.closes);
  const free = (roomId: number, startsAt: Date) => {
    const endsAt = new Date(startsAt.getTime() + length * 60_000);
    if (startsAt <= now || localDate(startsAt) !== localDate(request.startsAt)) return null;
    const s = localMinutes(startsAt);
    if (s < opens || s + length > closes) return null;
    const slot = { startsAt, endsAt };
    return busy.some((b) => b.roomId === roomId && overlaps(b, slot)) ? null : slot;
  };
  const out: Alternative[] = [];
  const push = (room: { id: number; name: string }, slot: Interval | null) => {
    if (slot) out.push({ roomId: room.id, roomName: room.name, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString() });
  };
  for (const room of rooms) {
    if (room.open && room.id !== request.roomId) push(room, free(room.id, request.startsAt));
  }
  const same = rooms.find((r) => r.id === request.roomId);
  if (same?.open) {
    for (let i = 1; i <= 8; i++) {
      for (const sign of [1, -1]) {
        const start = new Date(request.startsAt.getTime() + sign * i * stepMinutes * 60_000);
        push(same, free(same.id, start));
      }
    }
  }
  return out.slice(0, limit);
}

export type SlotState = "free" | "booked" | "closed";
export type Slot = { start: string; end: string; state: SlotState; bookingId?: number; memberName?: string };

/** Half-hour slots for one room on one local day, derived from hours, blocks and bookings. */
export function buildSlots(args: {
  date: string;
  hours: Hours;
  roomOpen: boolean;
  blocks: Interval[];
  bookings: (Interval & { id: number; mine: boolean; memberName?: string })[];
  stepMinutes: number;
  zonedToUtc: (date: string, minutes: number) => Date;
  showNames: boolean;
}): Slot[] {
  if (!args.hours) return [];
  const opens = parseHHMM(args.hours.opens);
  const closes = parseHHMM(args.hours.closes);
  const slots: Slot[] = [];
  for (let m = opens; m + args.stepMinutes <= closes; m += args.stepMinutes) {
    const slot = { startsAt: args.zonedToUtc(args.date, m), endsAt: args.zonedToUtc(args.date, m + args.stepMinutes) };
    const booking = args.bookings.find((b) => overlaps(b, slot));
    const closed = !args.roomOpen || args.blocks.some((b) => overlaps(b, slot));
    const base = { start: slot.startsAt.toISOString(), end: slot.endsAt.toISOString() };
    if (closed) slots.push({ ...base, state: "closed" });
    else if (booking) {
      slots.push({
        ...base,
        state: "booked",
        ...(args.showNames || booking.mine ? { bookingId: booking.id } : {}),
        ...(args.showNames && booking.memberName ? { memberName: booking.memberName } : {}),
      });
    } else slots.push({ ...base, state: "free" });
  }
  return slots;
}
