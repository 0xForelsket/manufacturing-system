import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mes$/);
}

test("training instruction page exposes version diff and publish summary", async ({ page }) => {
  await login(page, "supervisor1@factory.local", "9999");

  await page.goto("/training");
  await page.getByRole("link", { name: /^Open$/ }).first().click();

  await expect(page).toHaveURL(/\/training\/instructions\/.+/);
  await expect(page.getByText("Version Timeline And Diff")).toBeVisible();
  await expect(page.getByLabel("What changed")).toBeVisible();
  await expect(page.getByText("Diff v", { exact: false })).toBeVisible();
});
