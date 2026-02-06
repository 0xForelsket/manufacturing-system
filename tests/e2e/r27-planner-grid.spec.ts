import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/scan$/);
}

test("planner grid and changeover setup-loss workspace loads", async ({ page }) => {
  await login(page, "planner1@factory.local", "5555");

  await page.goto("/mes/planner");
  await expect(page).toHaveURL(/\/mes\/planner$/);
  await expect(page.getByRole("heading", { name: "MES Planner Time Grid" })).toBeVisible();
  await expect(page.getByText("Planner Grid", { exact: true })).toBeVisible();
  await expect(page.getByText("Maintenance Windows", { exact: true })).toBeVisible();
  await expect(page.getByText("PM Lockouts", { exact: true })).toBeVisible();
  await expect(page.getByText("Changeover Standards", { exact: true })).toBeVisible();
  await expect(page.getByText("Setup Loss Tracking", { exact: true })).toBeVisible();
  await expect(page.getByText("M-100", { exact: true }).first()).toBeVisible();
});
