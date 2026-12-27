import { z } from "zod";

/**
 * The shared contract. Both the API and the web client import these schemas,
 * so request/response shapes stay in sync without a codegen step.
 */
export const HealthSchema = z.object({ status: z.string() });
export type Health = z.infer<typeof HealthSchema>;

export const RoleSchema = z.enum(["member", "staff"]);
export type Role = z.infer<typeof RoleSchema>;

/** The signed-in account as the API reports it (GET /api/auth/me). */
export const CurrentUserSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string(),
  role: RoleSchema,
});
export type CurrentUser = z.infer<typeof CurrentUserSchema>;

/** One stored email as the staff test inbox lists it (GET /api/staff/emails). */
export const StaffEmailSchema = z.object({
  id: z.number().int(),
  kind: z.string(),
  to: z.string(),
  status: z.enum(["queued", "sent", "failed"]),
  attempts: z.number().int(),
  lastError: z.string().nullable(),
  subject: z.string(),
  text: z.string(),
});
export type StaffEmail = z.infer<typeof StaffEmailSchema>;

export type StaffEmailList = { emails: StaffEmail[]; failedCount: number; maxAttempts: number };
/** Error body of every /api failure: `{ error: { code, message } }`. */
export const ApiErrorBodySchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

export const PASSWORD_MIN_LENGTH = 10;

const emailField = z.string().trim().toLowerCase().email().max(254);
const passwordField = z.string().min(PASSWORD_MIN_LENGTH).max(200);
const nameField = z.string().trim().min(1).max(100);
const tokenField = z.string().min(1).max(200);

export const SignupSchema = z.object({ name: nameField, email: emailField, password: passwordField });
export const ConfirmSchema = z.object({ token: tokenField });
export const LoginSchema = z.object({ email: emailField, password: z.string().min(1).max(200) });
export const ResetRequestSchema = z.object({ email: emailField });
export const ResetSchema = z.object({ token: tokenField, password: passwordField });
export const MemberStatusSchema = z.object({ status: z.enum(["active", "closed"]) });
export const StaffAccountSchema = SignupSchema;

export type MemberSummary = {
  id: number;
  name: string;
  email: string;
  status: "unconfirmed" | "active" | "closed";
  createdAt: string;
};
