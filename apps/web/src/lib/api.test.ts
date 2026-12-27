import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, request } from "./api";

function stub(status: number, body: string) {
  const fn = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("returns the signed-in user", async () => {
    stub(200, JSON.stringify({ user: { id: 1, name: "A", email: "a@x.example", role: "member" } }));
    expect((await api.me())?.role).toBe("member");
  });

  it("treats 401 as signed out and surfaces other failures", async () => {
    stub(401, JSON.stringify({ error: "Sign in required" }));
    expect(await api.me()).toBeNull();
    stub(500, "plain failure");
    await expect(api.me()).rejects.toMatchObject({ status: 500, message: "plain failure" });
  });

  it("uses the API's error message when it sends one", async () => {
    stub(403, JSON.stringify({ error: "Staff only" }));
    await expect(api.signOut()).rejects.toBeInstanceOf(ApiError);
    await expect(api.signOut()).rejects.toThrow("Staff only");
  });

  it("posts sign-out with the session cookie", async () => {
    const fn = stub(200, JSON.stringify({ ok: true }));
    await api.signOut();
    expect(fn).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST", credentials: "same-origin" }));
  });

  it("sends JSON bodies", async () => {
    const fn = stub(200, "{}");
    await request("/api/x", { method: "POST", body: { a: 1 } });
    expect(fn).toHaveBeenCalledWith(
      "/api/x",
      expect.objectContaining({ body: '{"a":1}', headers: { "Content-Type": "application/json" } }),
    );
  });
});
