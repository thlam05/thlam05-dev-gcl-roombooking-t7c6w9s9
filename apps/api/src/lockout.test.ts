import { beforeEach, describe, expect, it } from "vitest";
import { clearFailures, isLockedOut, MAX_FAILURES, recordFailure, resetLockouts, WINDOW_MS } from "./lockout";

const t0 = 1_000_000;

describe("login lockout", () => {
  beforeEach(resetLockouts);

  it("locks after five failures for the same email and IP only", () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++) recordFailure("a@x.example", "1.1.1.1", t0);
    expect(isLockedOut("a@x.example", "1.1.1.1", t0)).toBe(false);
    recordFailure("a@x.example", "1.1.1.1", t0);
    expect(isLockedOut("a@x.example", "1.1.1.1", t0)).toBe(true);
    expect(isLockedOut("a@x.example", "2.2.2.2", t0)).toBe(false);
    expect(isLockedOut("b@x.example", "1.1.1.1", t0)).toBe(false);
  });

  it("forgets failures after the 15 minute window", () => {
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure("a@x.example", "1.1.1.1", t0);
    expect(isLockedOut("a@x.example", "1.1.1.1", t0 + WINDOW_MS - 1)).toBe(true);
    expect(isLockedOut("a@x.example", "1.1.1.1", t0 + WINDOW_MS)).toBe(false);
  });

  it("clears on success", () => {
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure("a@x.example", "1.1.1.1", t0);
    clearFailures("a@x.example", "1.1.1.1");
    expect(isLockedOut("a@x.example", "1.1.1.1", t0)).toBe(false);
  });
});
