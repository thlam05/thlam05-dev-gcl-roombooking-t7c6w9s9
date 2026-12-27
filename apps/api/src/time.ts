import { config } from "./config";

// All day / opening-hours logic goes through here so the library's wall clock (APP_TIMEZONE,
// default Europe/London) is applied in one place. Instants are always stored in UTC.

export type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function localParts(instant: Date, timeZone = config.timezone()): LocalParts {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  });
  const get = Object.fromEntries(fmt.formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    year: Number(get.year),
    month: Number(get.month),
    day: Number(get.day),
    hour: Number(get.hour),
    minute: Number(get.minute),
    weekday: WEEKDAYS.indexOf(get.weekday as string),
  };
}

/** "YYYY-MM-DD" of the instant on the library's wall clock. */
export function localDate(instant: Date, timeZone = config.timezone()): string {
  const p = localParts(instant, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Minutes since local midnight. */
export function localMinutes(instant: Date, timeZone = config.timezone()): number {
  const p = localParts(instant, timeZone);
  return p.hour * 60 + p.minute;
}

export function parseHHMM(value: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) throw new Error(`Invalid time of day: ${value}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** The UTC instant at which the wall clock in `timeZone` reads `date` + `minutes`. */
export function zonedToUtc(date: string, minutes: number, timeZone = config.timezone()): Date {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const wanted = Date.UTC(y, mo - 1, d, 0, minutes);
  // Two passes settle the offset, including across a daylight-saving change.
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += wanted - shown;
  }
  return new Date(guess);
}

/** Start of the local day (midnight) as a UTC instant. */
export function startOfLocalDay(date: string, timeZone = config.timezone()): Date {
  return zonedToUtc(date, 0, timeZone);
}

/** The local date `days` after `date` (calendar arithmetic, DST-safe). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
