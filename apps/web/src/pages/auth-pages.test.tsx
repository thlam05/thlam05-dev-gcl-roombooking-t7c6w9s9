import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/lib/auth";
import App from "@/App";

type Handler = (init: RequestInit | undefined) => { status: number; body: unknown };

function stubApi(routes: Record<string, Handler>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const handler = routes[key];
    const reply = handler ? handler(init) : { status: 404, body: { error: { code: "NOT_FOUND", message: "nope" } } };
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const good = "z".repeat(14);

const anonymous: Record<string, Handler> = {
  "GET /api/auth/me": () => ({ status: 401, body: { error: { code: "UNAUTHENTICATED", message: "Sign in required" } } }),
  "GET /api/health": () => ({ status: 200, body: { status: "ok" } }),
};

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

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("sign-up page", () => {
  it("labels every field and shows the check-your-email state", async () => {
    const fetchMock = stubApi({ ...anonymous, "POST /api/auth/signup": () => ({ status: 201, body: { ok: true } }) });
    renderAt("/signup");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Sam Reader");
    await user.type(screen.getByLabelText("Email"), "sam@x.example");
    await user.type(screen.getByLabelText("Password"), good);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Check your email")).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      name: "Sam Reader",
      email: "sam@x.example",
      password: good,
    });
  });

  it("shows the API's message when the email is taken", async () => {
    stubApi({
      ...anonymous,
      "POST /api/auth/signup": () => ({
        status: 409,
        body: { error: { code: "EMAIL_TAKEN", message: "An account with this email already exists." } },
      }),
    });
    renderAt("/signup");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Sam");
    await user.type(screen.getByLabelText("Email"), "sam@x.example");
    await user.type(screen.getByLabelText("Password"), good);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
  });
});

describe("confirm page", () => {
  it("posts the token from the link and offers sign in", async () => {
    window.history.replaceState(null, "", "/confirm?token=abc123");
    const fetchMock = stubApi({ ...anonymous, "POST /api/auth/confirm": () => ({ status: 200, body: { ok: true } }) });
    renderAt("/confirm");
    expect(await screen.findByText("Email confirmed")).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/auth/confirm");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ token: "abc123" });
  });

  it("reports an expired link", async () => {
    window.history.replaceState(null, "", "/confirm?token=old");
    stubApi({
      ...anonymous,
      "POST /api/auth/confirm": () => ({
        status: 400,
        body: { error: { code: "INVALID_TOKEN", message: "This link is invalid or has expired." } },
      }),
    });
    renderAt("/confirm");
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
  });
});

describe("login page", () => {
  it("shows the lock-out message", async () => {
    stubApi({
      ...anonymous,
      "POST /api/auth/login": () => ({
        status: 429,
        body: { error: { code: "TOO_MANY_ATTEMPTS", message: "Too many failed sign-in attempts. Try again in 15 minutes." } },
      }),
    });
    renderAt("/login");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "sam@x.example");
    await user.type(screen.getByLabelText("Password"), good);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many failed");
  });

  it("signs in and returns to the home page", async () => {
    const member = { id: 1, name: "Sam", email: "sam@x.example", role: "member" };
    let signedIn = false;
    stubApi({
      "GET /api/health": () => ({ status: 200, body: { status: "ok" } }),
      "GET /api/auth/me": () =>
        signedIn
          ? { status: 200, body: { user: member } }
          : { status: 401, body: { error: { code: "UNAUTHENTICATED", message: "Sign in required" } } },
      "POST /api/auth/login": () => {
        signedIn = true;
        return { status: 200, body: { user: member } };
      },
    });
    renderAt("/login");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "sam@x.example");
    await user.type(screen.getByLabelText("Password"), good);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("user-menu")).toBeInTheDocument());
    expect(await screen.findByTestId("api-status")).toBeInTheDocument();
  });
});

describe("reset page", () => {
  it("requests a link without revealing whether the account exists", async () => {
    stubApi({ ...anonymous, "POST /api/auth/reset-request": () => ({ status: 200, body: { ok: true } }) });
    renderAt("/reset");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "who@x.example");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText(/if an account exists/i)).toBeInTheDocument();
  });

  it("sets a new password from the emailed link", async () => {
    window.history.replaceState(null, "", "/reset?token=tok");
    const fetchMock = stubApi({ ...anonymous, "POST /api/auth/reset": () => ({ status: 200, body: { ok: true } }) });
    renderAt("/reset");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("New password"), good);
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Password changed")).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/auth/reset");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ token: "tok", password: good });
  });
});

describe("staff member management", () => {
  it("lists members and closes one", async () => {
    const staff = { id: 3, name: "Demo Staff", email: "staff@demo.example", role: "staff" };
    let status = "active";
    const fetchMock = stubApi({
      "GET /api/auth/me": () => ({ status: 200, body: { user: staff } }),
      "GET /api/staff/members": () => ({
        status: 200,
        body: {
          members: [{ id: 7, name: "Pat Member", email: "pat@x.example", status, createdAt: "2026-01-05T10:00:00Z" }],
        },
      }),
      "GET /api/staff/staff-accounts": () => ({
        status: 200,
        body: { staff: [{ id: 3, name: "Demo Staff", email: "staff@demo.example" }] },
      }),
      "PATCH /api/staff/members/7": () => {
        status = "closed";
        return { status: 200, body: { ok: true } };
      },
    });
    renderAt("/staff/members");
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Members" });
    const row = within(within(list).getByRole("listitem"));
    expect(row.getByText("Pat Member", { selector: "p" })).toBeInTheDocument();
    expect(row.getByText("pat@x.example")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close Pat Member" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reopen Pat Member" })).toBeInTheDocument());
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ status: "closed" });
  });
});
