import { getPool } from "@scaffold/db";

// Idempotent startup SQL, run before the server listens. It creates the tables (mirroring
// packages/db/src/schema.ts) and the one thing drizzle cannot express: the exclusion
// constraint that stops two confirmed bookings overlapping in a room. Back-to-back bookings
// are fine because tstzrange(starts_at, ends_at) is half-open.
const STATEMENTS = [
  `CREATE EXTENSION IF NOT EXISTS btree_gist`,
  `CREATE TABLE IF NOT EXISTS users (
    id serial PRIMARY KEY,
    name text,
    email text,
    password_hash text,
    role text NOT NULL DEFAULT 'member' CONSTRAINT users_role_check CHECK (role IN ('member', 'staff')),
    status text NOT NULL DEFAULT 'unconfirmed'
      CONSTRAINT users_status_check CHECK (status IN ('unconfirmed', 'active', 'closed', 'deleted')),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE users ALTER COLUMN name DROP NOT NULL`,
  `ALTER TABLE users ALTER COLUMN email DROP NOT NULL`,
  `ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id text PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS tokens (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind text NOT NULL CONSTRAINT tokens_kind_check CHECK (kind IN ('confirm', 'reset')),
    hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS rooms (
    id serial PRIMARY KEY,
    name text NOT NULL,
    seats integer NOT NULL,
    description text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'open' CONSTRAINT rooms_status_check CHECK (status IN ('open', 'closed'))
  )`,
  `CREATE TABLE IF NOT EXISTS opening_hours (
    weekday integer PRIMARY KEY CONSTRAINT opening_hours_weekday_check CHECK (weekday BETWEEN 0 AND 6),
    opens text NOT NULL,
    closes text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS blocks (
    id serial PRIMARY KEY,
    room_id integer NOT NULL REFERENCES rooms (id),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    reason text NOT NULL
      CONSTRAINT blocks_reason_check CHECK (reason IN ('Event', 'Cleaning', 'Repair', 'Library closed', 'Other')),
    status text NOT NULL DEFAULT 'active' CONSTRAINT blocks_status_check CHECK (status IN ('active', 'removed'))
  )`,
  `CREATE TABLE IF NOT EXISTS bookings (
    id serial PRIMARY KEY,
    room_id integer NOT NULL REFERENCES rooms (id),
    user_id integer REFERENCES users (id),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'confirmed'
      CONSTRAINT bookings_status_check
      CHECK (status IN ('confirmed', 'cancelled_member', 'cancelled_staff', 'completed')),
    cancel_reason text,
    created_by integer REFERENCES users (id)
  )`,
  `CREATE TABLE IF NOT EXISTS emails (
    id serial PRIMARY KEY,
    kind text NOT NULL,
    to_user_id integer REFERENCES users (id),
    to_address text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'queued' CONSTRAINT emails_status_check CHECK (status IN ('queued', 'sent', 'failed')),
    attempts integer NOT NULL DEFAULT 0,
    last_error text
  )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id serial PRIMARY KEY,
    actor_user_id integer,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id integer,
    at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key text PRIMARY KEY,
    value text NOT NULL
  )`,
  `DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
      ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
        EXCLUDE USING gist (room_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
        WHERE (status = 'confirmed');
    END IF;
  END $$`,
];

export async function bootstrap(): Promise<void> {
  const client = await getPool().connect();
  try {
    // One advisory lock so two instances starting together don't race on CREATE.
    await client.query("SELECT pg_advisory_lock(727001)");
    try {
      for (const sql of STATEMENTS) await client.query(sql);
    } finally {
      await client.query("SELECT pg_advisory_unlock(727001)");
    }
  } finally {
    client.release();
  }
}
