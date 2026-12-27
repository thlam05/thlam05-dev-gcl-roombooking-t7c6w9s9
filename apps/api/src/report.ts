import { auditLog, blocks, bookings, db, openingHours, rooms, users } from "@scaffold/db";
import { and, asc, desc, eq, gt, lt, min } from "drizzle-orm";
import { config } from "./config";
import { addDays, localDate, localParts, parseHHMM, startOfLocalDay, zonedToUtc } from "./time";

export type ReportBooking = { roomId: number; startsAt: Date; endsAt: Date; status: string };
export type ReportBlock = { roomId: number; startsAt: Date; endsAt: Date };
export type ReportHours = { weekday: number; opens: string; closes: string };

export type RoomStats = {
  /** null for the all-rooms row */
  roomId: number | null;
  bookings: number;
  hoursBooked: number;
  openingHours: number;
  /** hoursBooked / openingHours, 0 when the room has no opening hours */
  shareUsed: number;
  cancelledByMember: number;
  cancelledByStaff: number;
  blockedHours: number;
  busiestWeekday: number | null;
  busiestHour: number | null;
};

export type MonthlyReport = { month: string; rooms: RoomStats[]; all: RoomStats };

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MIN = 60_000;

export function isMonth(value: unknown): value is string {
  return typeof value === "string" && MONTH_RE.test(value);
}

export function currentMonth(now = new Date()): string {
  return localDate(now).slice(0, 7);
}

/** Every "YYYY-MM" from `from` to `to` inclusive. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

function monthDates(month: string): string[] {
  const first = `${month}-01`;
  const dates: string[] = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) dates.push(d);
  return dates;
}

type Interval = [number, number];

/** Opening windows (UTC ms) per local day of the month. */
function openingWindows(month: string, hours: ReportHours[], tz: string): Interval[] {
  const byWeekday = new Map(hours.map((h) => [h.weekday, h]));
  const out: Interval[] = [];
  for (const date of monthDates(month)) {
    const weekday = localParts(startOfLocalDay(date, tz), tz).weekday;
    const h = byWeekday.get(weekday);
    if (!h) continue;
    out.push([zonedToUtc(date, parseHHMM(h.opens), tz).getTime(), zonedToUtc(date, parseHHMM(h.closes), tz).getTime()]);
  }
  return out;
}

