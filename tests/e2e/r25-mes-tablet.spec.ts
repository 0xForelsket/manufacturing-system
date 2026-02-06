import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/scan$/);
}

test("mes tablet mode loads line execution workspace", async ({ page }) => {
  await login(page, "operator1@factory.local", "1234");

  await page.goto("/mes/tablet");
  await expect(page).toHaveURL(/\/mes\/tablet$/);
  await expect(page.getByText("Line Tablet Mode")).toBeVisible();
  await expect(page.getByText("Dispatch Execution")).toBeVisible();
  await expect(page.getByText("Exceptions", { exact: true })).toBeVisible();
  await expect(page.getByText("WO-1001")).toBeVisible();

  await page.getByRole("button", { name: "Use As Active Order" }).first().click();
  await expect(page.getByText("Active order:")).toBeVisible();

  await page.getByRole("button", { name: "View Genealogy" }).first().click();
  await expect(page.getByPlaceholder("Work order ID", { exact: true })).toHaveValue(/.+/);
});
