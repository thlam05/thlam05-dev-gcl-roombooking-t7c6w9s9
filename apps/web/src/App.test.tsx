import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/lib/auth";
import App from "./App";

type Reply = { status: number; body: unknown };

function stubApi(me: Reply) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const reply: Reply = url === "/api/auth/me" ? me : { status: 200, body: { status: "ok" } };
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { hook } = memoryLocation({ path });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AuthProvider>
            <Router hook={hook}>
              <App />
            </Router>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const member = { id: 1, name: "Demo Member", email: "member@demo.example", role: "member" };
const staff = { id: 3, name: "Demo Staff", email: "staff@demo.example", role: "staff" };

afterEach(() => vi.unstubAllGlobals());

describe("app shell", () => {
  it("shows the product name, never the scaffold name", async () => {
    stubApi({ status: 401, body: { error: "Sign in required" } });
    renderAt("/");
    expect((await screen.findAllByText("GCL RoomBooking")).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("Scaffold");
    expect(await screen.findByTestId("api-status")).toHaveTextContent("API: ok");
  });

  it("asks anonymous visitors to sign in on a member page and hides gated links", async () => {
    stubApi({ status: 401, body: { error: "Sign in required" } });
    renderAt("/my-bookings");
    expect(await screen.findByText("Sign in required")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Staff" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("user-menu")).not.toBeInTheDocument();
  });

  it("shows a member their page but keeps them out of staff pages", async () => {
    stubApi({ status: 200, body: { user: member } });
    const first = renderAt("/my-bookings");
    expect(await screen.findByText("No bookings yet")).toBeInTheDocument();
    expect(await screen.findByTestId("user-menu")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Staff" })).not.toBeInTheDocument();
    first.unmount();

    renderAt("/staff");
    expect(await screen.findByText("Staff only")).toBeInTheDocument();
  });

  it("lets staff into staff pages and shows the Staff link", async () => {
    stubApi({ status: 200, body: { user: staff } });
    renderAt("/staff");
    expect(await screen.findByText("Manage rooms, opening hours and blocks.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Staff" }).length).toBeGreaterThan(0));
  });

  it("reports a failed session check", async () => {
    stubApi({ status: 500, body: { error: "boom" } });
    renderAt("/staff");
    expect(await screen.findByText(/could not check your sign-in/i)).toBeInTheDocument();
  });

  it("renders a not-found message for unknown routes", async () => {
    stubApi({ status: 401, body: {} });
    renderAt("/nowhere");
    expect(await screen.findByText("Page not found.")).toBeInTheDocument();
  });
});
