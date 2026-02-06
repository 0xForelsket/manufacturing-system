import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mes$/);
}

test("mes control deck shows my tasks panel and exception niceties", async ({ page }) => {
  await login(page, "supervisor1@factory.local", "9999");

  await expect(page.getByText("My Tasks Today", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save Filters" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply Saved" })).toBeVisible();

  await page.getByRole("button", { name: "Hide Panel" }).click();
  await expect(page.getByRole("button", { name: "Show Panel" })).toBeVisible();

  await expect(page.getByText("Exception Inbox", { exact: true })).toBeVisible();
  await expect(page.getByText("Bulk Acknowledge", { exact: false })).toBeVisible();
  await expect(page.getByText("Bulk Resolve", { exact: false })).toBeVisible();
});
