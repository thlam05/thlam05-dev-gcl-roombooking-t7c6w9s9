import {
  BLOCK_REASONS,
  ROOM_STATUSES,
  blocks,
  bookings,
  db,
  openingHours,
  rooms,
} from "@scaffold/db";
import { and, asc, eq, gt, lt } from "drizzle-orm";
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { audit } from "../audit";
import { enqueueEmail } from "../email";
import { requireStaff } from "../session";
import { currentMonth, isMonth, launchMonth, loadMonthlyReport, monthsBetween, recentAudit, reportToCsv } from "../report";
import { parseHHMM } from "../time";

export const staffRouter = Router();
staffRouter.use(requireStaff);

type Body = Record<string, unknown>;

export class BadRequest extends Error {}

const handle =
  (fn: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err) => {
      if (err instanceof BadRequest) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    });
  };

const body = (req: Request): Body => (req.body && typeof req.body === "object" ? (req.body as Body) : {});
const actor = (req: Request) => req.user?.id ?? null;

function paramId(req: Request): number | null {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function roomFields(input: Body, partial: boolean) {
  const out: Partial<typeof rooms.$inferInsert> = {};
  if (!partial || input.name !== undefined) {
    if (typeof input.name !== "string" || !input.name.trim()) throw new BadRequest("Room name is required");
    out.name = input.name.trim();
  }
  if (!partial || input.seats !== undefined) {
    if (!Number.isInteger(input.seats) || (input.seats as number) < 1) {
      throw new BadRequest("Seats must be a whole number of at least 1");
    }
    out.seats = input.seats as number;
  }
  if (input.description !== undefined) {
    if (typeof input.description !== "string") throw new BadRequest("Description must be text");
    out.description = input.description;
  }
  if (input.status !== undefined) {
    if (!(ROOM_STATUSES as readonly unknown[]).includes(input.status)) {
      throw new BadRequest("Status must be open or closed");
    }
    out.status = input.status as (typeof ROOM_STATUSES)[number];
  }
  return out;
}

staffRouter.get(
  "/rooms",
  handle(async (_req, res) => {
    res.json({ rooms: await db.select().from(rooms).orderBy(asc(rooms.name)) });
  }),
);

staffRouter.post(
  "/rooms",
  handle(async (req, res) => {
    const [room] = await db.insert(rooms).values(roomFields(body(req), false) as typeof rooms.$inferInsert).returning();
    await audit(actor(req), "room.create", "room", room!.id);
    res.status(201).json({ room });
  }),
);

staffRouter.patch(
  "/rooms/:id",
  handle(async (req, res) => {
    const id = paramId(req);
    const changes = roomFields(body(req), true);
    if (id === null || Object.keys(changes).length === 0) throw new BadRequest("Nothing to update");
    const [room] = await db.update(rooms).set(changes).where(eq(rooms.id, id)).returning();
    if (!room) {
      res.status(404).json({ error: "Room not found" });
      return;
    }
    await audit(actor(req), "room.update", "room", room.id);
    res.json({ room });
  }),
);

staffRouter.get(
  "/opening-hours",
  handle(async (_req, res) => {
    res.json({ hours: await db.select().from(openingHours).orderBy(asc(openingHours.weekday)) });
  }),
);

type Hours = { weekday: number; opens: string; closes: string };

export function parseHours(input: unknown): Hours[] {
  if (!Array.isArray(input)) throw new BadRequest("hours must be a list");
  const seen = new Set<number>();
  return input.map((raw) => {
    const row = (raw ?? {}) as Body;
    const weekday = row.weekday;
    if (!Number.isInteger(weekday) || (weekday as number) < 0 || (weekday as number) > 6) {
      throw new BadRequest("Weekday must be 0 (Sunday) to 6 (Saturday)");
    }
    if (seen.has(weekday as number)) throw new BadRequest("Each weekday may appear once");
    seen.add(weekday as number);
    let opens: number;
    let closes: number;
    try {
      opens = parseHHMM(String(row.opens));
      closes = parseHHMM(String(row.closes));
    } catch {
      throw new BadRequest("Times must look like 09:00");
    }
    if (opens >= closes || closes > 24 * 60) throw new BadRequest("Closing time must be after opening time");
    const pad = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    return { weekday: weekday as number, opens: pad(opens), closes: pad(closes) };
  });
}

// Replaces the whole week: a weekday left out of the list is closed.
staffRouter.put(
  "/opening-hours",
  handle(async (req, res) => {
    const rows = parseHours(body(req).hours);
    await db.transaction(async (tx) => {
      await tx.delete(openingHours);
      if (rows.length) await tx.insert(openingHours).values(rows);
    });
    await audit(actor(req), "opening_hours.update", "opening_hours", null);
    res.json({ hours: rows.sort((a, b) => a.weekday - b.weekday) });
  }),
);

staffRouter.get(
  "/blocks",
  handle(async (_req, res) => {
    const list = await db.select().from(blocks).where(eq(blocks.status, "active")).orderBy(asc(blocks.startsAt));
    res.json({ blocks: list });
  }),
);

function overlappingBookings(roomId: number, startsAt: Date, endsAt: Date) {
  return db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.roomId, roomId),
        eq(bookings.status, "confirmed"),
        lt(bookings.startsAt, endsAt),
        gt(bookings.endsAt, startsAt),
      ),
    )
    .orderBy(asc(bookings.startsAt));
}

