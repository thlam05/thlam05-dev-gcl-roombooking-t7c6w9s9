import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/lib/auth";
import MyBookingsPage from "../MyBookingsPage";
import StaffPage from "../StaffPage";
import StaffBlocksPage from "./StaffBlocksPage";
import StaffHoursPage from "./StaffHoursPage";
import StaffMembersPage from "./StaffMembersPage";
import StaffRoomsPage from "./StaffRoomsPage";

type Call = { url: string; method: string; body: unknown };
type Reply = { status: number; body: unknown };

const staff = { id: 3, name: "Demo Staff", email: "staff@demo.example", role: "staff" };
const member = { id: 1, name: "Demo Member", email: "member@demo.example", role: "member" };

function stubApi(user: typeof staff | typeof member, handler: (call: Call) => Reply) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const reply = url === "/api/auth/me" ? { status: 200, body: { user } } : handler(call);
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

const room = { id: 1, name: "Study 1", seats: 4, description: "Quiet", status: "open" };

describe("staff hub", () => {
  it("links to every staff tool", () => {
    renderPage(<StaffPage />);
    expect(screen.getByRole("link", { name: /Members/ })).toHaveAttribute("href", "/staff/members");
    expect(screen.getByRole("link", { name: /Audit log/ })).toHaveAttribute("href", "/staff/audit");
    expect(screen.getAllByRole("link")).toHaveLength(7);
  });
});

