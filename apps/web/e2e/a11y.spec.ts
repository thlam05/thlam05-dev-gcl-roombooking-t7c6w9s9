import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";

const axeSource = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const password = process.env.PASSWORD_SEED;

type AxeWindow = { axe: { run: () => Promise<{ violations: { id: string; impact: string }[] }> } };

async function seriousViolations(page: Page) {
  await page.addScriptTag({ path: axeSource });
  return page.evaluate(async () => {
    const result = await (window as unknown as AxeWindow).axe.run();
    return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id);
  });
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "GCL RoomBooking" })).toBeVisible();
}

test.describe("axe: no serious violations", () => {
  for (const path of ["/", "/login", "/signup", "/reset"]) {
    test(`public page ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }

  test("calendar list and table views", async ({ page }) => {
    test.skip(!password, "PASSWORD_SEED is not set");
    await signIn(page, "member@demo.example");
    await page.goto("/calendar");
    await expect(page.getByLabel("Date")).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("tab", { name: "Table" }).click();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("my bookings and the staff pages", async ({ page }) => {
    test.skip(!password, "PASSWORD_SEED is not set");
    await signIn(page, "staff@demo.example");
    const paths = ["/my-bookings", "/staff", "/staff/members", "/staff/rooms", "/staff/hours", "/staff/blocks", "/staff/report", "/staff/audit"];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await seriousViolations(page), path).toEqual([]);
    }
  });
});

test.describe("zoom and focus", () => {
  // 200% zoom on a 1280px window is a 640px-wide layout, so a 640px viewport stands in for it.
  test.use({ viewport: { width: 640, height: 400 } });

  test("pages do not scroll sideways at 200% zoom", async ({ page }) => {
    for (const path of ["/", "/login", "/signup"]) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });

  test("the skip link is the first tab stop and becomes visible", async ({ page }) => {
    await page.goto("/login");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
  });
});

test("a failed sign-in links the error to its fields", async ({ page }) => {
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "INVALID_CREDENTIALS", message: "Email or password is not correct." } }),
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill("nobody@demo.example");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toHaveAttribute("id", "auth-error");
  for (const field of ["Email", "Password"]) {
    await expect(page.getByLabel(field)).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel(field)).toHaveAttribute("aria-describedby", "auth-error");
  }
});
