import { db, sessions, users } from "@scaffold/db";
import { MemberStatusSchema, StaffAccountSchema, type MemberSummary } from "@scaffold/shared";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { Router } from "express";
import { auditAction, deleteAccount } from "../accounts";
import { HttpError, parseBody, parseId } from "../errors";
import { hashPassword } from "../password";
import { destroySession, requireMember, requireStaff } from "../session";

/** DELETE /api/me: a member removes their own account. */
export const meRouter = Router();

meRouter.delete("/", requireMember, async (req, res) => {
  const user = req.user!;
  if (user.role === "staff") {
    throw new HttpError(403, "FORBIDDEN", "Staff accounts are removed by another staff member.");
  }
  await deleteAccount(user.id, { notify: true });
  await destroySession(res, req.sessionId);
  await auditAction(user.id, "member.delete_self", user.id);
  res.json({ ok: true });
});

/** /api/staff: member management and staff accounts. */
export const memberAdminRouter = Router();
memberAdminRouter.use(requireStaff);

async function findTarget(idParam: unknown, role: "member" | "staff") {
  const id = parseId(idParam);
  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, id), eq(users.role, role), ne(users.status, "deleted")));
  if (!target) throw new HttpError(404, "NOT_FOUND", "Account not found.");
  return target;
}

memberAdminRouter.get("/members", async (_req, res) => {
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.role, "member"), inArray(users.status, ["unconfirmed", "active", "closed"])))
    .orderBy(asc(users.id));
  const members: MemberSummary[] = rows.map((r) => ({
    id: r.id,
    name: r.name ?? "",
    email: r.email ?? "",
    status: r.status as MemberSummary["status"],
    createdAt: r.createdAt.toISOString(),
  }));
  res.json({ members });
});

memberAdminRouter.patch("/members/:id", async (req, res) => {
  const { status } = parseBody(MemberStatusSchema, req.body);
  const target = await findTarget(req.params.id, "member");
  if (target.status === "unconfirmed") {
    throw new HttpError(409, "NOT_CONFIRMED", "This member has not confirmed their email yet.");
  }
  await db.update(users).set({ status }).where(eq(users.id, target.id));
  if (status === "closed") await db.delete(sessions).where(eq(sessions.userId, target.id));
  await auditAction(req.user!.id, status === "closed" ? "member.close" : "member.reopen", target.id);
  res.json({ ok: true, status });
});

memberAdminRouter.delete("/members/:id", async (req, res) => {
  const target = await findTarget(req.params.id, "member");
  await deleteAccount(target.id, { notify: true });
  await auditAction(req.user!.id, "member.delete", target.id);
  res.json({ ok: true });
});

memberAdminRouter.get("/staff-accounts", async (_req, res) => {
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.role, "staff"), ne(users.status, "deleted")))
    .orderBy(asc(users.id));
  res.json({ staff: rows.map((r) => ({ id: r.id, name: r.name ?? "", email: r.email ?? "" })) });
});

memberAdminRouter.post("/staff-accounts", async (req, res) => {
  const { name, email, password } = parseBody(StaffAccountSchema, req.body);
  const [created] = await db
    .insert(users)
    .values({ name, email, passwordHash: await hashPassword(password), role: "staff", status: "active" })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (!created) throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists.");
  await auditAction(req.user!.id, "staff.create", created.id);
  res.status(201).json({ id: created.id });
});

memberAdminRouter.delete("/staff-accounts/:id", async (req, res) => {
  const target = await findTarget(req.params.id, "staff");
  if (target.id === req.user!.id) {
    throw new HttpError(409, "SELF_REMOVAL", "You cannot remove your own staff account.");
  }
  await deleteAccount(target.id, { notify: false });
  await auditAction(req.user!.id, "staff.remove", target.id);
  res.json({ ok: true });
});