staffRouter.post(
  "/blocks",
  handle(async (req, res) => {
    const input = body(req);
    const roomId = input.roomId;
    if (!Number.isInteger(roomId)) throw new BadRequest("roomId is required");
    const startsAt = new Date(String(input.startsAt));
    const endsAt = new Date(String(input.endsAt));
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new BadRequest("Start and end must be valid date-times");
    }
    if (startsAt >= endsAt) throw new BadRequest("End must be after start");
    if (!(BLOCK_REASONS as readonly unknown[]).includes(input.reason)) {
      throw new BadRequest(`Reason must be one of: ${BLOCK_REASONS.join(", ")}`);
    }
    const reason = input.reason as (typeof BLOCK_REASONS)[number];
    const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId as number));
    if (!room) {
      res.status(404).json({ error: "Room not found" });
      return;
    }

    const clashing = await overlappingBookings(room.id, startsAt, endsAt);
    if (clashing.length && input.confirm !== true) {
      res.status(409).json({ error: { code: "BLOCK_CONFLICTS", bookings: clashing } });
      return;
    }

    const block = await db.transaction(async (tx) => {
      const [created] = await tx.insert(blocks).values({ roomId: room.id, startsAt, endsAt, reason }).returning();
      for (const booking of clashing) {
        await tx
          .update(bookings)
          .set({ status: "cancelled_staff", cancelReason: reason })
          .where(and(eq(bookings.id, booking.id), eq(bookings.status, "confirmed")));
      }
      return created!;
    });

    await audit(actor(req), "block.create", "block", block.id);
    for (const booking of clashing) {
      await audit(actor(req), "booking.cancel_staff", "booking", booking.id);
      if (booking.userId !== null) {
        await enqueueEmail("booking_cancelled_staff", {
          userId: booking.userId,
          data: {
            bookingId: booking.id,
            roomId: booking.roomId,
            startsAt: booking.startsAt.toISOString(),
            endsAt: booking.endsAt.toISOString(),
            reason,
          },
        });
      }
    }
    res.status(201).json({ block, cancelled: clashing.length });
  }),
);

staffRouter.delete(
  "/blocks/:id",
  handle(async (req, res) => {
    const id = paramId(req);
    const [block] =
      id === null
        ? []
        : await db.update(blocks).set({ status: "removed" }).where(and(eq(blocks.id, id), eq(blocks.status, "active"))).returning();
    if (!block) {
      res.status(404).json({ error: "Block not found" });
      return;
    }
    await audit(actor(req), "block.remove", "block", block.id);
    res.json({ ok: true });
  }),
);

async function selectedMonth(req: Request): Promise<string> {
  const month = req.query.month ?? currentMonth();
  if (!isMonth(month)) throw new BadRequest("month must look like 2026-03");
  const first = await launchMonth();
  if (month < first || month > currentMonth()) throw new BadRequest(`month must be between ${first} and ${currentMonth()}`);
  return month;
}

staffRouter.get(
  "/reports/monthly",
  handle(async (req, res) => {
    const month = await selectedMonth(req);
    const report = await loadMonthlyReport(month);
    res.json({ ...report, months: monthsBetween(await launchMonth(), currentMonth()) });
  }),
);

staffRouter.get(
  "/reports/monthly.csv",
  handle(async (req, res) => {
    const month = await selectedMonth(req);
    res.type("text/csv").set("Content-Disposition", `attachment; filename="report-${month}.csv"`);
    res.send(reportToCsv(await loadMonthlyReport(month)));
  }),
);

staffRouter.get(
  "/audit",
  handle(async (req, res) => {
    const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 100, 1), 500);
    res.json({ entries: await recentAudit(limit) });
  }),
);
