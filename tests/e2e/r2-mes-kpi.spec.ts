import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/scan$/);
}

test("mes control deck loads kpi cards and applies machine filter", async ({ page }) => {
  await login(page, "supervisor1@factory.local", "9999");

  await page.getByRole("link", { name: "MES" }).click();
  await expect(page).toHaveURL(/\/mes$/);
  await expect(page.getByRole("heading", { name: "MES Control Deck" })).toBeVisible();
  await expect(page.getByText("KPI Filter Window", { exact: true })).toBeVisible();
  await expect(page.getByText("Throughput", { exact: true })).toBeVisible();
  await expect(page.getByText("Late Planned", { exact: true })).toBeVisible();
  await expect(page.getByText("Exception Inbox", { exact: true })).toBeVisible();

  await page.locator("#mes-machine-filter").fill("M-100");
  await page.locator("#mes-window-filter").fill("30");
  await page.getByRole("button", { name: "Apply Filters" }).click();

  await expect(page.getByText("Machine M-100").first()).toBeVisible();
});
