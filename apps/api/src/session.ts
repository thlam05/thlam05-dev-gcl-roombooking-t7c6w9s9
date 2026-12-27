import { randomBytes } from "node:crypto";
import { db, sessions, users, type UserRole } from "@scaffold/db";
import { eq } from "drizzle-orm";
import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from "express";
import { config } from "./config";

export const SESSION_COOKIE = "sid";

export type SessionUser = { id: number; name: string; email: string; role: UserRole };

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: string;
    }
  }
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProduction(),
    path: "/",
  };
}

/** Create a server-side session row and set its cookie. */
export async function createSession(res: Response, userId: number): Promise<string> {
  const id = randomBytes(32).toString("hex");
  const now = new Date();
  await db.insert(sessions).values({
    id,
    userId,
    expiresAt: new Date(now.getTime() + config.sessionMaxHours * 3600_000),
    lastSeenAt: now,
  });
  res.cookie(SESSION_COOKIE, id, cookieOptions());
  return id;
}

export async function destroySession(res: Response, sessionId: string | undefined): Promise<void> {
  if (sessionId) await db.delete(sessions).where(eq(sessions.id, sessionId));
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

/** Resolve the cookie to an active user, enforcing idle and absolute expiry. */
export async function resolveSession(
  sessionId: string,
  now = new Date(),
): Promise<SessionUser | null> {
  const [row] = await db
    .select({
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      status: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, sessionId));
  if (!row) return null;
  const idleMs = config.sessionIdleMinutes() * 60_000;
  const stale = now.getTime() - row.lastSeenAt.getTime() > idleMs || row.expiresAt <= now;
  if (stale || row.status !== "active") {
    await db.delete(sessions).where(eq(sessions.id, sessionId));
    return null;
  }
  await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, sessionId));
  return { id: row.id, name: row.name ?? "", email: row.email ?? "", role: row.role };
}

/** Attaches req.user when the request carries a live session; never rejects. */
export const loadSession: RequestHandler = async (req, res, next) => {
  const sid = req.cookies?.[SESSION_COOKIE];
  if (typeof sid !== "string" || !sid) return next();
  try {
    const user = await resolveSession(sid);
    if (user) {
      req.user = user;
      req.sessionId = sid;
    } else {
      res.clearCookie(SESSION_COOKIE, cookieOptions());
    }
    next();
  } catch (err) {
    next(err);
  }
};

function deny(res: Response, status: 401 | 403, message: string) {
  res.status(status).json({ error: { code: status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN", message } });
}

/** Any signed-in, active account (members and staff). */
export const requireMember = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user) return deny(res, 401, "Sign in required");
  next();
};

export const requireStaff = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user) return deny(res, 401, "Sign in required");
  if (req.user.role !== "staff") return deny(res, 403, "Staff only");
  next();
};