function merge(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

function overlapMs(a: Interval[], b: Interval[]): number {
  let total = 0;
  for (const [s1, e1] of a) for (const [s2, e2] of b) total += Math.max(0, Math.min(e1, e2) - Math.max(s1, s2));
  return total;
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

type Tally = { weekday: number[]; hour: number[] };

function spread(tally: Tally, b: ReportBooking, tz: string) {
  let cursor = b.startsAt.getTime();
  const end = b.endsAt.getTime();
  while (cursor < end) {
    const p = localParts(new Date(cursor), tz);
    const next = Math.min(end, cursor + (60 - p.minute) * MIN);
    const minutes = (next - cursor) / MIN;
    tally.weekday[p.weekday]! += minutes;
    tally.hour[p.hour]! += minutes;
    cursor = next;
  }
}

function busiest(counts: number[]): number | null {
  const top = Math.max(...counts);
  return top > 0 ? counts.indexOf(top) : null;
}

function statsFor(
  roomId: number | null,
  month: string,
  tz: string,
  windows: Interval[],
  roomBookings: ReportBooking[],
  roomBlocks: ReportBlock[],
  roomCount: number,
): RoomStats {
  const [monthStart, monthEnd] = [startOfLocalDay(`${month}-01`, tz).getTime(), startOfLocalDay(addDays(monthDates(month).at(-1)!, 1), tz).getTime()];
  const inMonth = roomBookings.filter((b) => b.startsAt.getTime() >= monthStart && b.startsAt.getTime() < monthEnd);
  const used = inMonth.filter((b) => b.status === "confirmed" || b.status === "completed");
  const tally: Tally = { weekday: Array(7).fill(0), hour: Array(24).fill(0) };
  let bookedMs = 0;
  for (const b of used) {
    bookedMs += b.endsAt.getTime() - b.startsAt.getTime();
    spread(tally, b, tz);
  }
  const perRoomBlocks = new Map<number, Interval[]>();
  for (const b of roomBlocks) {
    const list = perRoomBlocks.get(b.roomId) ?? [];
    list.push([b.startsAt.getTime(), b.endsAt.getTime()]);
    perRoomBlocks.set(b.roomId, list);
  }
  let blockedMs = 0;
  for (const list of perRoomBlocks.values()) blockedMs += overlapMs(merge(list), windows);
  const openMs = overlapMs(windows, windows.length ? [[monthStart, monthEnd]] : []) * roomCount;
  return {
    roomId,
    bookings: used.length,
    hoursBooked: round(bookedMs / 3_600_000, 2),
    openingHours: round(openMs / 3_600_000, 2),
    shareUsed: openMs ? round(bookedMs / openMs, 4) : 0,
    cancelledByMember: inMonth.filter((b) => b.status === "cancelled_member").length,
    cancelledByStaff: inMonth.filter((b) => b.status === "cancelled_staff").length,
    blockedHours: round(blockedMs / 3_600_000, 2),
    busiestWeekday: busiest(tally.weekday),
    busiestHour: busiest(tally.hour),
  };
}

/** Pure report maths: rooms are ids, times are instants, the month is read on the library's wall clock. */
export function computeMonthlyReport(input: {
  month: string;
  roomIds: number[];
  hours: ReportHours[];
  bookings: ReportBooking[];
  blocks: ReportBlock[];
  timeZone?: string;
}): MonthlyReport {
  const tz = input.timeZone ?? config.timezone();
  const windows = openingWindows(input.month, input.hours, tz);
  const perRoom = input.roomIds.map((id) =>
    statsFor(
      id,
      input.month,
      tz,
      windows,
      input.bookings.filter((b) => b.roomId === id),
      input.blocks.filter((b) => b.roomId === id),
      1,
    ),
  );
  const all = statsFor(null, input.month, tz, windows, input.bookings, input.blocks, input.roomIds.length);
  return { month: input.month, rooms: perRoom, all };
}

/** The first month the library has any data for: months before it are not selectable. */
export async function launchMonth(): Promise<string> {
  const [u] = await db.select({ at: min(users.createdAt) }).from(users);
  const [b] = await db.select({ at: min(bookings.startsAt) }).from(bookings);
  const times = [u?.at, b?.at].filter((t): t is Date => t instanceof Date);
  if (!times.length) return currentMonth();
  return localDate(new Date(Math.min(...times.map((t) => t.getTime())))).slice(0, 7);
}

export async function loadMonthlyReport(month: string): Promise<MonthlyReport> {
  const tz = config.timezone();
  const start = startOfLocalDay(`${month}-01`, tz);
  const end = startOfLocalDay(addDays(monthDates(month).at(-1)!, 1), tz);
  const [roomRows, hours, bookingRows, blockRows] = await Promise.all([
    db.select({ id: rooms.id }).from(rooms).orderBy(asc(rooms.id)),
    db.select().from(openingHours),
    db
      .select({ roomId: bookings.roomId, startsAt: bookings.startsAt, endsAt: bookings.endsAt, status: bookings.status })
      .from(bookings)
      .where(and(gt(bookings.startsAt, new Date(start.getTime() - 1)), lt(bookings.startsAt, end))),
    db
      .select({ roomId: blocks.roomId, startsAt: blocks.startsAt, endsAt: blocks.endsAt })
      .from(blocks)
      .where(and(eq(blocks.status, "active"), lt(blocks.startsAt, end), gt(blocks.endsAt, start))),
  ]);
  return computeMonthlyReport({
    month,
    roomIds: roomRows.map((r) => r.id),
    hours,
    bookings: bookingRows,
    blocks: blockRows,
    timeZone: tz,
  });
}

export function recentAudit(limit: number) {
  return db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(limit);
}

const CSV_HEADER = [
  "room_id",
  "bookings",
  "hours_booked",
  "opening_hours",
  "share_used",
  "cancelled_by_member",
  "cancelled_by_staff",
  "blocked_hours",
  "busiest_weekday",
  "busiest_hour",
];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Rooms appear by id only: the export never carries a room or member name. */
export function reportToCsv(report: MonthlyReport): string {
  const row = (s: RoomStats) =>
    [
      s.roomId ?? "all",
      s.bookings,
      s.hoursBooked,
      s.openingHours,
      s.shareUsed,
      s.cancelledByMember,
      s.cancelledByStaff,
      s.blockedHours,
      s.busiestWeekday === null ? "" : DAY_NAMES[s.busiestWeekday],
      s.busiestHour ?? "",
    ].join(",");
  return [CSV_HEADER.join(","), row(report.all), ...report.rooms.map(row)].join("\n") + "\n";
}
