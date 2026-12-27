import type { ErrorRequestHandler } from "express";
import type { ZodTypeAny, z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Parse a request body with a shared schema; a failure is a 400 that names no values. */
export function parseBody<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((i) => i.path.join(".") || "body"))].join(", ");
    throw new HttpError(400, "VALIDATION", `Please check these fields: ${fields}.`);
  }
  return result.data;
}

export function parseId(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "VALIDATION", "Invalid id.");
  return id;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  const status = (err as { status?: number }).status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({ error: { code: "BAD_REQUEST", message: "The request could not be read." } });
    return;
  }
  const log = (req as { log?: { error: (o: unknown, m: string) => void } }).log;
  log?.error({ err: { type: (err as Error)?.name } }, "request failed");
  res.status(500).json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } });
};
