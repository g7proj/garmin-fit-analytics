import { expect, test } from "@playwright/test";

test("renders mobile-first dashboard, sample week, tooltips, sync modal, separate sleep/wellness tabs, and auth views without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Garmin FIT Analytics" })).toBeVisible();

  await page.getByRole("button", { name: "Load Sample Week" }).click();
  await expect(page.getByText("12.40 km")).toBeVisible();

  // Open a metric tooltip on Overview and verify explanation dialog
  await page.getByRole("button", { name: "Readiness Score" }).click();
  await expect(page.getByRole("dialog", { name: "Readiness Score" })).toBeVisible();
  await page.getByRole("button", { name: "Close tooltip" }).click();

  // Open Sync & Export modal and verify coverage grid
  await page.getByRole("button", { name: "Sync & Export" }).click();
  await expect(page.getByRole("dialog", { name: "Sync Status & Privacy-Safe Export" })).toBeVisible();
  await page.getByRole("button", { name: "Close modal" }).click();

  // Navigate through separate mobile bottom tabs without horizontal overflow
  await page.getByRole("button", { name: "Running" }).click();
  await expect(page.getByText("Compare Two Runs")).toBeVisible();

  await page.getByRole("button", { name: "Sleep" }).click();
  await expect(page.getByText("Overnight Hypnogram (PSG Architecture)")).toBeVisible();

  await page.getByRole("button", { name: "Wellness" }).click();
  await expect(page.getByText("Training Load (TRIMP) vs. Next-Morning Recovery")).toBeVisible();

  await page.getByRole("button", { name: "Lifting" }).click();
  await expect(page.getByText("clean_and_jerk")).toBeVisible();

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
