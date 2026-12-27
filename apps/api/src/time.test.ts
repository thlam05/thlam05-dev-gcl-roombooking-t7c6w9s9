import { describe, expect, it } from "vitest";
import { addDays, localDate, localMinutes, localParts, parseHHMM, startOfLocalDay, zonedToUtc } from "./time";

const LONDON = "Europe/London";

describe("time helpers", () => {
  it("reads wall-clock parts in the configured zone", () => {
    // 2026-07-01 is BST (UTC+1), a Wednesday.
    const p = localParts(new Date("2026-07-01T08:30:00Z"), LONDON);
    expect(p).toMatchObject({ year: 2026, month: 7, day: 1, hour: 9, minute: 30, weekday: 3 });
    expect(localDate(new Date("2026-07-01T23:30:00Z"), LONDON)).toBe("2026-07-02");
    expect(localMinutes(new Date("2026-01-05T09:15:00Z"), LONDON)).toBe(9 * 60 + 15);
  });

  it("defaults to APP_TIMEZONE, then Europe/London", () => {
    const prev = process.env.APP_TIMEZONE;
    process.env.APP_TIMEZONE = "Asia/Tokyo";
    expect(localParts(new Date("2026-01-01T00:00:00Z")).hour).toBe(9);
    delete process.env.APP_TIMEZONE;
    expect(localParts(new Date("2026-07-01T00:00:00Z")).hour).toBe(1);
    if (prev !== undefined) process.env.APP_TIMEZONE = prev;
  });

  it("converts local wall time to UTC across daylight saving", () => {
    expect(zonedToUtc("2026-01-05", 9 * 60, LONDON).toISOString()).toBe("2026-01-05T09:00:00.000Z");
    expect(zonedToUtc("2026-07-01", 9 * 60, LONDON).toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(zonedToUtc("2026-03-29", 9 * 60, LONDON).toISOString()).toBe("2026-03-29T08:00:00.000Z");
    expect(startOfLocalDay("2026-07-01", LONDON).toISOString()).toBe("2026-06-30T23:00:00.000Z");
  });

  it("does calendar arithmetic on dates", () => {
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("parses HH:MM", () => {
    expect(parseHHMM("09:30")).toBe(570);
    expect(() => parseHHMM("9am")).toThrow();
  });
});
