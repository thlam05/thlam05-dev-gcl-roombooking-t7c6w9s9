import type { CurrentUser, Health } from "@scaffold/shared";

export type Room = { id: number; name: string; seats: number; description: string; status: "open" | "closed" };
export type RoomInput = Pick<Room, "name" | "seats" | "description" | "status">;
export type HoursRow = { weekday: number; opens: string; closes: string };
export type Block = { id: number; roomId: number; startsAt: string; endsAt: string; reason: string };
export type BlockInput = { roomId: number; startsAt: string; endsAt: string; reason: string; confirm?: boolean };
export type ConflictingBooking = { id: number; roomId: number; startsAt: string; endsAt: string };

export const BLOCK_REASONS = ["Event", "Cleaning", "Repair", "Library closed", "Other"] as const;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

async function toJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(message);
      const error = (body as { error?: string | { code?: string } }).error;
      if (typeof error === "string") message = error;
      else if (error?.code) message = error.code;
    } catch {
      // Not JSON: keep the raw text.
    }
    throw new ApiError(res.status, message || `Request failed (${res.status})`, body);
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
  rooms: () => request<{ rooms: Room[] }>("/api/rooms").then((r) => r.rooms),
  createRoom: (input: RoomInput) => request<{ room: Room }>("/api/staff/rooms", { method: "POST", body: input }),
  updateRoom: (id: number, input: Partial<RoomInput>) =>
    request<{ room: Room }>(`/api/staff/rooms/${id}`, { method: "PATCH", body: input }),
  hours: () => request<{ hours: HoursRow[] }>("/api/staff/opening-hours").then((r) => r.hours),
  saveHours: (hours: HoursRow[]) =>
    request<{ hours: HoursRow[] }>("/api/staff/opening-hours", { method: "PUT", body: { hours } }),
  blocks: () => request<{ blocks: Block[] }>("/api/staff/blocks").then((r) => r.blocks),
  createBlock: (input: BlockInput) =>
    request<{ block: Block; cancelled: number }>("/api/staff/blocks", { method: "POST", body: input }),
  removeBlock: (id: number) => request<{ ok: boolean }>(`/api/staff/blocks/${id}`, { method: "DELETE" }),
  signOut: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
};
