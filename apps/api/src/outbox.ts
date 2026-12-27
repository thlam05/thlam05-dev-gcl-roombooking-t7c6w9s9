import { db, emails, users } from "@scaffold/db";
import { asc, eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { config } from "./config";
import { logger } from "./logger";
import { renderEmail, type EmailData, type EmailKind } from "./mail-templates";

export const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 30_000;

export type Transport = {
  sendMail(message: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
};

/** Either field is enough; an explicit address wins (the user row may already be anonymised). */
export type Recipient = { userId?: number; address?: string };

/** Delay before the next try once `attempts` tries have failed: 30s, 1m, 2m, 4m. */
export function backoffMs(attempts: number): number {
  return BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1);
}

/** Store an email for sending. Returns the row id. Never throws on a missing SMTP config. */
export async function enqueueEmail(
  kind: EmailKind,
  opts: Recipient & { data?: EmailData },
): Promise<number> {
  let address = opts.address;
  if (!address && opts.userId !== undefined) {
    const [user] = await db.select({ email: users.email }).from(users).where(eq(users.id, opts.userId));
    address = user?.email ?? undefined;
  }
  if (!address) throw new Error("enqueueEmail: no address for recipient");
  const [row] = await db
    .insert(emails)
    .values({ kind, toUserId: opts.userId ?? null, toAddress: address, payload: { data: opts.data ?? {} } })
    .returning({ id: emails.id });
  return row!.id;
}

let smtpTransport: Transport | null | undefined;
let smtpUrlUsed: string | undefined;

/** The SMTP transport from SMTP_URL, or null when unset (messages are then stored only). */
export function smtpFromEnv(): Transport | null {
  const url = config.smtpUrl();
  if (url !== smtpUrlUsed || smtpTransport === undefined) {
    smtpUrlUsed = url;
    smtpTransport = url ? nodemailer.createTransport(url) : null;
  }
  return smtpTransport;
}

type StoredPayload = { data?: EmailData; nextAttemptAt?: number };

/**
 * One pass over the queue: send every due message, retry failures with backoff, and mark a
 * message failed after MAX_ATTEMPTS. Logs ids only, never addresses or bodies. `onlyIds` limits
 * the pass to those rows (tests sharing a database with other specs).
 */
export async function processOutbox(
  transport: Transport | null = smtpFromEnv(),
  now: Date = new Date(),
  onlyIds?: number[],
): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  if (!transport) return result;
  const queued = await db.select().from(emails).where(eq(emails.status, "queued")).orderBy(asc(emails.id));
  for (const row of queued) {
    if (onlyIds && !onlyIds.includes(row.id)) continue;
    const payload = row.payload as StoredPayload;
    if ((payload.nextAttemptAt ?? 0) > now.getTime()) continue;
    try {
      const { subject, text } = renderEmail(row.kind as EmailKind, payload.data ?? {});
      await transport.sendMail({ from: config.mailFrom() ?? "no-reply@localhost", to: row.toAddress, subject, text });
      await db.update(emails).set({ status: "sent", attempts: row.attempts + 1, lastError: null }).where(eq(emails.id, row.id));
      result.sent++;
    } catch (err) {
      const attempts = row.attempts + 1;
      const code = (err as { code?: unknown })?.code;
      const lastError = typeof code === "string" ? code : "send_failed";
      const exhausted = attempts >= MAX_ATTEMPTS;
      await db
        .update(emails)
        .set({
          status: exhausted ? "failed" : "queued",
          attempts,
          lastError,
          payload: exhausted ? payload : { ...payload, nextAttemptAt: now.getTime() + backoffMs(attempts) },
        })
        .where(eq(emails.id, row.id));
      result.failed++;
      logger.warn({ emailId: row.id, attempts, lastError }, "email send failed");
    }
  }
  return result;
}

/** Starts the retry worker; returns a stop function. */
export function startOutboxWorker(intervalMs = 15_000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    processOutbox()
      .catch((err) => logger.error({ err }, "outbox pass failed"))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