describe("staff rooms page editing", () => {
  it("edits a room and saves the change", async () => {
    const calls = stubApi(staff, (c) =>
      c.method === "PATCH" ? { status: 200, body: { room } } : { status: 200, body: { rooms: [room] } },
    );
    renderPage(<StaffRoomsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Study 1" }));
    const name = screen.getByLabelText("Name", { selector: "#room-1-name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Study One");
    await userEvent.clear(screen.getByLabelText("Seats", { selector: "#room-1-seats" }));
    await userEvent.type(screen.getByLabelText("Seats", { selector: "#room-1-seats" }), "6");
    await userEvent.type(screen.getByLabelText("Description", { selector: "#room-1-description" }), " room");
    await userEvent.selectOptions(screen.getByLabelText("Status", { selector: "#room-1-status" }), "closed");
    await userEvent.click(screen.getByRole("button", { name: "Save room" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")).toBeDefined());
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
      url: "/api/staff/rooms/1",
      body: { name: "Study One", seats: 6, description: "Quiet room", status: "closed" },
    });
  });

  it("cancels an edit without saving", async () => {
    const calls = stubApi(staff, () => ({ status: 200, body: { rooms: [{ ...room, status: "closed" }] } }));
    renderPage(<StaffRoomsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Study 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit Study 1" })).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("reports a failed load and a failed save", async () => {
    stubApi(staff, () => ({ status: 500, body: { error: "Rooms down" } }));
    renderPage(<StaffRoomsPage />);
    expect(await screen.findByText("Rooms down")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await userEvent.type(screen.getByLabelText("Name"), "X");
    await userEvent.click(screen.getByRole("button", { name: "Add room" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add room" })).toBeEnabled());
  });
});

describe("staff hours page editing", () => {
  it("opens a closed day, changes its times and saves", async () => {
    const calls = stubApi(staff, (c) =>
      c.method === "PUT" ? { status: 200, body: { hours: [] } } : { status: 200, body: { hours: [] } },
    );
    renderPage(<StaffHoursPage />);
    const tuesday = await screen.findByLabelText("Tuesday");
    expect(tuesday).not.toBeChecked();
    await userEvent.click(tuesday);
    expect(tuesday).toBeChecked();
    const opens = screen.getByLabelText("Tuesday opens");
    const closes = screen.getByLabelText("Tuesday closes");
    fireEvent.change(opens, { target: { value: "10:00" } });
    fireEvent.change(closes, { target: { value: "16:30" } });
    await userEvent.click(screen.getByRole("button", { name: "Save hours" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")).toBeDefined());
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      hours: [{ weekday: 2, opens: "10:00", closes: "16:30" }],
    });
  });

  it("shows an error state when hours cannot be loaded", async () => {
    stubApi(staff, () => ({ status: 500, body: { error: "No hours" } }));
    renderPage(<StaffHoursPage />);
    expect(await screen.findByText("No hours")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  });
});

describe("staff blocks page", () => {
  const block = { id: 5, roomId: 1, startsAt: "2032-01-06T09:00:00Z", endsAt: "2032-01-06T12:00:00Z", reason: "Cleaning" };

  it("lists blocks and removes one", async () => {
    let removed = false;
    const calls = stubApi(staff, (c) => {
      if (c.method === "DELETE") {
        removed = true;
        return { status: 200, body: { ok: true } };
      }
      if (c.url.includes("rooms")) return { status: 200, body: { rooms: [room] } };
      return { status: 200, body: { blocks: removed ? [] : [block] } };
    });
    renderPage(<StaffBlocksPage />);
    const card = await screen.findByTestId("block-5");
    await waitFor(() => expect(card).toHaveTextContent("Study 1: Cleaning"));
    await userEvent.click(within(card).getByRole("button", { name: "Remove block for Study 1" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/staff/blocks/5")).toBe(true));
    expect(await screen.findByText("No active blocks")).toBeInTheDocument();
  });

  it("keeps the bookings when the conflict is declined", async () => {
    const booking = { id: 9, roomId: 1, startsAt: "2032-01-06T10:00:00Z", endsAt: "2032-01-06T11:00:00Z" };
    const calls = stubApi(staff, (c) => {
      if (c.method === "POST") return { status: 409, body: { error: { code: "BLOCK_CONFLICTS", bookings: [booking] } } };
      return { status: 200, body: c.url.includes("rooms") ? { rooms: [room] } : { blocks: [] } };
    });
    renderPage(<StaffBlocksPage />);
    await screen.findByText("No active blocks");
    await screen.findByRole("option", { name: "Study 1" });
    await userEvent.selectOptions(screen.getByLabelText("Room"), "1");
    await userEvent.selectOptions(screen.getByLabelText("Reason"), "Library closed");
    await userEvent.type(screen.getByLabelText("Starts"), "2032-01-06T09:00");
    await userEvent.type(screen.getByLabelText("Ends"), "2032-01-06T12:00");
    await userEvent.click(screen.getByRole("button", { name: "Add block" }));
    expect(await screen.findByText(/clashes with 1 booking/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep bookings" }));
    expect(screen.queryByText(/clashes with/)).not.toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("adds a block with no clash and reports other failures", async () => {
    let posts = 0;
    const calls = stubApi(staff, (c) => {
      if (c.method === "POST") {
        posts += 1;
        return posts === 1 ? { status: 500, body: { error: "Nope" } } : { status: 201, body: { block, cancelled: 0 } };
      }
      return { status: 200, body: c.url.includes("rooms") ? { rooms: [room] } : { blocks: [] } };
    });
    renderPage(<StaffBlocksPage />);
    await screen.findByText("No active blocks");
    await screen.findByRole("option", { name: "Study 1" });
    await userEvent.type(screen.getByLabelText("Starts"), "2032-01-06T09:00");
    await userEvent.type(screen.getByLabelText("Ends"), "2032-01-06T12:00");
    await userEvent.click(screen.getByRole("button", { name: "Add block" }));
    await waitFor(() => expect(posts).toBe(1));
    expect(screen.queryByText(/clashes with/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add block" }));
    await waitFor(() => expect(posts).toBe(2));
    expect(calls.filter((c) => c.method === "POST")[1]?.body).not.toHaveProperty("confirm");
  });

  it("shows an error state when blocks cannot be loaded", async () => {
    stubApi(staff, (c) =>
      c.url.includes("rooms") ? { status: 200, body: { rooms: [room] } } : { status: 500, body: { error: "No blocks" } },
    );
    renderPage(<StaffBlocksPage />);
    expect(await screen.findByText("No blocks")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  });
});

describe("staff members page", () => {
  const pat = { id: 7, name: "Pat Member", email: "pat@x.example", status: "closed", createdAt: "2026-01-05T10:00:00Z" };

  it("reopens a closed member and deletes one after confirming", async () => {
    const calls = stubApi(staff, (c) => {
      if (c.method !== "GET") return { status: 200, body: { ok: true } };
      if (c.url === "/api/staff/members") return { status: 200, body: { members: [pat] } };
      return { status: 200, body: { staff: [] } };
    });
    renderPage(<StaffMembersPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Reopen Pat Member" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "active" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete Pat Member" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/staff/members/7")).toBe(true));
  });

  it("shows why a member action failed", async () => {
    stubApi(staff, (c) => {
      if (c.method === "PATCH") return { status: 500, body: { error: "Cannot change" } };
      if (c.url === "/api/staff/members") return { status: 200, body: { members: [{ ...pat, status: "active" }] } };
      return { status: 200, body: { staff: [] } };
    });
    renderPage(<StaffMembersPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Close Pat Member" }));
    expect(await screen.findByText("Cannot change")).toBeInTheDocument();
  });

  it("shows empty and error states for members", async () => {
    stubApi(staff, (c) =>
      c.url === "/api/staff/members" ? { status: 200, body: { members: [] } } : { status: 500, body: { error: "x" } },
    );
    renderPage(<StaffMembersPage />);
    expect(await screen.findByText("No members yet")).toBeInTheDocument();
    expect(await screen.findByText("Staff accounts could not be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  });

  it("shows a members load error", async () => {
    stubApi(staff, (c) =>
      c.url === "/api/staff/members" ? { status: 500, body: { error: "x" } } : { status: 200, body: { staff: [] } },
    );
    renderPage(<StaffMembersPage />);
    expect(await screen.findByText("Members could not be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  });

  it("adds a staff account and removes another but never offers removing yourself", async () => {
    let accounts = [
      { id: 3, name: "Demo Staff", email: "staff@demo.example" },
      { id: 4, name: "Other Staff", email: "other@demo.example" },
    ];
    const calls = stubApi(staff, (c) => {
      if (c.method === "POST") {
        accounts = [...accounts, { id: 6, name: "New Staff", email: "new@demo.example" }];
        return { status: 201, body: { id: 6 } };
      }
      if (c.method === "DELETE") return { status: 200, body: { ok: true } };
      if (c.url === "/api/staff/members") return { status: 200, body: { members: [] } };
      return { status: 200, body: { staff: accounts } };
    });
    renderPage(<StaffMembersPage />);
    const list = await screen.findByRole("list", { name: "Staff accounts" });
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Delete Demo Staff" })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Name"), "New Staff");
    await userEvent.type(screen.getByLabelText("Email"), "new@demo.example");
    await userEvent.type(screen.getByLabelText("Temporary password"), "z".repeat(14));
    await userEvent.click(screen.getByRole("button", { name: "Add staff account" }));
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(3));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "New Staff",
      email: "new@demo.example",
      password: "z".repeat(14),
    });
    expect(screen.getByLabelText("Name")).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: "Delete Other Staff" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/staff/staff-accounts/4")).toBe(true),
    );
  });

  it("shows the API's reason when a staff account cannot be created", async () => {
    stubApi(staff, (c) => {
      if (c.method === "POST") return { status: 409, body: { error: "Email already used" } };
      if (c.url === "/api/staff/members") return { status: 200, body: { members: [] } };
      return { status: 200, body: { staff: [] } };
    });
    renderPage(<StaffMembersPage />);
    await userEvent.type(await screen.findByLabelText("Name"), "New Staff");
    await userEvent.type(screen.getByLabelText("Email"), "new@demo.example");
    await userEvent.type(screen.getByLabelText("Temporary password"), "z".repeat(14));
    await userEvent.click(screen.getByRole("button", { name: "Add staff account" }));
    expect(await screen.findByText("Email already used")).toBeInTheDocument();
  });
});

describe("my bookings page", () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const later = new Date(Date.now() + 86_400_000 + 3_600_000).toISOString();
  const upcoming = { id: 4, roomId: 5, roomName: "Group Room A", startsAt: future, endsAt: later, status: "confirmed" };

  it("shows an error state and retries", async () => {
    stubApi(member, () => ({ status: 500, body: { error: "down" } }));
    renderPage(<MyBookingsPage />);
    expect(await screen.findByText("Your bookings could not be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Your bookings could not be loaded.")).toBeInTheDocument();
  });

  it("shows why a cancellation failed", async () => {
    stubApi(member, (c) =>
      c.method === "POST"
        ? { status: 409, body: { error: "Too late to cancel" } }
        : { status: 200, body: { bookings: [upcoming] } },
    );
    renderPage(<MyBookingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel booking for Group Room A" }));
    expect(await screen.findByText("Too late to cancel")).toBeInTheDocument();
  });

  it("words every booking status", async () => {
    const past = { startsAt: "2020-01-01T10:00:00Z", endsAt: "2020-01-01T11:00:00Z", roomId: 5, roomName: "Group Room A" };
    stubApi(member, () => ({
      status: 200,
      body: {
        bookings: [
          { id: 1, status: "cancelled_member", ...past },
          { id: 2, status: "cancelled_staff", ...past },
        ],
      },
    }));
    renderPage(<MyBookingsPage />);
    expect(await screen.findByText("Cancelled by you")).toBeInTheDocument();
    expect(screen.getByText("Cancelled by staff")).toBeInTheDocument();
  });

  it("deletes the member's account after confirming", async () => {
    const calls = stubApi(member, (c) =>
      c.method === "DELETE" ? { status: 200, body: { ok: true } } : { status: 200, body: { bookings: [] } },
    );
    renderPage(<MyBookingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    expect(await screen.findByText("Delete your account?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/me")).toBe(true));
  });

  it("shows the reason when the account cannot be deleted", async () => {
    stubApi(member, (c) =>
      c.method === "DELETE" ? { status: 500, body: { error: "Try later" } } : { status: 200, body: { bookings: [] } },
    );
    renderPage(<MyBookingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    expect(await screen.findByText("Try later")).toBeInTheDocument();
  });

  it("does not offer account deletion to staff", async () => {
    stubApi(staff, () => ({ status: 200, body: { bookings: [] } }));
    renderPage(<MyBookingsPage />);
    await screen.findByText("No bookings yet");
    expect(screen.queryByRole("button", { name: "Delete my account" })).not.toBeInTheDocument();
  });
});
