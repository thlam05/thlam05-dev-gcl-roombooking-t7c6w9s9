import { blocks, bookings, db, openingHours, rooms, settings, users } from "@scaffold/db";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { audit } from "./audit";
import {
  BOOKING_MESSAGES,
  BookingError,
  DEFAULT_SETTINGS,
  checkBooking,
  findAlternatives,
  type BookingSettings,
} from "./booking-rules";
import { enqueueEmail } from "./mail-port";
import { addDays, localDate, localParts, startOfLocalDay } from "./time";

export type BookingInput = { roomId: number; startsAt: Date; endsAt: Date };

export async function loadSettings(): Promise<BookingSettings> {
  const rows = await db.select().from(settings);
  const map = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  const pick = (key: string, fallback: number) => (Number.isFinite(map[key]) && map[key]! > 0 ? map[key]! : fallback);
  return {
    horizonDays: pick("booking_horizon_days", DEFAULT_SETTINGS.horizonDays),
    maxMinutesPerDay: pick("max_minutes_per_day", DEFAULT_SETTINGS.maxMinutesPerDay),
    stepMinutes: pick("booking_step_minutes", DEFAULT_SETTINGS.stepMinutes),
  };
}

/** Mark confirmed bookings whose end time has passed as completed. */
export async function completeFinished(now = new Date()): Promise<number> {
  const done = await db
    .update(bookings)
    .set({ status: "completed" })
    .where(and(eq(bookings.status, "confirmed"), lt(bookings.endsAt, now)))
    .returning({ id: bookings.id });
  return done.length;
}

function isExclusionViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23P01" || e?.cause?.code === "23P01";
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function alternativesFor(tx: Tx | typeof db, input: BookingInput, cfg: BookingSettings, now: Date) {
  const day = localDate(input.startsAt);
  const from = startOfLocalDay(day);
  const to = startOfLocalDay(addDays(day, 1));
  const [roomRows, bookingRows, blockRows, hours] = await Promise.all([
    tx.select().from(rooms),
    tx
      .select({ roomId: bookings.roomId, startsAt: bookings.startsAt, endsAt: bookings.endsAt })
      .from(bookings)
      .where(and(eq(bookings.status, "confirmed"), lt(bookings.startsAt, to), gt(bookings.endsAt, from))),
    tx
      .select({ roomId: blocks.roomId, startsAt: blocks.startsAt, endsAt: blocks.endsAt })
      .from(blocks)
      .where(and(eq(blocks.status, "active"), lt(blocks.startsAt, to), gt(blocks.endsAt, from))),
    tx.select().from(openingHours).where(eq(openingHours.weekday, localParts(input.startsAt).weekday)),
  ]);
  return findAlternatives({
    request: input,
    rooms: roomRows.map((r) => ({ id: r.id, name: r.name, open: r.status === "open" })),
    busy: [...bookingRows, ...blockRows],
    hours: hours[0],
    stepMinutes: cfg.stepMinutes,
    now,
  });
}

/**
 * One transaction per booking: an advisory lock on (member, local day) serialises the daily
 * total, and the exclusion constraint on bookings decides who wins a contested slot.
 */
export async function createBooking(
  actor: { id: number; role: "member" | "staff" },
  memberId: number,
  input: BookingInput,
  now = new Date(),
) {
  const cfg = await loadSettings();
  const day = localDate(input.startsAt);
  let created: { id: number; roomName: string };
  try {
    created = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${memberId}:${day}`}))`);
      const [room] = await tx.select().from(rooms).where(eq(rooms.id, input.roomId));
      if (!room) throw new BookingError("BAD_REQUEST", "That room does not exist.");
      const [hours] = await tx.select().from(openingHours).where(eq(openingHours.weekday, localParts(input.startsAt).weekday));
      const blockRows = await tx
        .select({ startsAt: blocks.startsAt, endsAt: blocks.endsAt })
        .from(blocks)
        .where(
          and(
            eq(blocks.roomId, input.roomId),
            eq(blocks.status, "active"),
            lt(blocks.startsAt, input.endsAt),
            gt(blocks.endsAt, input.startsAt),
          ),
        );
      const dayStart = startOfLocalDay(day);
      const dayEnd = startOfLocalDay(addDays(day, 1));
      const [total] = await tx
        .select({
          minutes: sql<number>`coalesce(sum(extract(epoch from (${bookings.endsAt} - ${bookings.startsAt})) / 60), 0)::float8`,
        })
        .from(bookings)
        .where(
          and(
            eq(bookings.userId, memberId),
            inArray(bookings.status, ["confirmed", "completed"]),
            sql`${bookings.startsAt} >= ${dayStart.toISOString()}::timestamptz`,
            sql`${bookings.startsAt} < ${dayEnd.toISOString()}::timestamptz`,
          ),
        );
      checkBooking({
        ...input,
        now,
        roomOpen: room.status === "open",
        hours,
        blocks: blockRows,
        bookedMinutes: Number(total?.minutes ?? 0),
        settings: cfg,
      });
      const [row] = await tx
        .insert(bookings)
        .values({ ...input, userId: memberId, createdBy: actor.id })
        .returning({ id: bookings.id });
      return { id: row!.id, roomName: room.name };
    });
  } catch (err) {
    if (isExclusionViolation(err)) {
      const alternatives = await alternativesFor(db, input, cfg, now);
      throw new BookingError("SLOT_TAKEN", BOOKING_MESSAGES.SLOT_TAKEN, { alternatives });
    }
    throw err;
  }
  await audit(actor.id, "booking.create", "booking", created.id);
  await enqueueEmail("booking_made", {
    userId: memberId,
    data: {
      bookingId: created.id,
      roomName: created.roomName,
      startsAt: input.startsAt.toISOString(),
      endsAt: input.endsAt.toISOString(),
    },
  });
  return created;
}

export async function cancelBooking(
  actor: { id: number; role: "member" | "staff" },
  bookingId: number,
  reason: string | undefined,
  now = new Date(),
) {
  const [row] = await db
    .select({ booking: bookings, roomName: rooms.name })
    .from(bookings)
    .innerJoin(rooms, eq(rooms.id, bookings.roomId))
    .where(eq(bookings.id, bookingId));
  if (!row || (actor.role !== "staff" && row.booking.userId !== actor.id)) return { error: "not_found" as const };
  const b = row.booking;
  if (b.status !== "confirmed" || (actor.role !== "staff" && b.startsAt <= now)) return { error: "not_cancellable" as const };
  const status = actor.role === "staff" ? "cancelled_staff" : "cancelled_member";
  const [updated] = await db
    .update(bookings)
    .set({ status, cancelReason: reason?.trim() || null })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, "confirmed")))
    .returning({ id: bookings.id });
  if (!updated) return { error: "not_cancellable" as const };
  await audit(actor.id, "booking.cancel", "booking", bookingId);
  if (status === "cancelled_member" && b.userId !== null) {
    await enqueueEmail("booking_cancelled_member", {
      userId: b.userId,
      data: {
        bookingId,
        roomName: row.roomName,
        startsAt: b.startsAt.toISOString(),
        endsAt: b.endsAt.toISOString(),
      },
    });
  }
  return { ok: true as const };
}

export async function memberExists(id: number): Promise<boolean> {
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.status, "active")));
  return Boolean(u);
}
