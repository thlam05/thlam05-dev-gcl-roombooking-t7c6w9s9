import { beforeEach, describe, expect, it, vi } from "vitest";

const inserted: string[] = [];

vi.mock("@scaffold/db", () => ({
  users: { name: "users", email: "email" },
  rooms: { name: "rooms", id: "id" },
  openingHours: { name: "opening_hours" },
  settings: { name: "settings" },
  db: {
    insert: (table: { name: string }) => {
      inserted.push(table.name);
      return { values: () => ({ onConflictDoNothing: () => Promise.resolve() }) };
    },
    select: () => ({ from: () => ({ limit: () => Promise.resolve([{ id: 1 }]) }) }),
  },
}));

describe("seed without PASSWORD_SEED", () => {
  beforeEach(() => {
    inserted.length = 0;
    delete process.env.PASSWORD_SEED;
  });

  it("inserts no accounts but still seeds settings", async () => {
    const { seed } = await import("./seed");
    await seed();
    expect(inserted).not.toContain("users");
    expect(inserted).toContain("settings");
  });
});
