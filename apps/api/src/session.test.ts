import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { requireMember, requireStaff, type SessionUser } from "./session";

function run(mw: typeof requireMember, user?: SessionUser) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const next = vi.fn() as unknown as NextFunction;
  mw({ user } as Request, { status } as unknown as Response, next);
  return { status, next };
}

const member: SessionUser = { id: 1, name: "M", email: "m@x.example", role: "member" };
const staff: SessionUser = { ...member, id: 2, role: "staff" };

describe("role middleware", () => {
  it("requireMember rejects anonymous and admits members and staff", () => {
    expect(run(requireMember).status).toHaveBeenCalledWith(401);
    expect(run(requireMember, member).next).toHaveBeenCalled();
    expect(run(requireMember, staff).next).toHaveBeenCalled();
  });

  it("requireStaff rejects anonymous (401) and members (403)", () => {
    expect(run(requireStaff).status).toHaveBeenCalledWith(401);
    expect(run(requireStaff, member).status).toHaveBeenCalledWith(403);
    expect(run(requireStaff, staff).next).toHaveBeenCalled();
  });
});
