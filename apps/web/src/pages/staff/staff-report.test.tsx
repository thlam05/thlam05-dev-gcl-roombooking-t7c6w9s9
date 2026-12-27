import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StaffAuditPage from "./StaffAuditPage";
import StaffReportPage from "./StaffReportPage";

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

  it("shows an error state", async () => {
    stub(() => ({ status: 500, body: { error: "Boom" } }));
    renderPage(<StaffReportPage />);
    expect(await screen.findByText("Boom")).toBeInTheDocument();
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
