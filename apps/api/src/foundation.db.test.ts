import { auditLog, bookings, db, getPool, openingHours, rooms, sessions, settings, users } from "@scaffold/db";
import cookieParser from "cookie-parser";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "./audit";
import { bootstrap } from "./bootstrap";
import { verifyPassword } from "./password";
import { seed } from "./seed";
import { createSession, destroySession, loadSession, requireMember, requireStaff } from "./session";

// These need a real Postgres (DATABASE_URL); CI provides one through the workflow's services block.
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("foundation against Postgres", () => {
  beforeAll(async () => {
    process.env.PASSWORD_SEED = "test-password";
    await bootstrap();
    await bootstrap();
    await seed();
    await seed();
  });
  afterAll(async () => {
    await getPool().end();
  });

  it("seeds three active accounts that verify against PASSWORD_SEED", async () => {
    const rows = await db.select().from(users);
    const emails = ["member@demo.example", "member-2@demo.example", "staff@demo.example"];
    for (const email of emails) {
      const row = rows.find((r) => r.email === email);
      expect(row?.status).toBe("active");
      expect(await verifyPassword("test-password", row?.passwordHash ?? "")).toBe(true);
    }
    expect(rows.find((r) => r.email === "staff@demo.example")?.role).toBe("staff");
  });

  it("seeds rooms, hours and settings once", async () => {
    const seeded = await db.select().from(rooms);
    // Other db specs share this database and add their own rooms, so look at the seeded names only.
    const seedNames = ["Quiet Study 1", "Quiet Study 2", "Group Room A", "Group Room B", "Workshop Room", "Meeting Room"];
    const names = seeded.map((r) => r.name).filter((n) => seedNames.includes(n));
    expect(names.sort()).toEqual([...seedNames].sort());
    const hours = await db.select().from(openingHours);
    expect(hours.map((h) => h.weekday).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    const map = Object.fromEntries((await db.select().from(settings)).map((s) => [s.key, s.value]));
    expect(map).toMatchObject({ booking_horizon_days: "14", max_minutes_per_day: "120", booking_step_minutes: "30" });
  });

  it("rejects an overlapping confirmed booking but allows a touching one", async () => {
    const [room] = await db.insert(rooms).values({ name: "Constraint room", seats: 2 }).returning();
    const roomId = room!.id;
    const at = (hour: number, minute = 0) => new Date(Date.UTC(2031, 0, 6, hour, minute));
    await db.insert(bookings).values({ roomId, startsAt: at(10), endsAt: at(11), status: "confirmed" });
    await expect(
      db.insert(bookings).values({ roomId, startsAt: at(10, 30), endsAt: at(11, 30), status: "confirmed" }),
    ).rejects.toThrow();
    await expect(
      db.insert(bookings).values({ roomId, startsAt: at(11), endsAt: at(12), status: "confirmed" }),
    ).resolves.toBeDefined();
    // A cancelled row in the same slot does not count.
    await expect(
      db.insert(bookings).values({ roomId, startsAt: at(10), endsAt: at(11), status: "cancelled_member" }),
    ).resolves.toBeDefined();
  });

  it("writes ids-only audit rows", async () => {
    await audit(null, "foundation.check", "room", 42);
    const rows = await db.select().from(auditLog).where(eq(auditLog.action, "foundation.check"));
    expect(rows[0]).toMatchObject({ actorUserId: null, targetType: "room", targetId: 42 });
  });

  it("issues cookie sessions and enforces roles and idle timeout", async () => {
    const [member] = await db.select().from(users).where(eq(users.email, "member@demo.example"));
    const app = express();
    app.use(cookieParser(), loadSession);
    app.post("/login", async (_req, res) => {
      await createSession(res, member!.id);
      res.json({ ok: true });
    });
    app.post("/logout", async (req, res) => {
      await destroySession(res, req.sessionId);
      res.json({ ok: true });
    });
    app.get("/member", requireMember, (req, res) => void res.json({ email: req.user?.email }));
    app.get("/staff", requireStaff, (_req, res) => void res.json({ ok: true }));

    const login = await request(app).post("/login");
    const cookie = (login.headers["set-cookie"] as unknown as string[])[0]!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);

    expect((await request(app).get("/member")).status).toBe(401);
    expect((await request(app).get("/member").set("Cookie", cookie)).body.email).toBe("member@demo.example");
    expect((await request(app).get("/staff").set("Cookie", cookie)).status).toBe(403);

    const sid = cookie.split(";")[0]!.split("=")[1]!;
    await db
      .update(sessions)
      .set({ lastSeenAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(sessions.id, sid));
    expect((await request(app).get("/member").set("Cookie", cookie)).status).toBe(401);
    expect(await db.select().from(sessions).where(eq(sessions.id, sid))).toHaveLength(0);

    const again = await request(app).post("/login");
    const cookie2 = (again.headers["set-cookie"] as unknown as string[])[0]!;
    await request(app).post("/logout").set("Cookie", cookie2);
    expect((await request(app).get("/member").set("Cookie", cookie2)).status).toBe(401);
  });

  it("marks the cookie Secure in production", async () => {
    const [member] = await db.select().from(users).where(eq(users.email, "member@demo.example"));
    process.env.NODE_ENV = "production";
    const app = express();
    app.post("/login", async (_req, res) => {
      await createSession(res, member!.id);
      res.end();
    });
    const res = await request(app).post("/login");
    process.env.NODE_ENV = "test";
    expect((res.headers["set-cookie"] as unknown as string[])[0]).toMatch(/Secure/i);
  });
});
