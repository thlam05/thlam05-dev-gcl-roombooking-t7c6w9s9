import { db, getPool, users } from "@scaffold/db";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { bootstrap } from "./bootstrap";
import { currentMonth } from "./report";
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

describe.skipIf(!hasDb)("monthly report and audit endpoints", () => {
  const app = createApp();
  let staff: string;
  let member: string;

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

  const paths = ["/api/staff/reports/monthly", "/api/staff/reports/monthly.csv", "/api/staff/audit"];

  it("gives members 403 and anonymous callers 401", async () => {
    for (const path of paths) {
      expect((await request(app).get(path).set("Cookie", member)).status).toBe(403);
      expect((await request(app).get(path)).status).toBe(401);
    }
  });

  it("returns the report for the current month with a month list", async () => {
    const res = await request(app).get("/api/staff/reports/monthly").set("Cookie", staff);
    expect(res.status).toBe(200);
    expect(res.body.month).toBe(currentMonth());
    expect(res.body.all.roomId).toBeNull();
    expect(res.body.months).toContain(currentMonth());
  });

  it("rejects malformed, future and pre-launch months", async () => {
    for (const month of ["2026-13", "abc", "2999-01", "1999-01"]) {
      const res = await request(app).get("/api/staff/reports/monthly").query({ month }).set("Cookie", staff);
      expect(res.status).toBe(400);
    }
  });

  it("serves a CSV with no names", async () => {
    const res = await request(app).get("/api/staff/reports/monthly.csv").set("Cookie", staff);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.text.split("\n")[0]).toMatch(/^room_id,/);
    const people = await db.select({ name: users.name, email: users.email }).from(users);
    for (const p of people) {
      expect(res.text).not.toContain(p.name);
      expect(res.text).not.toContain(p.email);
    }
  });

  it("lists audit entries as ids only", async () => {
    const res = await request(app).get("/api/staff/audit").query({ limit: 5 }).set("Cookie", staff);
    expect(res.status).toBe(200);
    for (const entry of res.body.entries) {
      expect(Object.keys(entry).sort()).toEqual(["action", "actorUserId", "at", "id", "targetId", "targetType"]);
    }
  });
});
