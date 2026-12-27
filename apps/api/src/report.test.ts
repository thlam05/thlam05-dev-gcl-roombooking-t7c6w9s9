import { describe, expect, it } from "vitest";
import { computeMonthlyReport, isMonth, monthsBetween, reportToCsv } from "./report";

const at = (iso: string) => new Date(`${iso}:00Z`);
const b = (roomId: number, start: string, end: string, status = "confirmed") => ({
  roomId,
  startsAt: at(start),
  endsAt: at(end),
  status,
});

// March 2026 starts on a Sunday: 22 weekdays (Mon-Fri), open 09:00-17:00, so 176 opening hours per room.
const hours = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opens: "09:00", closes: "17:00" }));

const report = computeMonthlyReport({
  month: "2026-03",
  roomIds: [1, 2],
  hours,
  timeZone: "UTC",
  bookings: [
    b(1, "2026-03-02T10:00", "2026-03-02T12:00"),
    b(1, "2026-03-09T10:00", "2026-03-09T11:00", "completed"),
    b(1, "2026-03-03T14:30", "2026-03-03T15:30"),
    b(1, "2026-03-04T10:00", "2026-03-04T11:00", "cancelled_member"),
    b(1, "2026-03-05T10:00", "2026-03-05T11:00", "cancelled_staff"),
    b(1, "2026-02-27T10:00", "2026-02-27T11:00"),
    b(1, "2026-04-01T00:00", "2026-04-01T01:00"),
    b(2, "2026-03-16T10:00", "2026-03-16T13:00"),
    b(2, "2026-03-20T10:00", "2026-03-20T11:00", "cancelled_member"),
  ],
  blocks: [
    { roomId: 1, startsAt: at("2026-03-06T08:00"), endsAt: at("2026-03-06T12:00") },
    { roomId: 1, startsAt: at("2026-03-06T10:00"), endsAt: at("2026-03-06T11:00") },
    { roomId: 1, startsAt: at("2026-03-07T00:00"), endsAt: at("2026-03-08T00:00") },
    { roomId: 1, startsAt: at("2026-02-27T00:00"), endsAt: at("2026-03-02T10:00") },
  ],
});

describe("computeMonthlyReport", () => {
  it("computes room 1 by hand", () => {
    expect(report.rooms[0]).toEqual({
      roomId: 1,
      bookings: 3,
      hoursBooked: 4,
      openingHours: 176,
      shareUsed: 0.0227,
      cancelledByMember: 1,
      cancelledByStaff: 1,
      // Fri 6th 09:00-12:00 (overlapping blocks merged) = 3h, weekend = 0h, Mon 2nd 09:00-10:00 = 1h
      blockedHours: 4,
      busiestWeekday: 1,
      busiestHour: 10,
    });
  });

  it("computes room 2 and breaks ties towards the earlier slot", () => {
    expect(report.rooms[1]).toMatchObject({
      bookings: 1,
      hoursBooked: 3,
      shareUsed: 0.017,
      cancelledByMember: 1,
      cancelledByStaff: 0,
      blockedHours: 0,
      busiestWeekday: 1,
      busiestHour: 10,
    });
  });

  it("sums all rooms", () => {
    expect(report.all).toEqual({
      roomId: null,
      bookings: 4,
      hoursBooked: 7,
      openingHours: 352,
      shareUsed: 0.0199,
      cancelledByMember: 2,
      cancelledByStaff: 1,
      blockedHours: 4,
      busiestWeekday: 1,
      busiestHour: 10,
    });
  });

  it("reports an empty month without busiest slots", () => {
    const empty = computeMonthlyReport({ month: "2026-03", roomIds: [1], hours, bookings: [], blocks: [], timeZone: "UTC" });
    expect(empty.all).toMatchObject({ bookings: 0, shareUsed: 0, busiestWeekday: null, busiestHour: null });
    const closed = computeMonthlyReport({ month: "2026-03", roomIds: [1], hours: [], bookings: [], blocks: [], timeZone: "UTC" });
    expect(closed.all.shareUsed).toBe(0);
  });

  it("reads the month on the local wall clock", () => {
    // 00:30 on 1 April in Europe/London (BST) is 23:30 on 31 March in UTC.
    const r = computeMonthlyReport({
      month: "2026-04",
      roomIds: [1],
      hours,
      bookings: [b(1, "2026-03-31T23:30", "2026-04-01T00:30")],
      blocks: [],
      timeZone: "Europe/London",
    });
    expect(r.all.bookings).toBe(1);
    expect(r.all.hoursBooked).toBe(1);
  });
});

describe("reportToCsv", () => {
  it("has one row per room plus the total, with ids and no names", () => {
    const lines = reportToCsv(report).trim().split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/^room_id,bookings,/);
    expect(lines[1]).toBe("all,4,7,352,0.0199,2,1,4,Monday,10");
    expect(lines[2]).toBe("1,3,4,176,0.0227,1,1,4,Monday,10");
  });
});

describe("month helpers", () => {
  it("validates and lists months", () => {
    expect(isMonth("2026-03")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth(undefined)).toBe(false);
    expect(monthsBetween("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
});
