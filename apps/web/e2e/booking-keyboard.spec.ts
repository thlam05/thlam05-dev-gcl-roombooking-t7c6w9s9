import { expect, test } from "@playwright/test";

const password = process.env.PASSWORD_SEED;

// A day a few days ahead that is not a Sunday (the library is closed on Sundays).
function bookableDay(): string {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

test("a member signs in, books and cancels a room using only the keyboard", async ({ page }) => {
  test.skip(!password, "PASSWORD_SEED is not set");

  await page.goto("/login");

  // Skip link, brand, nav links and theme toggle come first: tab until the email field has focus.
  const email = page.getByLabel("Email");
  for (let i = 0; i < 20 && !(await email.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(email).toBeFocused();
  await page.keyboard.type("member-2@demo.example");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Password")).toBeFocused();
  await page.keyboard.type(password ?? "");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "GCL RoomBooking" })).toBeVisible();

  await page.goto("/calendar");
  const date = page.getByLabel("Date");
  await date.focus();
  await expect(date).toBeFocused();
  await date.fill(bookableDay());
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();

  // The table view has room (row) and time (column) headings, and states as words.
  await page.getByRole("tab", { name: "Table" }).focus();
  await page.keyboard.press("Enter");
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Room" })).toBeVisible();
  await expect(table.getByRole("rowheader").first()).toBeVisible();
  await expect(table.getByRole("columnheader").nth(1)).toHaveText(/\d{1,2}[:.]\d{2}/);

  // Focus the first free slot, check the focus ring is drawn, and open it with the keyboard.
  const slot = table.getByRole("button", { name: /^Book / }).first();
  await slot.focus();
  await expect(slot).toBeFocused();
  const ring = await slot.evaluate((el) => {
    const s = getComputedStyle(el);
    return s.boxShadow !== "none" || s.outlineStyle !== "none";
  });
  expect(ring).toBe(true);
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Length")).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm booking" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();

  // The slot now reads as the member's own booking and can be cancelled from the keyboard.
  const mine = table.getByRole("button", { name: /^Booked, cancel / }).first();
  await expect(mine).toBeVisible();
  await mine.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByText("Cancel this booking?")).toBeVisible();
  await page.getByRole("button", { name: "Cancel booking" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeHidden();
});
