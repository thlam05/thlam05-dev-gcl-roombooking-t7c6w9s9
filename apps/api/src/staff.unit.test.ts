import { describe, expect, it } from "vitest";
import { roomAcceptsBookings } from "./room-rules";
import { BadRequest, parseHours } from "./routes/staff";

describe("parseHours", () => {
  it("normalises times and accepts a partial week", () => {
    expect(parseHours([{ weekday: 1, opens: "9:00", closes: "17:30" }])).toEqual([
      { weekday: 1, opens: "09:00", closes: "17:30" },
    ]);
    expect(parseHours([])).toEqual([]);
  });

  it("rejects bad input", () => {
    expect(() => parseHours("x")).toThrow(BadRequest);
    expect(() => parseHours([{ weekday: 7, opens: "09:00", closes: "10:00" }])).toThrow(BadRequest);
    expect(() => parseHours([{ weekday: 1, opens: "nine", closes: "10:00" }])).toThrow(BadRequest);
    expect(() => parseHours([{ weekday: 1, opens: "10:00", closes: "09:00" }])).toThrow(BadRequest);
    expect(() =>
      parseHours([
        { weekday: 1, opens: "09:00", closes: "10:00" },
        { weekday: 1, opens: "11:00", closes: "12:00" },
      ]),
    ).toThrow(BadRequest);
  });
});

describe("roomAcceptsBookings", () => {
  it("is false for a closed room", () => {
    expect(roomAcceptsBookings({ status: "open" })).toBe(true);
    expect(roomAcceptsBookings({ status: "closed" })).toBe(false);
  });
});
