import { db, sessions, users } from "@scaffold/db";
import {
  ConfirmSchema,
  LoginSchema,
  ResetRequestSchema,
  ResetSchema,
  SignupSchema,
} from "@scaffold/shared";
import { eq } from "drizzle-orm";
import { Router } from "express";
import { consumeToken, sendConfirmEmail, sendResetEmail } from "../accounts";
import { HttpError, parseBody } from "../errors";
import { clearFailures, isLockedOut, recordFailure } from "../lockout";
import { hashPassword, verifyPassword } from "../password";
import { createSession, destroySession, requireMember } from "../session";

export const authRouter = Router();

// Hashed against when the email is unknown, so a miss costs the same as a wrong password.
const DECOY_HASH = hashPassword("decoy-password");

authRouter.post("/signup", async (req, res) => {
  const { name, email, password } = parseBody(SignupSchema, req.body);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists.");
  const [created] = await db
    .insert(users)
    .values({ name, email, passwordHash: await hashPassword(password), role: "member", status: "unconfirmed" })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (!created) throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists.");
  await sendConfirmEmail(created.id, email);
  res.status(201).json({ ok: true });
});

authRouter.post("/confirm", async (req, res) => {
  const { token } = parseBody(ConfirmSchema, req.body);
  const userId = await consumeToken(token, "confirm");
  await db.update(users).set({ status: "active" }).where(eq(users.id, userId));
  res.json({ ok: true });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = parseBody(LoginSchema, req.body);
  const ip = req.ip ?? "unknown";
  if (isLockedOut(email, ip)) {
    throw new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many failed sign-in attempts. Try again in 15 minutes.");
  }
  const [user] = await db.select().from(users).where(eq(users.email, email));
  const ok = await verifyPassword(password, user?.passwordHash ?? (await DECOY_HASH));
  if (!user || !ok) {
    recordFailure(email, ip);
    throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is not correct.");
  }
  if (user.status === "unconfirmed") {
    throw new HttpError(403, "NOT_CONFIRMED", "Confirm your email address first. Check your inbox for the link.");
  }
  if (user.status !== "active") {
    throw new HttpError(403, "ACCOUNT_CLOSED", "This account is closed. Please contact the library.");
  }
  clearFailures(email, ip);
  await createSession(res, user.id);
  res.json({ user: { id: user.id, name: user.name ?? "", email: user.email ?? "", role: user.role } });
});

authRouter.post("/logout", async (req, res) => {
  await destroySession(res, req.sessionId);
  res.json({ ok: true });
});

authRouter.get("/me", requireMember, (req, res) => {
  res.json({ user: req.user });
});

// Always the same answer, so the form cannot be used to find out who has an account.
authRouter.post("/reset-request", async (req, res) => {
  const { email } = parseBody(ResetRequestSchema, req.body);
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (user?.status === "active" && user.email) await sendResetEmail(user.id, user.email);
  res.json({ ok: true });
});

authRouter.post("/reset", async (req, res) => {
  const { token, password } = parseBody(ResetSchema, req.body);
  const userId = await consumeToken(token, "reset");
  await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  res.json({ ok: true });
});
