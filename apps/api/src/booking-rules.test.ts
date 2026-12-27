import { describe, expect, it } from "vitest";
import {
  BookingError,
  buildSlots,
  checkBooking,
  DEFAULT_SETTINGS,
  findAlternatives,
  type CheckInput,
} from "./booking-rules";
import { zonedToUtc } from "./time";

// London is on BST (UTC+1) in June, so local 10:00 is 09:00Z.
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
    return err instanceof BookingError ? err.code : "other";
  }
  return "ok";
};

describe("checkBooking", () => {
  it("accepts a valid booking", () => expect(codeOf(base())).toBe("ok"));

  it("rejects off-grid and out-of-range lengths", () => {
    expect(codeOf(base({ endsAt: at("2026-06-02", "10:15") }))).toBe("BAD_REQUEST");
    expect(codeOf(base({ endsAt: at("2026-06-02", "10:00") }))).toBe("BAD_REQUEST");
    expect(codeOf(base({ endsAt: at("2026-06-02", "12:30") }))).toBe("BAD_REQUEST");
    expect(codeOf(base({ startsAt: at("2026-06-02", "10:10"), endsAt: at("2026-06-02", "11:10") }))).toBe("BAD_REQUEST");
  });

  it("rejects the past and the far future", () => {
    expect(codeOf(base({ startsAt: at("2026-06-01", "09:00"), endsAt: at("2026-06-01", "10:00") }))).toBe("PAST");
    // The horizon is counted in local days: today (1 June) + 14 is the last bookable day.
    expect(codeOf(base({ startsAt: at("2026-06-15", "19:00"), endsAt: at("2026-06-15", "20:00") }))).toBe("ok");
    expect(codeOf(base({ startsAt: at("2026-06-16", "09:00"), endsAt: at("2026-06-16", "10:00") }))).toBe("TOO_FAR");
    expect(codeOf(base({ startsAt: at("2026-06-20", "10:00"), endsAt: at("2026-06-20", "11:00") }))).toBe("TOO_FAR");
  });

  it("rejects a closed room, closed day and out-of-hours times", () => {
    expect(codeOf(base({ roomOpen: false }))).toBe("ROOM_CLOSED");
    expect(codeOf(base({ hours: undefined }))).toBe("OUTSIDE_HOURS");
    expect(codeOf(base({ startsAt: at("2026-06-02", "08:30"), endsAt: at("2026-06-02", "09:30") }))).toBe("OUTSIDE_HOURS");
    expect(codeOf(base({ startsAt: at("2026-06-02", "19:30"), endsAt: at("2026-06-02", "20:30") }))).toBe("OUTSIDE_HOURS");
    expect(codeOf(base({ startsAt: at("2026-06-02", "19:00"), endsAt: at("2026-06-02", "20:00") }))).toBe("ok");
  });

  it("rejects blocked time", () => {
    const block = { startsAt: at("2026-06-02", "10:30"), endsAt: at("2026-06-02", "12:00") };
    expect(codeOf(base({ blocks: [block] }))).toBe("BLOCKED");
  });

  it("reports minutes left when over the daily limit", () => {
    try {
      checkBooking(base({ bookedMinutes: 90 }));
      expect.unreachable();
    } catch (err) {
      expect((err as BookingError).code).toBe("OVER_LIMIT");
      expect((err as BookingError).extra).toEqual({ minutesLeft: 30 });
    }
    expect(codeOf(base({ bookedMinutes: 60 }))).toBe("ok");
  });

  it("maps SLOT_TAKEN to 409 and the rest to 422", () => {
    expect(new BookingError("SLOT_TAKEN").status).toBe(409);
    expect(new BookingError("PAST").status).toBe(422);
  });
});

describe("findAlternatives", () => {
  const rooms = [
    { id: 1, name: "A", open: true },
    { id: 2, name: "B", open: true },
    { id: 3, name: "C", open: false },
  ];
  const request = { roomId: 1, startsAt: at("2026-06-02", "10:00"), endsAt: at("2026-06-02", "11:00") };

  it("offers other open rooms first, then shifted times, skipping busy ones", () => {
    const alts = findAlternatives({
      request,
      rooms,
      busy: [{ roomId: 1, startsAt: request.startsAt, endsAt: request.endsAt }],
      hours: { opens: "09:00", closes: "20:00" },
      stepMinutes: 30,
      now,
    });
    expect(alts[0]).toMatchObject({ roomId: 2, startsAt: request.startsAt.toISOString() });
    expect(alts.some((a) => a.roomId === 3)).toBe(false);
    expect(alts).toHaveLength(4);
    expect(alts.slice(1).every((a) => a.roomId === 1 && a.startsAt !== request.startsAt.toISOString())).toBe(true);
  });
});

describe("buildSlots", () => {
  const args = {
    date: "2026-06-02",
    hours: { opens: "09:00", closes: "11:00" },
    roomOpen: true,
    blocks: [{ startsAt: at("2026-06-02", "10:30"), endsAt: at("2026-06-02", "11:00") }],
    bookings: [
      { id: 7, mine: false, memberName: "Pat", startsAt: at("2026-06-02", "09:30"), endsAt: at("2026-06-02", "10:00") },
    ],
    stepMinutes: 30,
    zonedToUtc,
  };

  it("marks free, booked and closed slots and hides names from members", () => {
    const slots = buildSlots({ ...args, showNames: false });
    expect(slots.map((s) => s.state)).toEqual(["free", "booked", "free", "closed"]);
    expect(slots[1]).not.toHaveProperty("memberName");
    expect(slots[1]).not.toHaveProperty("bookingId");
  });

  it("shows names and ids to staff", () => {
    expect(buildSlots({ ...args, showNames: true })[1]).toMatchObject({ bookingId: 7, memberName: "Pat" });
  });

  it("is empty on a closed day", () => {
    expect(buildSlots({ ...args, hours: undefined, showNames: false })).toEqual([]);
  });
});
