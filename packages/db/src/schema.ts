import { sql } from "drizzle-orm";
import {
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Enum-like columns are plain text guarded by CHECK constraints; the value lists are exported
// so the API and the web client share one source of truth.
export const USER_ROLES = ["member", "staff"] as const;
export const USER_STATUSES = ["unconfirmed", "active", "closed", "deleted"] as const;
export const TOKEN_KINDS = ["confirm", "reset"] as const;
export const ROOM_STATUSES = ["open", "closed"] as const;
export const BLOCK_REASONS = ["Event", "Cleaning", "Repair", "Library closed", "Other"] as const;
export const BLOCK_STATUSES = ["active", "removed"] as const;
export const BOOKING_STATUSES = ["confirmed", "cancelled_member", "cancelled_staff", "completed"] as const;
export const EMAIL_STATUSES = ["queued", "sent", "failed"] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

const inList = (column: string, values: readonly string[]) =>
  sql.raw(`${column} IN (${values.map((v) => `'${v}'`).join(", ")})`);

const tstz = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    // name, email and password_hash are nulled when an account is deleted.
    name: text("name"),
    email: text("email"),
    passwordHash: text("password_hash"),
    role: text("role").$type<UserRole>().notNull().default("member"),
    status: text("status").$type<UserStatus>().notNull().default("unconfirmed"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_email_key").on(t.email),
    check("users_role_check", inList("role", USER_ROLES)),
    check("users_status_check", inList("status", USER_STATUSES)),
  ],
);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: tstz("expires_at").notNull(),
  lastSeenAt: tstz("last_seen_at").notNull().defaultNow(),
});

export const tokens = pgTable(
  "tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<(typeof TOKEN_KINDS)[number]>().notNull(),
    hash: text("hash").notNull(),
    expiresAt: tstz("expires_at").notNull(),
    usedAt: tstz("used_at"),
  },
  () => [check("tokens_kind_check", inList("kind", TOKEN_KINDS))],
);

export const rooms = pgTable(
  "rooms",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    seats: integer("seats").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").$type<(typeof ROOM_STATUSES)[number]>().notNull().default("open"),
  },
  () => [check("rooms_status_check", inList("status", ROOM_STATUSES))],
);

// One row per weekday (0 = Sunday ... 6 = Saturday); a day with no row is closed.
// `opens` / `closes` are "HH:MM" wall-clock times in APP_TIMEZONE.
export const openingHours = pgTable(
  "opening_hours",
  {
    weekday: integer("weekday").notNull(),
    opens: text("opens").notNull(),
    closes: text("closes").notNull(),
  },
  (t) => [primaryKey({ columns: [t.weekday] }), check("opening_hours_weekday_check", sql`weekday BETWEEN 0 AND 6`)],
);

export const blocks = pgTable(
  "blocks",
  {
    id: serial("id").primaryKey(),
    roomId: integer("room_id")
      .notNull()
      .references(() => rooms.id),
    startsAt: tstz("starts_at").notNull(),
    endsAt: tstz("ends_at").notNull(),
    reason: text("reason").$type<(typeof BLOCK_REASONS)[number]>().notNull(),
    status: text("status").$type<(typeof BLOCK_STATUSES)[number]>().notNull().default("active"),
  },
  () => [
    check("blocks_reason_check", inList("reason", BLOCK_REASONS)),
    check("blocks_status_check", inList("status", BLOCK_STATUSES)),
  ],
);

// The exclusion constraint that stops two confirmed bookings overlapping in a room is created
// by bootstrap.ts (drizzle cannot express EXCLUDE USING gist).
export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    roomId: integer("room_id")
      .notNull()
      .references(() => rooms.id),
    userId: integer("user_id").references(() => users.id),
    startsAt: tstz("starts_at").notNull(),
    endsAt: tstz("ends_at").notNull(),
    status: text("status").$type<BookingStatus>().notNull().default("confirmed"),
    cancelReason: text("cancel_reason"),
    createdBy: integer("created_by").references(() => users.id),
  },
  () => [check("bookings_status_check", inList("status", BOOKING_STATUSES))],
);

export const emails = pgTable(
  "emails",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(),
    toUserId: integer("to_user_id").references(() => users.id),
    toAddress: text("to_address").notNull(),
    payload: jsonb("payload").notNull().default({}),
    status: text("status").$type<(typeof EMAIL_STATUSES)[number]>().notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  () => [check("emails_status_check", inList("status", EMAIL_STATUSES))],
);

// Ids only: never names, addresses or free text.
export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  actorUserId: integer("actor_user_id"),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: integer("target_id"),
  at: tstz("at").notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
