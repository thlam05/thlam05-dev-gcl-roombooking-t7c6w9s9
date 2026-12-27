import { auditLog, bookings, db, getPool, rooms, users } from "@scaffold/db";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { consumeToken, issueToken } from "./accounts";
import { createApp } from "./app";
import { bootstrap } from "./bootstrap";
import { mailSince, markMail } from "./mail-test-utils";
import { resetLockouts } from "./lockout";
import { hashPassword } from "./password";

const fakePassword = () => randomBytes(12).toString("hex");
const PASSWORD = fakePassword();
const app = createApp();

// Validation and gating happen before any query, so these run without a database.
describe("auth API without a database", () => {
  it("rejects malformed sign-ups with the error envelope", async () => {
    const res = await request(app).post("/api/auth/signup").send({ name: "", email: "x", password: "1" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION");
  });

  it("answers anonymous /me and staff routes with 401 in the envelope", async () => {
    const me = await request(app).get("/api/auth/me");
    expect(me.status).toBe(401);
    expect(me.body.error).toMatchObject({ code: "UNAUTHENTICATED" });
    expect((await request(app).get("/api/staff/members")).status).toBe(401);
    expect((await request(app).delete("/api/me")).status).toBe(401);
  });

  it("answers malformed JSON with a 400 envelope", async () => {
    const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("BAD_REQUEST");
  });
});

const hasDb = Boolean(process.env.DATABASE_URL);

async function makeUser(email: string, over: Partial<typeof users.$inferInsert> = {}) {
  const [row] = await db
    .insert(users)
    .values({ name: "Test User", email, passwordHash: await hashPassword(PASSWORD), status: "active", ...over })
    .returning();
  return row!;
}

async function signIn(email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return agent;
}

async function lastToken(kind: string): Promise<string> {
  const mail = [...(await mailSince())].reverse().find((m) => m.kind === kind);
  return String(mail?.data.token);
}

describe.skipIf(!hasDb)("auth API against Postgres", () => {
  const run = Date.now();
  const email = (n: string) => `${n}-${run}@auth.example`;

  beforeAll(async () => {
    await bootstrap();
  });
  afterAll(async () => {
    await getPool().end();
  });
  beforeEach(async () => {
    await markMail();
    resetLockouts();
  });

  it("sign-up creates an unconfirmed user, blocks login, and the link activates it once", async () => {
    const addr = email("signup");
    const res = await request(app).post("/api/auth/signup").send({ name: "Sam", email: addr, password: PASSWORD });
    expect(res.status).toBe(201);
    const [row] = await db.select().from(users).where(eq(users.email, addr));
    expect(row?.status).toBe("unconfirmed");
    expect(row?.passwordHash).not.toContain(PASSWORD);
    expect((await mailSince()).map((m) => m.kind)).toEqual(["confirm_email"]);

    const early = await request(app).post("/api/auth/login").send({ email: addr, password: PASSWORD });
    expect(early.status).toBe(403);
    expect(early.body.error.code).toBe("NOT_CONFIRMED");

    const token = await lastToken("confirm_email");
    expect((await request(app).post("/api/auth/confirm").send({ token })).status).toBe(200);
    expect((await request(app).post("/api/auth/confirm").send({ token })).status).toBe(400);
    expect((await request(app).post("/api/auth/login").send({ email: addr, password: PASSWORD })).status).toBe(200);

    const dup = await request(app).post("/api/auth/signup").send({ name: "Sam", email: addr, password: PASSWORD });
    expect(dup.status).toBe(409);
  });

  it("logs in, reports /me and logs out", async () => {
    const addr = email("me");
    await makeUser(addr);
    const agent = await signIn(addr);
    const me = await agent.get("/api/auth/me");
    expect(me.body.user).toMatchObject({ email: addr, role: "member" });
    await agent.post("/api/auth/logout").expect(200);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("locks out after five failures even with the right password", async () => {
    const addr = email("lock");
    await makeUser(addr);
    for (let i = 0; i < 5; i++) {
      const bad = await request(app).post("/api/auth/login").send({ email: addr, password: fakePassword() });
      expect(bad.status).toBe(401);
    }
    const locked = await request(app).post("/api/auth/login").send({ email: addr, password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("refuses closed accounts", async () => {
    const addr = email("closed");
    await makeUser(addr, { status: "closed" });
    const res = await request(app).post("/api/auth/login").send({ email: addr, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_CLOSED");
  });

  it("resets a password with a single-use token and ends old sessions", async () => {
    const addr = email("reset");
    await makeUser(addr);
    const agent = await signIn(addr);
    await request(app).post("/api/auth/reset-request").send({ email: email("nobody") }).expect(200);
    expect(await mailSince()).toHaveLength(0);

    await request(app).post("/api/auth/reset-request").send({ email: addr }).expect(200);
    const token = await lastToken("password_reset");
    const next = fakePassword();
    await request(app).post("/api/auth/reset").send({ token, password: next }).expect(200);
    await request(app).post("/api/auth/reset").send({ token, password: next }).expect(400);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    await request(app).post("/api/auth/login").send({ email: addr, password: next }).expect(200);
  });

  it("rejects an expired reset token", async () => {
    const user = await makeUser(email("expired"));
    const raw = await issueToken(user.id, "reset", -1000);
    await expect(consumeToken(raw, "reset")).rejects.toMatchObject({ status: 400 });
  });

  it("lets a member delete their account: email first, personal data nulled, bookings kept", async () => {
    const addr = email("gone");
    const user = await makeUser(addr);
    const [room] = await db.insert(rooms).values({ name: `Room ${run}`, seats: 4 }).returning();
    const start = new Date(Date.now() + 86_400_000);
    const [booking] = await db
      .insert(bookings)
      .values({ roomId: room!.id, userId: user.id, startsAt: start, endsAt: new Date(start.getTime() + 3600_000) })
      .returning();
    const agent = await signIn(addr);
    await agent.delete("/api/me").expect(200);

    expect((await mailSince())[0]).toMatchObject({ kind: "account_deleted", address: addr });
    const [after] = await db.select().from(users).where(eq(users.id, user.id));
    expect(after).toMatchObject({ name: null, email: null, passwordHash: null, status: "deleted" });
    const [kept] = await db.select().from(bookings).where(eq(bookings.id, booking!.id));
    expect(kept).toMatchObject({ userId: null, roomId: room!.id });
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    await db.delete(bookings).where(eq(bookings.id, booking!.id));
    await db.delete(rooms).where(eq(rooms.id, room!.id));
  });

  it("gives staff member management, staff accounts and an audit trail", async () => {
    const staff = await makeUser(email("staff"), { role: "staff" });
    const member = await makeUser(email("target"));
    const memberAgent = await signIn(member.email!);
    expect((await memberAgent.get("/api/staff/members")).status).toBe(403);

    const agent = await signIn(staff.email!);
    const list = await agent.get("/api/staff/members").expect(200);
    expect(list.body.members.some((m: { id: number }) => m.id === member.id)).toBe(true);

    await agent.patch(`/api/staff/members/${member.id}`).send({ status: "closed" }).expect(200);
    expect((await memberAgent.get("/api/auth/me")).status).toBe(401);
    const blocked = await request(app).post("/api/auth/login").send({ email: member.email, password: PASSWORD });
    expect(blocked.status).toBe(403);
    await agent.patch(`/api/staff/members/${member.id}`).send({ status: "active" }).expect(200);
    await agent.patch(`/api/staff/members/${member.id}`).send({ status: "bogus" }).expect(400);

    const created = await agent
      .post("/api/staff/staff-accounts")
      .send({ name: "New Staff", email: email("newstaff"), password: PASSWORD })
      .expect(201);
    await agent.delete(`/api/staff/staff-accounts/${created.body.id}`).expect(200);
    await agent.delete(`/api/staff/staff-accounts/${staff.id}`).expect(409);

    await markMail();
    await agent.delete(`/api/staff/members/${member.id}`).expect(200);
    expect((await mailSince())[0]?.kind).toBe("account_deleted");
    await agent.delete(`/api/staff/members/${member.id}`).expect(404);

    const rows = await db.select({ action: auditLog.action, actor: auditLog.actorUserId }).from(auditLog);
    const mine = rows.filter((r) => r.actor === staff.id).map((r) => r.action);
    expect(mine.sort()).toEqual(["member.close", "member.delete", "member.reopen", "staff.create", "staff.remove"]);
  });
});
