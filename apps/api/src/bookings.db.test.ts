import { bookings, db, getPool, openingHours, rooms, users } from "@scaffold/db";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { bootstrap } from "./bootstrap";
import { cancelBooking, completeFinished, createBooking } from "./bookings-service";
import { seed } from "./seed";
import { createSession } from "./session";
import { addDays, localDate, zonedToUtc } from "./time";

// Needs a real Postgres (DATABASE_URL); CI provides one.
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("booking against Postgres", () => {
  let memberId = 0;
  let otherId = 0;
  let staffId = 0;
  let roomIds: number[] = [];
  let day = "";
  const at = (hhmm: string, d = day) => {
    const [h, m] = hhmm.split(":").map(Number);
    return zonedToUtc(d, h! * 60 + m!);
  };

  beforeAll(async () => {
    process.env.PASSWORD_SEED = "test-password";
    await bootstrap();
    await seed();
    // Hours every day so the suite does not depend on which weekday it runs.
    for (let weekday = 0; weekday < 7; weekday++) {
      await db.insert(openingHours).values({ weekday, opens: "09:00", closes: "20:00" }).onConflictDoNothing();
    }
    const found = await db.select().from(users);
    memberId = found.find((u) => u.email === "member@demo.example")!.id;
    otherId = found.find((u) => u.email === "member-2@demo.example")!.id;
    staffId = found.find((u) => u.email === "staff@demo.example")!.id;
    const created = await db
      .insert(rooms)
      .values([1, 2, 3, 4].map((n) => ({ name: `Booking test room ${n}`, seats: 2 })))
      .returning();
    roomIds = created.map((r) => r.id);
    day = addDays(localDate(new Date()), 3);
  });

  afterAll(async () => {
    await db.delete(bookings).where(inArray(bookings.roomId, roomIds));
    await db.delete(rooms).where(inArray(rooms.id, roomIds));
    await getPool().end();
  });

  it("gives one success and SLOT_TAKEN to the rest of parallel requests for a slot", async () => {
    const input = { roomId: roomIds[0]!, startsAt: at("10:00"), endsAt: at("11:00") };
    const results = await Promise.allSettled(
      [memberId, otherId, staffId, staffId, otherId].map((id) => createBooking({ id, role: "member" }, id, input)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(failed).toHaveLength(4);
    expect(failed.every((f) => f.reason.code === "SLOT_TAKEN")).toBe(true);
    expect(failed[0]!.reason.extra.alternatives.length).toBeGreaterThan(0);
  });

  it("never lets parallel requests exceed 120 minutes a day", async () => {
    const day2 = addDays(day, 1);
    const results = await Promise.allSettled(
      [0, 1, 2, 3].map((i) =>
        createBooking({ id: memberId, role: "member" }, memberId, {
          roomId: roomIds[i]!,
          startsAt: at("12:00", day2),
          endsAt: at("13:00", day2),
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected.every((r) => r.reason.code === "OVER_LIMIT" && r.reason.extra.minutesLeft === 0)).toBe(true);
  });

  it("counts staff-made bookings, lets members cancel their own and frees the slot at once", async () => {
    const day3 = addDays(day, 2);
    const made = await createBooking({ id: staffId, role: "staff" }, otherId, {
      roomId: roomIds[1]!,
      startsAt: at("09:00", day3),
      endsAt: at("11:00", day3),
    });
    await expect(
      createBooking({ id: otherId, role: "member" }, otherId, {
        roomId: roomIds[2]!,
        startsAt: at("14:00", day3),
        endsAt: at("14:30", day3),
      }),
    ).rejects.toMatchObject({ code: "OVER_LIMIT" });
    expect(await cancelBooking({ id: memberId, role: "member" }, made.id, undefined)).toEqual({ error: "not_found" });
    expect(await cancelBooking({ id: otherId, role: "member" }, made.id, "plans changed")).toEqual({ ok: true });
    expect(await cancelBooking({ id: otherId, role: "member" }, made.id, undefined)).toEqual({
      error: "not_cancellable",
    });
    await createBooking({ id: otherId, role: "member" }, otherId, {
      roomId: roomIds[1]!,
      startsAt: at("09:00", day3),
      endsAt: at("11:00", day3),
    });
  });

  it("completes bookings whose end time has passed", async () => {
    const [row] = await db
      .insert(bookings)
      .values({
        roomId: roomIds[3]!,
        userId: memberId,
        startsAt: new Date(Date.now() - 3 * 3600_000),
        endsAt: new Date(Date.now() - 2 * 3600_000),
      })
      .returning();
    await completeFinished();
    const [after] = await db.select().from(bookings).where(eq(bookings.id, row!.id));
    expect(after?.status).toBe("completed");
  });

  it("serves the calendar with names for staff only", async () => {
    const anonymous = await request(createApp()).get(`/api/calendar?date=${day}`);
    expect(anonymous.status).toBe(401);
    const login = async (userId: number) => {
      let cookie = "";
      const res = { cookie: (name: string, value: string) => (cookie = `${name}=${value}`) };
      await createSession(res as never, userId);
      return cookie;
    };
    const asMember = await request(createApp()).get(`/api/calendar?date=${day}`).set("Cookie", await login(memberId));
    const asStaff = await request(createApp()).get(`/api/calendar?date=${day}`).set("Cookie", await login(staffId));
    expect(asMember.status).toBe(200);
    expect(JSON.stringify(asMember.body)).not.toContain("Demo Member");
    expect(JSON.stringify(asStaff.body)).toContain("Demo Member");
  });
});
