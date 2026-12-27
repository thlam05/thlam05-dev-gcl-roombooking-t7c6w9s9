import type { CurrentUser, Health } from "@scaffold/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function toJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = await res.text();
    try {
      message = (JSON.parse(message) as { error?: string }).error ?? message;
    } catch {
      // Not JSON: keep the raw text.
    }
    throw new ApiError(res.status, message || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

/** JSON request that sends the session cookie. */
export function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  return fetch(path, {
    method: init.method ?? "GET",
    credentials: "same-origin",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }).then((r) => toJson<T>(r));
}

// Typed API client. Types come from @scaffold/shared, so a contract change
// surfaces as a type error on both sides.
export const api = {
  health: () => request<Health>("/api/health"),
  /** The signed-in account, or null when there is no live session. */
  me: async (): Promise<CurrentUser | null> => {
    try {
      const body = await request<{ user: CurrentUser }>("/api/auth/me");
      return body.user;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) return null;
      throw err;
    }
  },
  signOut: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
};
