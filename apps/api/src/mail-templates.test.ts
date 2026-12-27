import { afterEach, describe, expect, it } from "vitest";
import { EMAIL_KINDS, renderEmail } from "./mail-templates";
import { backoffMs } from "./outbox";

afterEach(() => {
  delete process.env.APP_URL;
});

const booking = { bookingId: 7, roomName: "Quiet Room", startsAt: "10:00", endsAt: "11:00" };

describe("renderEmail", () => {
  it("renders every kind with a subject and body", () => {
    for (const kind of EMAIL_KINDS) {
      const { subject, text } = renderEmail(kind, { token: "t", ...booking });
      expect(subject.length).toBeGreaterThan(0);
      expect(text.length).toBeGreaterThan(0);
    }
  });

  it("puts the token link in confirm and reset emails", () => {
    process.env.APP_URL = "https://rooms.example.test/";
    expect(renderEmail("confirm_email", { token: "a b" }).text).toContain("https://rooms.example.test/confirm?token=a%20b");
    expect(renderEmail("password_reset", { token: "xyz" }).text).toContain("/reset?token=xyz");
  });

  it("includes a cancel link and the room in booking_made", () => {
    const { text } = renderEmail("booking_made", booking);
    expect(text).toContain("Quiet Room");
    expect(text).toContain("/my-bookings?cancel=7");
  });

  it("shows the staff cancellation reason only when given", () => {
    expect(renderEmail("booking_cancelled_staff", { ...booking, reason: "Repair" }).text).toContain("Reason: Repair");
    expect(renderEmail("booking_cancelled_staff", booking).text).not.toContain("Reason");
    expect(renderEmail("booking_cancelled_member", booking).text).toContain("You cancelled");
    expect(renderEmail("account_deleted", {}).subject).toMatch(/deleted/);
  });
});

describe("backoffMs", () => {
  it("doubles with each failed attempt", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
  });
});
