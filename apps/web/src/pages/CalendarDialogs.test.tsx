import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/lib/auth";
import CalendarPage from "./CalendarPage";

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
      ],
    },
  ],
};

type Reply = { status: number; body: unknown };
type Call = { method: string; url: string; body: unknown };

function stubApi(user: typeof member, routes: Record<string, Reply>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const key = Object.keys(routes).find((k) => `${method} ${url}`.startsWith(k));
      const reply: Reply = url === "/api/auth/me" ? { status: 200, body: { user } } : key ? routes[key]! : { status: 404, body: {} };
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

describe("calendar booking dialog", () => {
  it("books for a member with the chosen length, then closes", async () => {
    const calls = stubApi(staff, {
      "GET /api/calendar": { status: 200, body: calendar },
      "POST /api/bookings": { status: 201, body: { id: 12 } },
    });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Book Group Room A/ }));
    await userEvent.selectOptions(screen.getByLabelText("Length"), "90");
    await userEvent.type(screen.getByLabelText(/Member ID/), "7");
    await userEvent.click(screen.getByRole("button", { name: "Confirm booking" }));
    await waitFor(() => expect(screen.queryByText("Book Group Room A")).not.toBeInTheDocument());
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({
      roomId: 5,
      startsAt: "2026-06-02T09:00:00.000Z",
      endsAt: "2026-06-02T10:30:00.000Z",
      memberId: 7,
    });
  });

  it("closes the dialog without booking", async () => {
    const calls = stubApi(member, { "GET /api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /^Book Group Room A/ }));
    expect(screen.getByText("Book Group Room A")).toBeInTheDocument();
    const close = screen.getAllByRole("button", { name: "Close" }).filter((b) => b.querySelector(".sr-only") === null);
    await userEvent.click(close[0] ?? screen.getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(screen.queryByText("Book Group Room A")).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("calendar cancel dialog", () => {
  it("keeps a booking when asked to", async () => {
    const calls = stubApi(staff, { "GET /api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /Booked, cancel Group Room A/ }));
    expect(await screen.findByText("Cancel this booking?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep booking" }));
    await waitFor(() => expect(screen.queryByText("Cancel this booking?")).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("cancels the booking and closes", async () => {
    const calls = stubApi(staff, {
      "GET /api/calendar": { status: 200, body: calendar },
      "POST /api/bookings/9/cancel": { status: 200, body: { ok: true } },
    });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /Booked, cancel Group Room A/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel booking" }));
    await waitFor(() => expect(screen.queryByText("Cancel this booking?")).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === "POST" && c.url === "/api/bookings/9/cancel")).toBe(true);
  });

  it("shows why a cancellation failed and stays open", async () => {
    stubApi(staff, {
      "GET /api/calendar": { status: 200, body: calendar },
      "POST /api/bookings/9/cancel": { status: 409, body: { error: "Too late to cancel" } },
    });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: /Booked, cancel Group Room A/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText("Too late to cancel")).toBeInTheDocument();
    expect(screen.getByText("Cancel this booking?")).toBeInTheDocument();
  });
});

describe("calendar navigation", () => {
  it("loads the picked date", async () => {
    const calls = stubApi(member, { "GET /api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    await screen.findByRole("heading", { name: "Group Room A" });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-06-03" } });
    await waitFor(() => expect(calls.some((c) => c.url === "/api/calendar?date=2026-06-03")).toBe(true));
  });

  it("shows the table view and books from it", async () => {
    stubApi(member, { "GET /api/calendar": { status: 200, body: calendar } });
    renderPage(<CalendarPage />);
    await screen.findByRole("heading", { name: "Group Room A" });
    await userEvent.click(screen.getByRole("tab", { name: "Table" }));
    expect(await screen.findByRole("rowheader", { name: "Group Room A" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Book Group Room A/ }));
    expect(await screen.findByText("Book Group Room A")).toBeInTheDocument();
  });

  it("retries a failed load", async () => {
    const calls = stubApi(member, { "GET /api/calendar": { status: 500, body: { error: "boom" } } });
    renderPage(<CalendarPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(calls.filter((c) => c.url.startsWith("/api/calendar"))).toHaveLength(2));
  });
});
