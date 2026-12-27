import { createHash, randomBytes } from "node:crypto";
import { bookings, db, sessions, tokens, users } from "@scaffold/db";
import { and, eq, gt, isNull } from "drizzle-orm";
import { audit } from "./audit";
import { enqueueEmail } from "./outbox";
import { HttpError } from "./errors";

export const CONFIRM_TTL_MS = 24 * 3600_000;
export const RESET_TTL_MS = 3600_000;

type TokenKind = "confirm" | "reset";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Store a single-use token (only its hash) and return the raw value for the email link. */
export async function issueToken(userId: number, kind: TokenKind, ttlMs: number): Promise<string> {
  const raw = randomBytes(32).toString("hex");
  await db.delete(tokens).where(and(eq(tokens.userId, userId), eq(tokens.kind, kind), isNull(tokens.usedAt)));
  await db.insert(tokens).values({
    userId,
    kind,
    hash: hashToken(raw),
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return raw;
}

/** Mark a token used and return its user id; fails when unknown, expired or already used. */
export async function consumeToken(raw: string, kind: TokenKind, now = new Date()): Promise<number> {
  const [row] = await db
    .update(tokens)
    .set({ usedAt: now })
    .where(
      and(eq(tokens.hash, hashToken(raw)), eq(tokens.kind, kind), isNull(tokens.usedAt), gt(tokens.expiresAt, now)),
    )
    .returning({ userId: tokens.userId });
  if (!row) throw new HttpError(400, "INVALID_TOKEN", "This link is invalid or has expired.");
  return row.userId;
}

export async function sendConfirmEmail(userId: number, address: string): Promise<void> {
  const token = await issueToken(userId, "confirm", CONFIRM_TTL_MS);
  await enqueueEmail("confirm_email", { userId, address, data: { token } });
}

export async function sendResetEmail(userId: number, address: string): Promise<void> {
  const token = await issueToken(userId, "reset", RESET_TTL_MS);
  await enqueueEmail("password_reset", { userId, address, data: { token } });
}

/**
 * Delete an account: send the notice first (when asked to), then null the personal fields.
 * Bookings keep their room and time with user_id null.
 */
export async function deleteAccount(userId: number, opts: { notify: boolean }): Promise<void> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || user.status === "deleted") throw new HttpError(404, "NOT_FOUND", "Account not found.");
  if (opts.notify && user.email) {
    await enqueueEmail("account_deleted", { userId, address: user.email, data: { name: user.name } });
  }
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ name: null, email: null, passwordHash: null, status: "deleted" })
      .where(eq(users.id, userId));
    await tx.update(bookings).set({ userId: null }).where(eq(bookings.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(tokens).where(eq(tokens.userId, userId));
  });
}

export async function auditAction(actorId: number, action: string, targetId: number): Promise<void> {
  await audit(actorId, action, "user", targetId);
}
