import { auditLog, blocks, bookings, db, getPool, rooms, users } from "@scaffold/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { bootstrap } from "./bootstrap";
import { mailSince, markMail } from "./mail-test-utils";
import { renderEmail, type EmailData } from "./mail-templates";
import { seed } from "./seed";
import { createSession } from "./session";

const hasDb = Boolean(process.env.DATABASE_URL);

async function cookieFor(email: string): Promise<string> {
  const [user] = await db.select().from(users).where(eq(users.email, email));
  let cookie = "";
  const fakeRes = { cookie: (_name: string, value: string) => (cookie = `sid=${value}`) } as never;
  await createSession(fakeRes, user!.id);
  return cookie;
}

describe.skipIf(!hasDb)("staff rooms, hours and blocks", () => {
  const app = createApp();
  let staff: string;
  let member: string;
  let roomId: number;

  beforeAll(async () => {
    process.env.PASSWORD_SEED = "test-password";
    await bootstrap();
    await seed();
    staff = await cookieFor("staff@demo.example");
    member = await cookieFor("member@demo.example");
  });
  afterAll(async () => {
    await getPool().end();
  });

  it("gives members 403 and anonymous callers 401 on every staff route", async () => {
    const calls: Array<() => request.Test> = [
      () => request(app).get("/api/staff/rooms"),
      () => request(app).post("/api/staff/rooms").send({}),
      () => request(app).patch("/api/staff/rooms/1").send({}),
      () => request(app).get("/api/staff/opening-hours"),
      () => request(app).put("/api/staff/opening-hours").send({ hours: [] }),
      () => request(app).get("/api/staff/blocks"),
      () => request(app).post("/api/staff/blocks").send({}),
      () => request(app).delete("/api/staff/blocks/1"),
    ];
    for (const call of calls) expect((await call().set("Cookie", member)).status).toBe(403);
    for (const call of calls) expect((await call()).status).toBe(401);
  });

  it("creates, edits and lists rooms", async () => {
    const bad = await request(app).post("/api/staff/rooms").set("Cookie", staff).send({ name: "", seats: 2 });
    expect(bad.status).toBe(400);
    const created = await request(app)
      .post("/api/staff/rooms")
      .set("Cookie", staff)
      .send({ name: "Study X", seats: 4, description: "Quiet" });
    expect(created.status).toBe(201);
    roomId = created.body.room.id;
    const patched = await request(app)
      .patch(`/api/staff/rooms/${roomId}`)
      .set("Cookie", staff)
      .send({ seats: 6, status: "closed" });
    expect(patched.body.room).toMatchObject({ seats: 6, status: "closed", name: "Study X" });
    const missing = await request(app).patch("/api/staff/rooms/999999").set("Cookie", staff).send({ seats: 2 });
    expect(missing.status).toBe(404);
    const list = await request(app).get("/api/rooms");
    expect(list.body.rooms.find((r: { id: number }) => r.id === roomId).status).toBe("closed");
    await request(app).patch(`/api/staff/rooms/${roomId}`).set("Cookie", staff).send({ status: "open" });
  });

  it("replaces the opening hours per weekday", async () => {
    const put = await request(app)
      .put("/api/staff/opening-hours")
      .set("Cookie", staff)
      .send({ hours: [{ weekday: 2, opens: "08:00", closes: "20:00" }] });
    expect(put.status).toBe(200);
    const got = await request(app).get("/api/staff/opening-hours").set("Cookie", staff);
    expect(got.body.hours).toEqual([{ weekday: 2, opens: "08:00", closes: "20:00" }]);
    const bad = await request(app).put("/api/staff/opening-hours").set("Cookie", staff).send({ hours: 3 });
    expect(bad.status).toBe(400);
  });

  it("asks for confirmation before cancelling clashing bookings, then emails members", async () => {
    const [m] = await db.select().from(users).where(eq(users.email, "member@demo.example"));
    const start = new Date(Date.UTC(2032, 0, 6, 10));
    const end = new Date(Date.UTC(2032, 0, 6, 11));
    const [booking] = await db.insert(bookings).values({ roomId, userId: m!.id, startsAt: start, endsAt: end }).returning();
    await markMail();
    const payload = { roomId, startsAt: "2032-01-06T09:00:00Z", endsAt: "2032-01-06T12:00:00Z", reason: "Cleaning" };

    const badReason = await request(app)
      .post("/api/staff/blocks")
      .set("Cookie", staff)
      .send({ ...payload, reason: "Party" });
    expect(badReason.status).toBe(400);

    const first = await request(app).post("/api/staff/blocks").set("Cookie", staff).send(payload);
    expect(first.status).toBe(409);
    expect(first.body.error.code).toBe("BLOCK_CONFLICTS");
    expect(first.body.error.bookings.map((b: { id: number }) => b.id)).toEqual([booking!.id]);
    expect(await mailSince()).toHaveLength(0);

    const second = await request(app)
      .post("/api/staff/blocks")
      .set("Cookie", staff)
      .send({ ...payload, confirm: true });
    expect(second.status).toBe(201);
    const [after] = await db.select().from(bookings).where(eq(bookings.id, booking!.id));
    expect(after!.status).toBe("cancelled_staff");
    const sent = await mailSince();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "booking_cancelled_staff", userId: m!.id });
    expect(renderEmail("booking_cancelled_staff", sent[0]!.data as EmailData).text).not.toMatch(/Room: \n/);

    const blockId = second.body.block.id as number;
    const listed = await request(app).get("/api/staff/blocks").set("Cookie", staff);
    expect(listed.body.blocks.map((b: { id: number }) => b.id)).toContain(blockId);

    const removed = await request(app).delete(`/api/staff/blocks/${blockId}`).set("Cookie", staff);
    expect(removed.status).toBe(200);
    const again = await request(app).delete(`/api/staff/blocks/${blockId}`).set("Cookie", staff);
    expect(again.status).toBe(404);
    const [row] = await db.select().from(blocks).where(eq(blocks.id, blockId));
    expect(row!.status).toBe("removed");
    const relisted = await request(app).get("/api/staff/blocks").set("Cookie", staff);
    expect(relisted.body.blocks.map((b: { id: number }) => b.id)).not.toContain(blockId);

    const actions = (await db.select().from(auditLog)).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(["room.create", "block.create", "block.remove", "booking.cancel_staff"]),
    );
    await db.delete(bookings).where(eq(bookings.roomId, roomId));
    await db.delete(blocks).where(eq(blocks.roomId, roomId));
    await db.delete(rooms).where(eq(rooms.id, roomId));
  });
});
