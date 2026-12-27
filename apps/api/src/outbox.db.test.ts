import { db, emails, getPool, sessions, users } from "@scaffold/db";
import cookieParser from "cookie-parser";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap } from "./bootstrap";
import { renderEmail, type EmailData } from "./mail-templates";
import { enqueueEmail, MAX_ATTEMPTS, processOutbox, smtpFromEnv } from "./outbox";
import { staffMailRouter } from "./routes/staff-mail";
import { createSession, loadSession } from "./session";

// Needs a real Postgres (DATABASE_URL); CI provides one.
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("email outbox against Postgres", () => {
  let memberId = 0;
  let staffId = 0;
  const addr = `qa+outbox-${Date.now()}@example.test`;

  beforeAll(async () => {
    await bootstrap();
    const mk = async (email: string, role: "member" | "staff") =>
      (await db.insert(users).values({ name: "T", email, passwordHash: "x", role, status: "active" }).returning())[0]!.id;
    memberId = await mk(`qa+m-${Date.now()}@example.test`, "member");
    staffId = await mk(`qa+s-${Date.now()}@example.test`, "staff");
  });
  afterAll(async () => {
    await db.delete(emails).where(eq(emails.toAddress, addr));
    await db.delete(sessions).where(eq(sessions.userId, memberId));
    await db.delete(sessions).where(eq(sessions.userId, staffId));
    await getPool().end();
  });

  it("stores mail and sends it through a transport", async () => {
    delete process.env.SMTP_URL;
    expect(smtpFromEnv()).toBeNull();
    const id = await enqueueEmail("confirm_email", { address: addr, data: { token: "abc" } });
    expect((await processOutbox(null, new Date(), [id])).sent).toBe(0);
    const sent: string[] = [];
    await processOutbox({ sendMail: async (m) => void sent.push(m.to) }, new Date(), [id]);
    expect(sent).toEqual([addr]);
    const [row] = await db.select().from(emails).where(eq(emails.id, id));
    expect(row?.status).toBe("sent");
  });

  it("accepts the shape the account and booking callers pass", async () => {
    const [user] = await db.select({ id: users.id }).from(users).limit(1);
    const id = await enqueueEmail("booking_cancelled_staff", {
      userId: user!.id,
      address: addr,
      data: { bookingId: 3, roomName: "Quiet Room", startsAt: "2032-01-06T10:00:00.000Z", endsAt: "2032-01-06T11:00:00.000Z", reason: "Cleaning" },
    });
    const [row] = await db.select().from(emails).where(eq(emails.id, id));
    expect(row).toMatchObject({ toAddress: addr, toUserId: user!.id });
    const { text } = renderEmail("booking_cancelled_staff", (row!.payload as { data: EmailData }).data);
    expect(text).toContain("Room: Quiet Room");
    expect(text).toContain("Reason: Cleaning");
  });

  it("retries a failing send with backoff and flags it failed after 5 attempts", async () => {
    const id = await enqueueEmail("account_deleted", { address: addr, data: {} });
    let calls = 0;
    const failing = {
      sendMail: async () => {
        calls++;
        throw Object.assign(new Error("connection refused"), { code: "ECONNECTION" });
      },
    };
    let now = new Date();
    await processOutbox(failing, now, [id]);
    await processOutbox(failing, now, [id]);
    expect(calls).toBe(1);
    for (let i = 1; i < MAX_ATTEMPTS + 2; i++) {
      now = new Date(now.getTime() + 3_600_000);
      await processOutbox(failing, now, [id]);
    }
    const [row] = await db.select().from(emails).where(eq(emails.id, id));
    expect(row).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, lastError: "ECONNECTION" });
    expect(calls).toBe(MAX_ATTEMPTS);
  });

  it("shows stored mail to staff, flags failures and refuses members", async () => {
    const failedId = (
      await db
        .insert(emails)
        .values({ kind: "account_deleted", toAddress: addr, payload: { data: {} }, status: "failed", attempts: MAX_ATTEMPTS, lastError: "ECONNECTION" })
        .returning({ id: emails.id })
    )[0]!.id;
    const app = express();
    app.use(cookieParser(), loadSession);
    app.get("/login/:id", async (req, res) => {
      await createSession(res, Number(req.params.id));
      res.json({ ok: true });
    });
    app.use("/api/staff/emails", staffMailRouter);

    const asMember = request.agent(app);
    await asMember.get(`/login/${memberId}`);
    expect((await asMember.get("/api/staff/emails")).status).toBe(403);

    const asStaff = request.agent(app);
    await asStaff.get(`/login/${staffId}`);
    const res = await asStaff.get("/api/staff/emails");
    expect(res.status).toBe(200);
    expect(res.body.failedCount).toBeGreaterThan(0);
    const own = res.body.emails.find((e: { id: number }) => e.id === failedId);
    expect(own).toMatchObject({ to: addr, status: "failed", attempts: MAX_ATTEMPTS });
    expect(own).toHaveProperty("subject");
  });
});
