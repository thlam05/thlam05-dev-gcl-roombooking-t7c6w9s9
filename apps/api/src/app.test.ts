import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";

describe("GET /api/health", () => {
  it("returns ok", async () => {
    const res = await request(createApp()).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});

describe("staff email API", () => {
  it("rejects anonymous callers", async () => {
    const res = await request(createApp()).get("/api/staff/emails");
    expect(res.status).toBe(401);
  });
});

describe("feature routers", () => {
  it("are mounted but empty, so unknown paths fall through to 404", async () => {
    for (const area of ["auth", "members", "blocks", "calendar", "reports", "mail"]) {
      const res = await request(createApp()).get(`/api/${area}/nothing`);
      expect(res.status).toBe(404);
    }
  });
});
