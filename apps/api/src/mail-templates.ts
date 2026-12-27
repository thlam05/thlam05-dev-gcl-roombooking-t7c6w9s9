import { config } from "./config";

export const EMAIL_KINDS = [
  "confirm_email",
  "password_reset",
  "booking_made",
  "booking_cancelled_member",
  "booking_cancelled_staff",
  "account_deleted",
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export type EmailData = Record<string, string | number | null | undefined>;
export type RenderedEmail = { subject: string; text: string };

const str = (data: EmailData, key: string) => String(data[key] ?? "");

function bookingLines(data: EmailData): string {
  const lines = [`Room: ${str(data, "roomName")}`, `Starts: ${str(data, "startsAt")}`, `Ends: ${str(data, "endsAt")}`];
  return lines.join("\n");
}

/** Pure: turns a stored kind + data into the message that is sent and shown in the test inbox. */
export function renderEmail(kind: EmailKind, data: EmailData): RenderedEmail {
  const base = config.appUrl();
  switch (kind) {
    case "confirm_email":
      return {
        subject: "Confirm your email address",
        text: `Welcome to GCL RoomBooking.\n\nConfirm your email address to activate your account:\n${base}/confirm?token=${encodeURIComponent(str(data, "token"))}\n`,
      };
    case "password_reset":
      return {
        subject: "Reset your password",
        text: `We received a request to reset your password.\n\nChoose a new password here:\n${base}/reset?token=${encodeURIComponent(str(data, "token"))}\n\nIf you did not ask for this, you can ignore this email.\n`,
      };
    case "booking_made":
      return {
        subject: "Your room booking is confirmed",
        text: `Your booking is confirmed.\n\n${bookingLines(data)}\n\nNeed to cancel? Use this link:\n${base}/my-bookings?cancel=${encodeURIComponent(str(data, "bookingId"))}\n`,
      };
    case "booking_cancelled_member":
      return {
        subject: "Your room booking was cancelled",
        text: `You cancelled this booking.\n\n${bookingLines(data)}\n`,
      };
    case "booking_cancelled_staff": {
      const reason = str(data, "reason");
      return {
        subject: "Your room booking was cancelled by staff",
        text: `Library staff cancelled this booking.\n\n${bookingLines(data)}\n${reason ? `\nReason: ${reason}\n` : ""}`,
      };
    }
    case "account_deleted":
      return {
        subject: "Your account has been deleted",
        text: "Your GCL RoomBooking account has been deleted and your personal details removed.\n",
      };
  }
}
