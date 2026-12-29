import type { NextFunction, Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  BookingError,
  buildSlots,
  checkBooking,
  DEFAULT_SETTINGS,
  findAlternatives,
  type CheckInput,
} from "./booking-rules";
import { config } from "./config";
import { errorHandler, HttpError, parseBody, parseId } from "./errors";
import { clearFailures, isLockedOut, MAX_FAILURES, recordFailure, resetLockouts, WINDOW_MS } from "./lockout";
import { renderEmail } from "./mail-templates";
import { enqueueEmail, processOutbox, smtpFromEnv, startOutboxWorker } from "./outbox";
import { verifyPassword } from "./password";
import { computeMonthlyReport, currentMonth, isMonth, monthsBetween, reportToCsv } from "./report";
import { destroySession, loadSession, SESSION_COOKIE } from "./session";
import { addDays, parseHHMM, zonedToUtc } from "./time";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("config defaults and overrides", () => {
  it("falls back for a zero or negative idle timeout", () => {
    process.env.SESSION_IDLE_MINUTES = "0";
    expect(config.sessionIdleMinutes()).toBe(30);
    process.env.SESSION_IDLE_MINUTES = "-4";
    expect(config.sessionIdleMinutes()).toBe(30);
  });

  it("reads set values", () => {
    process.env.APP_TIMEZONE = "Asia/Tokyo";
    process.env.PASSWORD_SEED = "seed-value";
    process.env.SMTP_URL = "smtp://mail.invalid:25";
    process.env.MAIL_FROM = "rooms@example.test";
    expect(config.timezone()).toBe("Asia/Tokyo");
    expect(config.passwordSeed()).toBe("seed-value");
    expect(config.smtpUrl()).toBe("smtp://mail.invalid:25");
    expect(config.mailFrom()).toBe("rooms@example.test");
    expect(config.sessionMaxHours).toBe(12);
  });

  it("is not production unless NODE_ENV says so", () => {
    process.env.NODE_ENV = "development";
    expect(config.isProduction()).toBe(false);
  });

  it("defaults the app url and trims trailing slashes", () => {
    delete process.env.APP_URL;
    expect(config.appUrl()).toBe("http://localhost:5000");
    process.env.APP_URL = "https://rooms.example.test///";
    expect(config.appUrl()).toBe("https://rooms.example.test");
  });
});

