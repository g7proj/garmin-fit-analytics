import { expect, test } from "@playwright/test";

test("renders mobile-first dashboard and auth views without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Garmin FIT Analytics" })).toBeVisible();

  const homeOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(homeOverflow).toBe(false);

  await page.getByRole("link", { name: "Sign In" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();

  const loginOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(loginOverflow).toBe(false);
});
