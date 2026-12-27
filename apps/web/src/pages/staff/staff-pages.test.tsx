import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import StaffBlocksPage from "./StaffBlocksPage";
import StaffHoursPage from "./StaffHoursPage";
import StaffRoomsPage from "./StaffRoomsPage";

type Call = { url: string; method: string; body: unknown };

function stubApi(handler: (call: Call) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const reply = handler(call);
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return calls;
}

function renderPage(page: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}

const room = { id: 1, name: "Study 1", seats: 4, description: "Quiet", status: "open" };

afterEach(() => vi.unstubAllGlobals());

describe("staff rooms page", () => {
  it("lists rooms and adds one", async () => {
    const calls = stubApi((c) =>
      c.method === "POST" ? { status: 201, body: { room } } : { status: 200, body: { rooms: [room] } },
    );
    renderPage(<StaffRoomsPage />);
    expect(await screen.findByText("Study 1")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Name"), "Study 2");
    await userEvent.click(screen.getByRole("button", { name: "Add room" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ name: "Study 2", seats: 4, status: "open" }),
    );
  });

  it("shows an empty state", async () => {
    stubApi(() => ({ status: 200, body: { rooms: [] } }));
    renderPage(<StaffRoomsPage />);
    expect(await screen.findByText("No rooms yet")).toBeInTheDocument();
  });
});

describe("staff hours page", () => {
  it("saves only the ticked days", async () => {
    const calls = stubApi((c) =>
      c.method === "PUT"
        ? { status: 200, body: { hours: [] } }
        : { status: 200, body: { hours: [{ weekday: 1, opens: "08:00", closes: "18:00" }] } },
    );
    renderPage(<StaffHoursPage />);
    await waitFor(() => expect(screen.getByLabelText("Monday")).toBeChecked());
    await userEvent.click(screen.getByRole("button", { name: "Save hours" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
        hours: [{ weekday: 1, opens: "08:00", closes: "18:00" }],
      }),
    );
  });
});

describe("staff blocks page", () => {
  it("offers the conflict flow and confirms", async () => {
    const booking = { id: 9, roomId: 1, startsAt: "2032-01-06T10:00:00Z", endsAt: "2032-01-06T11:00:00Z" };
    let posts = 0;
    const calls = stubApi((c) => {
      if (c.method === "POST") {
        posts += 1;
        return posts === 1
          ? { status: 409, body: { error: { code: "BLOCK_CONFLICTS", bookings: [booking] } } }
          : { status: 201, body: { block: { id: 5 }, cancelled: 1 } };
      }
      return { status: 200, body: c.url.includes("rooms") ? { rooms: [room] } : { blocks: [] } };
    });
    renderPage(<StaffBlocksPage />);
    expect(await screen.findByText("No active blocks")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Library closed" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Starts"), "2032-01-06T09:00");
    await userEvent.type(screen.getByLabelText("Ends"), "2032-01-06T12:00");
    await userEvent.click(screen.getByRole("button", { name: "Add block" }));
    expect(await screen.findByText(/clashes with 1 booking/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel bookings and add block" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "POST")[1]?.body).toMatchObject({ roomId: 1, reason: "Event", confirm: true });
  });
});