describe("error helpers", () => {
  function respond(err: unknown, req: unknown = {}) {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    errorHandler(err, req as Request, { status } as unknown as Response, vi.fn() as unknown as NextFunction);
    return { status, json };
  }

  it("sends an HttpError as its own status and code", () => {
    const { status, json } = respond(new HttpError(404, "NOT_FOUND", "Gone"));
    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({ error: { code: "NOT_FOUND", message: "Gone" } });
  });

  it("turns a client-error status from a library into a generic 400-class reply", () => {
    const { status, json } = respond(Object.assign(new Error("bad json"), { status: 413 }));
    expect(status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith({ error: { code: "BAD_REQUEST", message: "The request could not be read." } });
  });

  it("hides everything else behind a 500 and logs only the error type", () => {
    const error = vi.fn();
    const { status, json } = respond(new TypeError("secret detail"), { log: { error } });
    expect(status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(json.mock.calls)).not.toContain("secret detail");
    expect(error).toHaveBeenCalledWith({ err: { type: "TypeError" } }, "request failed");
  });

  it("copes with a non-error value, a server-range status and no logger", () => {
    expect(respond("plain string").status).toHaveBeenCalledWith(500);
    expect(respond({ status: 502 }).status).toHaveBeenCalledWith(500);
    expect(respond({ status: "400" }).status).toHaveBeenCalledWith(500);
  });

  it("names the body when a whole-body schema fails", () => {
    expect(() => parseBody(z.object({ a: z.string() }), "nope")).toThrow(/body/);
  });

  it("rejects fractional, negative and missing ids", () => {
    expect(() => parseId(1.5)).toThrow(HttpError);
    expect(() => parseId("-2")).toThrow(HttpError);
    expect(() => parseId(undefined)).toThrow(HttpError);
  });
});

describe("lockout windows and defaults", () => {
  beforeEach(resetLockouts);

  it("only counts failures still inside the window", () => {
    const t0 = 5_000_000;
    for (let i = 0; i < MAX_FAILURES - 1; i++) recordFailure("a@x.example", "1.1.1.1", t0);
    recordFailure("a@x.example", "1.1.1.1", t0 + WINDOW_MS - 1);
    expect(isLockedOut("a@x.example", "1.1.1.1", t0 + WINDOW_MS - 1)).toBe(true);
    // The first four have aged out, the last one has not.
    expect(isLockedOut("a@x.example", "1.1.1.1", t0 + WINDOW_MS + 10)).toBe(false);
    recordFailure("a@x.example", "1.1.1.1", t0 + WINDOW_MS + 10);
    expect(isLockedOut("a@x.example", "1.1.1.1", t0 + WINDOW_MS + 10)).toBe(false);
  });

  it("uses the real clock when none is given", () => {
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure("c@x.example", "3.3.3.3");
    expect(isLockedOut("c@x.example", "3.3.3.3")).toBe(true);
    clearFailures("c@x.example", "3.3.3.3");
    expect(isLockedOut("c@x.example", "3.3.3.3")).toBe(false);
  });
});

describe("email templates with missing data", () => {
  it("renders empty values rather than the word undefined", () => {
    expect(renderEmail("confirm_email", {}).text).toContain("/confirm?token=\n");
    const text = renderEmail("booking_made", { roomName: null, startsAt: undefined }).text;
    expect(text).toContain("Room: \n");
    expect(text).not.toContain("undefined");
    expect(text).not.toContain("null");
  });
});

describe("password and time edge cases", () => {
  it("rejects stored values with a missing part", async () => {
    expect(await verifyPassword("x", "scrypt$aa$")).toBe(false);
    expect(await verifyPassword("x", "scrypt$$bb")).toBe(false);
    expect(await verifyPassword("x", "bcrypt$aa$bb")).toBe(false);
  });

  it("parses a single-digit hour and rolls dates over months", () => {
    expect(parseHHMM("9:05")).toBe(545);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(zonedToUtc("2026-01-05", 0, "UTC").toISOString()).toBe("2026-01-05T00:00:00.000Z");
  });
});

describe("outbox without a database", () => {
  it("does nothing when no transport is configured", async () => {
    expect(await processOutbox(null)).toEqual({ sent: 0, failed: 0 });
  });

  it("refuses to queue an email with nowhere to go", async () => {
    await expect(enqueueEmail("account_deleted", {})).rejects.toThrow(/no address/);
  });

  it("builds the SMTP transport only when SMTP_URL is set, and reuses it", () => {
    delete process.env.SMTP_URL;
    expect(smtpFromEnv()).toBeNull();
    process.env.SMTP_URL = "smtp://mail.invalid:2525";
    const first = smtpFromEnv();
    expect(first).not.toBeNull();
    expect(smtpFromEnv()).toBe(first);
    delete process.env.SMTP_URL;
    expect(smtpFromEnv()).toBeNull();
  });

  it("starts and stops the retry worker", () => {
    const stop = startOutboxWorker(60_000);
    expect(typeof stop).toBe("function");
    stop();
  });
});

describe("session helpers without a database", () => {
  const next = () => vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;

  it("loadSession passes through when there is no usable cookie", async () => {
    for (const req of [{}, { cookies: {} }, { cookies: { [SESSION_COOKIE]: "" } }, { cookies: { [SESSION_COOKIE]: 5 } }]) {
      const n = next();
      await loadSession(req as unknown as Request, {} as Response, n);
      expect(n).toHaveBeenCalledWith();
    }
  });

  it("destroySession clears the cookie even without a session id", async () => {
    const clearCookie = vi.fn();
    await destroySession({ clearCookie } as unknown as Response, undefined);
    expect(clearCookie).toHaveBeenCalledWith(SESSION_COOKIE, expect.objectContaining({ httpOnly: true }));
  });
});

describe("booking rules edge cases", () => {
  const now = new Date("2026-06-01T08:00:00Z");
  const at = (date: string, hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return zonedToUtc(date, h! * 60 + m!);
  };
  const base = (over: Partial<CheckInput> = {}): CheckInput => ({
    startsAt: at("2026-06-02", "10:00"),
    endsAt: at("2026-06-02", "11:00"),
    now,
    roomOpen: true,
    hours: { opens: "09:00", closes: "20:00" },
    blocks: [],
    bookedMinutes: 0,
    settings: DEFAULT_SETTINGS,
    ...over,
  });
  const codeOf = (input: CheckInput) => {
    try {
      checkBooking(input);
    } catch (err) {
      return (err as BookingError).code;
    }
    return "ok";
  };

  it("rejects unreadable dates, stray seconds and lengths off a coarser grid", () => {
    expect(codeOf(base({ startsAt: new Date("nope") }))).toBe("BAD_REQUEST");
    expect(codeOf(base({ endsAt: new Date("nope") }))).toBe("BAD_REQUEST");
    expect(codeOf(base({ startsAt: new Date(at("2026-06-02", "10:00").getTime() + 5_000) }))).toBe("BAD_REQUEST");
    const hourly = { ...DEFAULT_SETTINGS, stepMinutes: 60 };
    expect(codeOf(base({ settings: hourly, endsAt: at("2026-06-02", "11:30") }))).toBe("BAD_REQUEST");
    expect(codeOf(base({ settings: hourly }))).toBe("ok");
  });

  it("rejects a booking that runs past midnight", () => {
    expect(codeOf(base({ startsAt: at("2026-06-02", "23:30"), endsAt: at("2026-06-03", "00:30") }))).toBe("OUTSIDE_HOURS");
  });

  it("takes the default message and a custom one", () => {
    expect(new BookingError("PAST").message).toMatch(/passed/);
    expect(new BookingError("PAST", "Custom").message).toBe("Custom");
    expect(new BookingError("PAST").extra).toEqual({});
  });

  it("offers no alternatives on a closed day or when the room is closed", () => {
    const request = { roomId: 1, startsAt: at("2026-06-02", "10:00"), endsAt: at("2026-06-02", "11:00") };
    const args = {
      request,
      rooms: [{ id: 1, name: "A", open: false }],
      busy: [],
      hours: { opens: "09:00", closes: "20:00" },
      stepMinutes: 30,
      now,
    };
    expect(findAlternatives({ ...args, hours: undefined })).toEqual([]);
    expect(findAlternatives(args)).toEqual([]);
    expect(findAlternatives({ ...args, rooms: [] })).toEqual([]);
  });

  it("skips shifted times in the past, outside hours or on another day, and honours the limit", () => {
    const request = { roomId: 1, startsAt: at("2026-06-02", "09:00"), endsAt: at("2026-06-02", "10:00") };
    const args = {
      request,
      rooms: [{ id: 1, name: "A", open: true }],
      busy: [],
      hours: { opens: "09:00", closes: "11:00" },
      stepMinutes: 30,
      now: at("2026-06-02", "08:00"),
    };
    // Only 09:30 and 10:00 fit between 09:00 and 11:00 for a one hour stay, and 09:30 + 60 is fine.
    const alts = findAlternatives(args);
    expect(alts.map((a) => a.startsAt)).toEqual([at("2026-06-02", "09:30").toISOString(), at("2026-06-02", "10:00").toISOString()]);
    expect(findAlternatives({ ...args, limit: 1 })).toHaveLength(1);
    expect(findAlternatives({ ...args, now: at("2026-06-02", "09:45") })).toHaveLength(1);
  });

  it("closes every slot of a closed room and shows a member only their own booking id", () => {
    const common = {
      date: "2026-06-02",
      hours: { opens: "09:00", closes: "10:30" },
      blocks: [],
      stepMinutes: 30,
      zonedToUtc,
      showNames: false,
    };
    const closed = buildSlots({ ...common, roomOpen: false, bookings: [] });
    expect(closed.map((s) => s.state)).toEqual(["closed", "closed", "closed"]);

    const bookings = [
      { id: 1, mine: true, startsAt: at("2026-06-02", "09:00"), endsAt: at("2026-06-02", "09:30") },
      { id: 2, mine: false, memberName: "Pat", startsAt: at("2026-06-02", "09:30"), endsAt: at("2026-06-02", "10:00") },
    ];
    const slots = buildSlots({ ...common, roomOpen: true, bookings });
    expect(slots[0]).toMatchObject({ state: "booked", bookingId: 1 });
    expect(slots[1]).toEqual(expect.objectContaining({ state: "booked" }));
    expect(slots[1]).not.toHaveProperty("bookingId");

    const staffView = buildSlots({
      ...common,
      showNames: true,
      roomOpen: true,
      bookings: [{ id: 3, mine: false, startsAt: at("2026-06-02", "09:00"), endsAt: at("2026-06-02", "09:30") }],
    });
    expect(staffView[0]).toMatchObject({ bookingId: 3 });
    expect(staffView[0]).not.toHaveProperty("memberName");
  });
});

describe("report edge cases", () => {
  it("uses the configured zone when none is passed and handles months with no data", () => {
    process.env.APP_TIMEZONE = "UTC";
    const empty = computeMonthlyReport({ month: "2026-02", roomIds: [], hours: [], bookings: [], blocks: [] });
    expect(empty.rooms).toEqual([]);
    expect(empty.all).toMatchObject({ bookings: 0, openingHours: 0, shareUsed: 0 });
  });

  it("writes blank busiest columns for an empty month", () => {
    const empty = computeMonthlyReport({ month: "2026-02", roomIds: [4], hours: [], bookings: [], blocks: [], timeZone: "UTC" });
    const lines = reportToCsv(empty).trim().split("\n");
    expect(lines[1]).toBe("all,0,0,0,0,0,0,0,,");
    expect(lines[2]).toBe("4,0,0,0,0,0,0,0,,");
  });

  it("rolls a December month into the next year and reads the current month", () => {
    expect(monthsBetween("2026-12", "2027-01")).toEqual(["2026-12", "2027-01"]);
    expect(monthsBetween("2026-05", "2026-05")).toEqual(["2026-05"]);
    expect(monthsBetween("2026-06", "2026-05")).toEqual([]);
    expect(currentMonth(new Date("2026-12-31T23:30:00Z"))).toMatch(/^\d{4}-\d{2}$/);
    expect(currentMonth()).toMatch(/^\d{4}-\d{2}$/);
    expect(isMonth("2026-00")).toBe(false);
    expect(isMonth(202603)).toBe(false);
  });

  it("counts a December report's bookings in the right year", () => {
    const r = computeMonthlyReport({
      month: "2026-12",
      roomIds: [1],
      hours: [{ weekday: 4, opens: "09:00", closes: "17:00" }],
      bookings: [{ roomId: 1, startsAt: new Date("2026-12-31T10:00:00Z"), endsAt: new Date("2026-12-31T11:00:00Z"), status: "completed" }],
      blocks: [],
      timeZone: "UTC",
    });
    expect(r.all.bookings).toBe(1);
    expect(r.all.busiestWeekday).toBe(4);
  });
});
