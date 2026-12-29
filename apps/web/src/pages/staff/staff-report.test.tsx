import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import StaffAuditPage from "./StaffAuditPage";
import StaffReportPage from "./StaffReportPage";

// jsdom has no layout, so the responsive container would measure 0x0 and recharts warns.
// Hand the chart a fixed size instead.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  const { cloneElement } = await import("react");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 600, height: 300 }),
  };
});

const stats = {
  bookings: 3,
  hoursBooked: 4,
  openingHours: 176,
  shareUsed: 0.0227,
  cancelledByMember: 1,
  cancelledByStaff: 1,
  blockedHours: 4,
  busiestWeekday: 1,
  busiestHour: 10,
};
const report = {
  month: "2026-03",
  months: ["2026-02", "2026-03"],
  all: { roomId: null, ...stats },
  rooms: [{ roomId: 1, ...stats }],
};

function stub(handler: (url: string) => { status: number; body: unknown }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const reply = handler(url);
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
}

function renderPage(page: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}

afterEach(() => vi.unstubAllGlobals());

describe("staff report page", () => {
  it("shows the table, the month picker and the CSV link", async () => {
    stub((url) =>
      url.includes("/api/rooms")
        ? { status: 200, body: { rooms: [{ id: 1, name: "Study 1", seats: 4, description: "", status: "open" }] } }
        : { status: 200, body: report },
    );
    renderPage(<StaffReportPage />);
    expect(await screen.findByTestId("report-row-1")).toHaveTextContent("Study 1");
    expect(screen.getByTestId("report-row-all")).toHaveTextContent("All rooms");
    expect(screen.getByTestId("report-row-1")).toHaveTextContent("2.3%");
    expect(screen.getByLabelText("Month")).toHaveValue("2026-03");
    expect(screen.getByRole("option", { name: "February 2026" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download CSV" })).toHaveAttribute(
      "href",
      "/api/staff/reports/monthly.csv?month=2026-03",
    );
  });

  it("shows an error state and retries", async () => {
    stub(() => ({ status: 500, body: { error: "Boom" } }));
    renderPage(<StaffReportPage />);
    expect(await screen.findByText("Boom")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Boom")).toBeInTheDocument();
  });

  it("loads another month when it is picked and names unknown rooms and empty days", async () => {
    const urls: string[] = [];
    const quiet = { ...stats, bookings: 0, shareUsed: 0, busiestWeekday: null, busiestHour: null };
    stub((url) => {
      urls.push(url);
      if (url.includes("/api/rooms")) return { status: 200, body: { rooms: [] } };
      if (url.includes("month=2026-02")) {
        return {
          status: 200,
          body: { ...report, month: "2026-02", all: { roomId: null, ...quiet }, rooms: [{ roomId: 8, ...quiet }] },
        };
      }
      return { status: 200, body: report };
    });
    renderPage(<StaffReportPage />);
    expect(await screen.findByTestId("report-row-1")).toHaveTextContent("Room 1");
    await userEvent.selectOptions(screen.getByLabelText("Month"), "2026-02");
    await waitFor(() => expect(urls.some((u) => u.includes("month=2026-02"))).toBe(true));
    expect(await screen.findByTestId("report-row-8")).toHaveTextContent("None");
    expect(screen.getByTestId("report-row-8")).toHaveTextContent("0%");
  });

  it("says so when there are no rooms to chart", async () => {
    stub((url) =>
      url.includes("/api/rooms")
        ? { status: 200, body: { rooms: [] } }
        : { status: 200, body: { ...report, rooms: [] } },
    );
    renderPage(<StaffReportPage />);
    expect(await screen.findByText("There are no rooms to report on yet.")).toBeInTheDocument();
  });
});

describe("staff audit page", () => {
  it("lists ids only", async () => {
    stub(() => ({
      status: 200,
      body: {
        entries: [{ id: 9, actorUserId: 2, action: "room.create", targetType: "room", targetId: 5, at: "2026-03-01T10:00:00Z" }],
      },
    }));
    renderPage(<StaffAuditPage />);
    expect(await screen.findByTestId("audit-9")).toHaveTextContent("room.create");
    expect(screen.getByTestId("audit-9")).toHaveTextContent("room #5");
  });

  it("shows an empty state", async () => {
    stub(() => ({ status: 200, body: { entries: [] } }));
    renderPage(<StaffAuditPage />);
    expect(await screen.findByText("Nothing logged yet")).toBeInTheDocument();
  });
});
