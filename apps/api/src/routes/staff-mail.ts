import { db, emails } from "@scaffold/db";
import { desc } from "drizzle-orm";
import { Router } from "express";
import { renderEmail, type EmailData, type EmailKind } from "../mail-templates";
import { MAX_ATTEMPTS } from "../outbox";
import { requireStaff } from "../session";

// Mounted at /api/staff/emails. Staff only: stored messages contain token links.
export const staffMailRouter = Router();
staffMailRouter.use(requireStaff);

staffMailRouter.get("/", async (_req, res, next) => {
  try {
    const rows = await db.select().from(emails).orderBy(desc(emails.id)).limit(200);
    const items = rows.map((row) => {
      const data = ((row.payload as { data?: EmailData }).data ?? {}) as EmailData;
      const { subject, text } = renderEmail(row.kind as EmailKind, data);
      return {
        id: row.id,
        kind: row.kind,
        to: row.toAddress,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        subject,
        text,
      };
    });
    res.json({ emails: items, failedCount: items.filter((i) => i.status === "failed").length, maxAttempts: MAX_ATTEMPTS });
  } catch (err) {
    next(err);
  }
});
