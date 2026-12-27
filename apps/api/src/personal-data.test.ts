import * as schema from "@scaffold/db";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

// Widen to unknown first: the module namespace is a union of the specific table types, enums and
// functions, and a type predicate must be assignable to the element type it narrows.
const schemaValues: unknown[] = Object.values(schema as Record<string, unknown>);
const tables: PgTable[] = schemaValues.filter((value): value is PgTable => is(value, PgTable));

describe("personal data", () => {
  it("stores only name, email and password_hash as personal fields on a person", () => {
    const bookkeeping = new Set<string>(["id", "role", "status", "created_at"]);
    const personal = getTableConfig(schema.users)
      .columns.map((c) => c.name)
      .filter((name) => !bookkeeping.has(name))
      .sort();
    expect(personal).toEqual(["email", "name", "password_hash"]);
  });

  it("has no table holding contact or profile details", () => {
    expect(tables.length).toBeGreaterThan(0);
    const names = new Set<string>(tables.flatMap((t) => getTableConfig(t).columns.map((c) => c.name)));
    for (const banned of ["phone", "address", "birthdate", "date_of_birth", "avatar", "ip_address", "user_agent"]) {
      expect(names.has(banned), banned).toBe(false);
    }
  });
});
