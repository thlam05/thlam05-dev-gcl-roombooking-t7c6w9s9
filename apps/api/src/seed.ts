import { db, openingHours, rooms, settings, users } from "@scaffold/db";
import { config } from "./config";
import { logger } from "./logger";
import { hashPassword } from "./password";

const DEMO_ACCOUNTS = [
  { name: "Demo Member", email: "member@demo.example", role: "member" },
  { name: "Demo Member Two", email: "member-2@demo.example", role: "member" },
  { name: "Demo Staff", email: "staff@demo.example", role: "staff" },
] as const;

const ROOMS = [
  { name: "Quiet Study 1", seats: 2, description: "Silent study room for one or two people." },
  { name: "Quiet Study 2", seats: 2, description: "Silent study room for one or two people." },
  { name: "Group Room A", seats: 4, description: "Table and whiteboard for small groups." },
  { name: "Group Room B", seats: 6, description: "Table, whiteboard and a display screen." },
  { name: "Workshop Room", seats: 10, description: "Flexible space for workshops and clubs." },
  { name: "Meeting Room", seats: 8, description: "Boardroom-style meeting room with a display." },
];

const DEFAULT_SETTINGS = [
  { key: "booking_horizon_days", value: "14" },
  { key: "max_minutes_per_day", value: "120" },
  { key: "booking_step_minutes", value: "30" },
];

/** Idempotent: safe to run on every startup and from `npm run seed`. */
export async function seed(): Promise<void> {
  const password = config.passwordSeed();
  if (password) {
    const passwordHash = await hashPassword(password);
    await db
      .insert(users)
      .values(DEMO_ACCOUNTS.map((a) => ({ ...a, passwordHash, status: "active" as const })))
      .onConflictDoNothing({ target: users.email });
  } else {
    logger.warn("PASSWORD_SEED is not set: demo accounts were not seeded");
  }

  const [existing] = await db.select({ id: rooms.id }).from(rooms).limit(1);
  if (!existing) await db.insert(rooms).values(ROOMS);

  // Monday (1) to Saturday (6), 09:00-18:00; Sunday is closed.
  await db
    .insert(openingHours)
    .values([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "18:00" })))
    .onConflictDoNothing();
  await db.insert(settings).values(DEFAULT_SETTINGS).onConflictDoNothing();
}
