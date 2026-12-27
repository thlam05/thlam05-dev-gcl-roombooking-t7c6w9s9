import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TestInboxPage from "./TestInboxPage";

const email = (over: object) => ({
  id: 1,
  kind: "confirm_email",
  to: "a@example.test",
  status: "sent",
  attempts: 1,
  lastError: null,
  subject: "Confirm your email address",
  text: "link",
  ...over,
});

function renderPage(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TestInboxPage />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("TestInboxPage", () => {
  it("shows an empty state", async () => {
    renderPage(200, { emails: [], failedCount: 0, maxAttempts: 5 });
    expect(await screen.findByText("No emails yet")).toBeInTheDocument();
  });

  it("lists emails without a banner when none failed", async () => {
    renderPage(200, { emails: [email({})], failedCount: 0, maxAttempts: 5 });
    expect(await screen.findByText("Confirm your email address")).toBeInTheDocument();
    expect(screen.queryByTestId("failed-banner")).not.toBeInTheDocument();
  });

  it("warns about emails that failed 5 times", async () => {
    renderPage(200, {
      emails: [email({ id: 2, status: "failed", attempts: 5 })],
      failedCount: 1,
      maxAttempts: 5,
    });
    expect(await screen.findByTestId("failed-banner")).toHaveTextContent("1 email failed after 5 attempts");
  });

  it("reports a load error", async () => {
    renderPage(403, { error: "Staff only" });
    expect(await screen.findByText("Staff only")).toBeInTheDocument();
  });
});
