// The email interface the account flows call. C3 (GRT-4) replaces the fake below with the real
// queue behind the same signature; callers do not change.
export type EmailKind = "confirm_email" | "password_reset" | "account_deleted" | "booking_cancelled_staff";

export type EmailTarget = {
  userId?: number;
  address?: string;
  data?: Record<string, unknown>;
};

export type EmailSender = (kind: EmailKind, target: EmailTarget) => Promise<void>;

export type FakeEmail = { kind: EmailKind; target: EmailTarget };

/** Everything the fake accepted, newest last. Tests read and clear it. */
export const outbox: FakeEmail[] = [];

const fakeSender: EmailSender = async (kind, target) => {
  outbox.push({ kind, target });
};

let sender: EmailSender = fakeSender;

export function setEmailSender(next: EmailSender | null): void {
  sender = next ?? fakeSender;
}

export function enqueueEmail(kind: EmailKind, target: EmailTarget): Promise<void> {
  return sender(kind, target);
}
