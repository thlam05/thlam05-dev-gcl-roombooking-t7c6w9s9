import type { CurrentUser, Health, MemberSummary, StaffEmailList } from "@scaffold/shared";

export type Room = { id: number; name: string; seats: number; description: string; status: "open" | "closed" };
export type RoomInput = Pick<Room, "name" | "seats" | "description" | "status">;
export type HoursRow = { weekday: number; opens: string; closes: string };
export type Block = { id: number; roomId: number; startsAt: string; endsAt: string; reason: string };
export type BlockInput = { roomId: number; startsAt: string; endsAt: string; reason: string; confirm?: boolean };
export type ConflictingBooking = { id: number; roomId: number; startsAt: string; endsAt: string };

export type RoomStats = {
  roomId: number | null;
  bookings: number;
  hoursBooked: number;
  openingHours: number;
  shareUsed: number;
  cancelledByMember: number;
  cancelledByStaff: number;
  blockedHours: number;
  busiestWeekday: number | null;
  busiestHour: number | null;
};
export type MonthlyReport = { month: string; rooms: RoomStats[]; all: RoomStats; months: string[] };
export type AuditEntry = {
  id: number;
  actorUserId: number | null;
  action: string;
  targetType: string;
  targetId: number | null;
  at: string;
};

export const BLOCK_REASONS = ["Event", "Cleaning", "Repair", "Library closed", "Other"] as const;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
  }

  /** The API's machine-readable error code, when it sent one. */
  get code(): string | undefined {
    const error = (this.body as { error?: { code?: string } } | undefined)?.error;
    return typeof error === "object" ? error?.code : undefined;
  }
}

async function toJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(message);
      // The API sends { error: { code, message } }; a bare string is tolerated.
      const error = (body as { error?: string | { code?: string; message?: string } }).error;
      if (typeof error === "string") message = error;
      else if (error) message = error.message ?? error.code ?? message;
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

export type SlotState = "free" | "booked" | "closed";
export type CalendarSlot = { start: string; end: string; state: SlotState; bookingId?: number; memberName?: string };
export type CalendarRoom = { roomId: number; name: string; slots: CalendarSlot[] };
export type MyBooking = {
  id: number;
  roomId: number;
  roomName: string;
  startsAt: string;
  endsAt: string;
  status: "confirmed" | "cancelled_member" | "cancelled_staff" | "completed";
};
export type BookingAlternative = { roomId: number; roomName: string; startsAt: string; endsAt: string };

/** Free options the API offers alongside a SLOT_TAKEN rejection. */
export function bookingAlternatives(err: unknown): BookingAlternative[] {
  if (!(err instanceof ApiError)) return [];
  const error = (err.body as { error?: { alternatives?: BookingAlternative[] } } | undefined)?.error;
  return Array.isArray(error?.alternatives) ? error.alternatives : [];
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
  staffEmails: () => request<StaffEmailList>("/api/staff/emails"),
  calendar: async (date: string): Promise<CalendarRoom[]> =>
    (await request<{ rooms?: CalendarRoom[] }>(`/api/calendar?date=${encodeURIComponent(date)}`)).rooms ?? [],
  myBookings: async (): Promise<MyBooking[]> =>
    (await request<{ bookings?: MyBooking[] }>("/api/bookings/mine")).bookings ?? [],
  book: (input: { roomId: number; startsAt: string; endsAt: string; memberId?: number }) =>
    request<{ id: number }>("/api/bookings", { method: "POST", body: input }),
  cancelBooking: (id: number, reason?: string) =>
    request<{ ok: boolean }>(`/api/bookings/${id}/cancel`, { method: "POST", body: { reason } }),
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
  monthlyReport: (month?: string) =>
    request<MonthlyReport>(`/api/staff/reports/monthly${month ? `?month=${encodeURIComponent(month)}` : ""}`),
  auditLog: () => request<{ entries: AuditEntry[] }>("/api/staff/audit").then((r) => r.entries),
  signUp: (body: { name: string; email: string; password: string }) =>
    request<{ ok: boolean }>("/api/auth/signup", { method: "POST", body }),
  confirm: (token: string) => request<{ ok: boolean }>("/api/auth/confirm", { method: "POST", body: { token } }),
  signIn: (body: { email: string; password: string }) =>
    request<{ user: CurrentUser }>("/api/auth/login", { method: "POST", body }),
  resetRequest: (email: string) =>
    request<{ ok: boolean }>("/api/auth/reset-request", { method: "POST", body: { email } }),
  reset: (body: { token: string; password: string }) =>
    request<{ ok: boolean }>("/api/auth/reset", { method: "POST", body }),
  deleteMe: () => request<{ ok: boolean }>("/api/me", { method: "DELETE" }),
  staff: {
    members: () => request<{ members: MemberSummary[] }>("/api/staff/members"),
    setStatus: (id: number, status: "active" | "closed") =>
      request<{ ok: boolean }>(`/api/staff/members/${id}`, { method: "PATCH", body: { status } }),
    deleteMember: (id: number) => request<{ ok: boolean }>(`/api/staff/members/${id}`, { method: "DELETE" }),
    accounts: () => request<{ staff: { id: number; name: string; email: string }[] }>("/api/staff/staff-accounts"),
    createAccount: (body: { name: string; email: string; password: string }) =>
      request<{ id: number }>("/api/staff/staff-accounts", { method: "POST", body }),
    removeAccount: (id: number) => request<{ ok: boolean }>(`/api/staff/staff-accounts/${id}`, { method: "DELETE" }),
  },
  signOut: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
};
