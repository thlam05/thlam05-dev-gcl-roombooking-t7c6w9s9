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
