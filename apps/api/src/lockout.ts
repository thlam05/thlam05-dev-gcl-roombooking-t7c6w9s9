// Failed-login throttle: 5 failures per 15 minutes per email + IP. Held in memory, so it
// resets on restart and is per instance, which is enough to blunt password guessing.
export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60_000;

const failures = new Map<string, number[]>();

const keyOf = (email: string, ip: string) => `${email}|${ip}`;

function recent(key: string, now: number): number[] {
  const live = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (live.length) failures.set(key, live);
  else failures.delete(key);
  return live;
}

export function isLockedOut(email: string, ip: string, now = Date.now()): boolean {
  return recent(keyOf(email, ip), now).length >= MAX_FAILURES;
}

export function recordFailure(email: string, ip: string, now = Date.now()): void {
  const key = keyOf(email, ip);
  failures.set(key, [...recent(key, now), now]);
}

export function clearFailures(email: string, ip: string): void {
  failures.delete(keyOf(email, ip));
}

export function resetLockouts(): void {
  failures.clear();
}
