import { site } from "@/config/site";

// The library's wall clock; slots arrive as UTC instants.
const TIME_ZONE = "Europe/London";

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat(site.locale, { timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(value));
}

export function formatSlotRange(start: string, end: string): string {
  return `${formatTime(start)} to ${formatTime(end)}`;
}

export function formatBookingDay(value: string): string {
  return new Intl.DateTimeFormat(site.locale, { dateStyle: "full", timeZone: TIME_ZONE }).format(new Date(value));
}

/** Today as YYYY-MM-DD on the library's wall clock. */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}
