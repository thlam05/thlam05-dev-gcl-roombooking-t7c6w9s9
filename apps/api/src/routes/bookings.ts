import { bookings, db, rooms } from "@scaffold/db";
import { desc, eq } from "drizzle-orm";
import { Router } from "express";
import { BookingError } from "../booking-rules";
import { cancelBooking, completeFinished, createBooking, memberExists } from "../bookings-service";
import { requireMember } from "../session";

export const bookingsRouter = Router();
bookingsRouter.use(requireMember);

bookingsRouter.get("/mine", async (req, res, next) => {
  try {
    await completeFinished();
    const rows = await db
      .select({
        id: bookings.id,
        roomId: bookings.roomId,
        roomName: rooms.name,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        status: bookings.status,
      })
      .from(bookings)
      .innerJoin(rooms, eq(rooms.id, bookings.roomId))
      .where(eq(bookings.userId, req.user!.id))
      .orderBy(desc(bookings.startsAt));
    res.json({ bookings: rows });
  } catch (err) {
    next(err);
  }
});

const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const isInstant = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

function parseCreate(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isId(b.roomId) || !isInstant(b.startsAt) || !isInstant(b.endsAt)) return null;
  if (b.memberId !== undefined && !isId(b.memberId)) return null;
  return { roomId: b.roomId, startsAt: b.startsAt, endsAt: b.endsAt, memberId: b.memberId as number | undefined };
}

bookingsRouter.post("/", async (req, res, next) => {
  try {
    const body = parseCreate(req.body);
    if (!body) {
      res.status(400).json({ error: { code: "BAD_REQUEST", message: "Invalid booking request" } });
      return;
    }
    const actor = req.user!;
    if (body.memberId !== undefined && actor.role !== "staff") {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "Staff only" } });
      return;
    }
    const memberId = body.memberId ?? actor.id;
    if (memberId !== actor.id && !(await memberExists(memberId))) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Member not found" } });
      return;
    }
    const created = await createBooking(actor, memberId, {
      roomId: body.roomId,
      startsAt: new Date(body.startsAt),
      endsAt: new Date(body.endsAt),
    });
    res.status(201).json({ id: created.id });
  } catch (err) {
    if (err instanceof BookingError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
      return;
    }
    next(err);
  }
});

bookingsRouter.post("/:id/cancel", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 500) : undefined;
    if (!Number.isInteger(id)) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });
      return;
    }
    const result = await cancelBooking(req.user!, id, reason);
    if ("error" in result) {
      if (result.error === "not_found") res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });
      else res.status(409).json({ error: { code: "NOT_CANCELLABLE", message: "This booking can no longer be cancelled." } });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
