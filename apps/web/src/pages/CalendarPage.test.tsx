import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/lib/auth";
import CalendarPage from "./CalendarPage";
import MyBookingsPage from "./MyBookingsPage";

const member = { id: 1, name: "Demo Member", email: "member@demo.example", role: "member" };
const staff = { id: 3, name: "Demo Staff", email: "staff@demo.example", role: "staff" };

const calendar = {
  rooms: [
    {
      roomId: 5,
      name: "Group Room A",
      slots: [
        { start: "2026-06-02T09:00:00.000Z", end: "2026-06-02T09:30:00.000Z", state: "free" },
        { start: "2026-06-02T09:30:00.000Z", end: "2026-06-02T10:00:00.000Z", state: "booked", bookingId: 9, memberName: "Pat Lee" },
        { start: "2026-06-02T10:00:00.000Z", end: "2026-06-02T10:30:00.000Z", state: "closed" },
      ],
    },
  ],
};

type Routes = Record<string, { status: number; body: unknown }>;

function stubApi(user: typeof member, routes: Routes = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const key = Object.keys(routes).find((k) => url.startsWith(k));
      const reply = url === "/api/auth/me" ? { status: 200, body: { user } } : key ? routes[key]! : { status: 404, body: {} };
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return calls;
}

function renderPage(page: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>{page}</AuthProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("CalendarPage", () => {
  it("lists slots in words and hides member names from members", async () => {
    stubApi(member, { "/api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    expect(await screen.findByRole("heading", { name: "Group Room A" })).toBeInTheDocument();
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getAllByText("Booked").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("Pat Lee");
  });

  it("shows member names to staff", async () => {
    stubApi(staff, { "/api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    expect(await screen.findByRole("button", { name: /Booked, cancel Group Room A/ })).toHaveTextContent("Pat Lee");
  });

  it("books a free slot and shows alternatives when the slot is taken", async () => {
    const calls = stubApi(member, {
      "/api/calendar": { status: 200, body: calendar },
      "/api/bookings": {
        status: 409,
        body: {
          error: {
            code: "SLOT_TAKEN",
            message: "Someone else has just booked that slot. Pick another room or time.",
            alternatives: [
              { roomId: 6, roomName: "Group Room B", startsAt: "2026-06-02T09:00:00.000Z", endsAt: "2026-06-02T10:00:00.000Z" },
            ],
          },
        },
      },
    });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Book Group Room A/ }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm booking" }));
    expect(await screen.findByText(/Someone else has just booked/)).toBeInTheDocument();
    expect(screen.getByText(/Group Room B/)).toBeInTheDocument();
    const post = calls.find((c) => c.url === "/api/bookings");
    expect(JSON.parse(String(post?.init?.body))).toMatchObject({ roomId: 5, startsAt: "2026-06-02T09:00:00.000Z" });
  });

  it("offers the member id field to staff only", async () => {
    stubApi(staff, { "/api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Book Group Room A/ }));
    expect(screen.getByLabelText(/Member ID/)).toBeInTheDocument();
  });

  it("says so when the library is closed and when loading fails", async () => {
    stubApi(member, { "/api/calendar": { status: 200, body: { rooms: [{ roomId: 5, name: "Group Room A", slots: [] }] } } });
    const first = renderPage(<CalendarPage />);
    expect(await screen.findByText("The library is closed")).toBeInTheDocument();
    first.unmount();
    stubApi(member, { "/api/calendar": { status: 500, body: { error: { code: "INTERNAL", message: "boom" } } } });
    renderPage(<CalendarPage />);
    expect(await screen.findByText("The calendar could not be loaded.")).toBeInTheDocument();
  });
});

describe("MyBookingsPage", () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const later = new Date(Date.now() + 86_400_000 + 3_600_000).toISOString();

  it("lists bookings and cancels an upcoming one", async () => {
    const calls = stubApi(member, {
      "/api/bookings/mine": {
        status: 200,
        body: {
          bookings: [
            { id: 4, roomId: 5, roomName: "Group Room A", startsAt: future, endsAt: later, status: "confirmed" },
            { id: 3, roomId: 5, roomName: "Group Room A", startsAt: "2020-01-01T10:00:00Z", endsAt: "2020-01-01T11:00:00Z", status: "completed" },
          ],
        },
      },
      "/api/bookings/4/cancel": { status: 200, body: { ok: true } },
    });
    renderPage(<MyBookingsPage />);
    expect(await screen.findByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Cancel booking/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /Cancel booking/ }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/bookings/4/cancel")).toBe(true));
  });

  it("shows an empty state", async () => {
    stubApi(member, { "/api/bookings/mine": { status: 200, body: { bookings: [] } } });
    renderPage(<MyBookingsPage />);
    expect(await screen.findByText("No bookings yet")).toBeInTheDocument();
  });
});
