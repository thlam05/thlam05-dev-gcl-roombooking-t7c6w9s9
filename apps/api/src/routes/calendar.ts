import { blocks, bookings, db, openingHours, rooms, users } from "@scaffold/db";
import { and, asc, eq, gt, inArray, lt } from "drizzle-orm";
import { Router } from "express";
import { buildSlots } from "../booking-rules";
import { completeFinished, loadSettings } from "../bookings-service";
import { requireMember } from "../session";
import { addDays, localDate, localParts, startOfLocalDay, zonedToUtc } from "../time";

export const calendarRouter = Router();

const DATE = /^\d{4}-\d{2}-\d{2}$/;

calendarRouter.get("/", requireMember, async (req, res, next) => {
  try {
    const date = typeof req.query.date === "string" ? req.query.date : localDate(new Date());
    const from = DATE.test(date) ? startOfLocalDay(date) : null;
    if (!from || Number.isNaN(from.getTime()) || localDate(from) !== date) {
      res.status(400).json({ error: { code: "VALIDATION", message: "date must be YYYY-MM-DD" } });
      return;
    }
    const to = startOfLocalDay(addDays(date, 1));
    const user = req.user!;
    const isStaff = user.role === "staff";
    await completeFinished();
    const cfg = await loadSettings();
    const [roomRows, hours, blockRows, bookingRows] = await Promise.all([
      db.select().from(rooms).orderBy(asc(rooms.id)),
      db.select().from(openingHours).where(eq(openingHours.weekday, localParts(zonedToUtc(date, 12 * 60)).weekday)),
      db
        .select()
        .from(blocks)
        .where(and(eq(blocks.status, "active"), lt(blocks.startsAt, to), gt(blocks.endsAt, from))),
      db
        .select({
          id: bookings.id,
          roomId: bookings.roomId,
          userId: bookings.userId,
          startsAt: bookings.startsAt,
          endsAt: bookings.endsAt,
          memberName: users.name,
        })
        .from(bookings)
        .leftJoin(users, eq(users.id, bookings.userId))
        .where(
          and(
            inArray(bookings.status, ["confirmed", "completed"]),
            lt(bookings.startsAt, to),
            gt(bookings.endsAt, from),
          ),
        ),
    ]);
    res.json({
      date,
      rooms: roomRows.map((room) => ({
        roomId: room.id,
        name: room.name,
        slots: buildSlots({
          date,
          hours: hours[0],
          roomOpen: room.status === "open",
          blocks: blockRows.filter((b) => b.roomId === room.id),
          bookings: bookingRows
            .filter((b) => b.roomId === room.id)
            .map((b) => ({ ...b, mine: b.userId === user.id, memberName: b.memberName ?? undefined })),
          stepMinutes: cfg.stepMinutes,
          zonedToUtc,
          showNames: isStaff,
        }),
      })),
    });
  } catch (err) {
    next(err);
  }
});
