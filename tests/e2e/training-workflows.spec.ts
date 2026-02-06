import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mes$/);
}

test("training flows cover instruction signature/publish and skills progression", async ({ page }) => {
  await login(page, "supervisor1@factory.local", "9999");

  await page.getByRole("link", { name: "Training" }).click();
  await expect(page).toHaveURL(/\/training$/);

  await page.getByRole("link", { name: /^Open$/ }).first().click();
  await expect(page).toHaveURL(/\/training\/instructions\/.+/);

  await page.getByRole("button", { name: "Acknowledge and Sign" }).click();
  await page.locator("#signature-credential").fill("9999");
  await page.getByRole("button", { name: /^Sign$/ }).click();
  await expect(page.getByText("Signature recorded")).toBeVisible();

  await page.getByRole("button", { name: "Publish Revision" }).click();
  await expect(page.getByText("Revision published")).toBeVisible();

  await page.goto("/training/skills");
  await expect(page).toHaveURL(/\/training\/skills$/);
  await expect(page.getByText("Skills Matrix")).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await login(page, "operator1@factory.local", "1234");

  await page.goto("/training/skills");
  await expect(page).toHaveURL(/\/training\/skills$/);

  await page.getByRole("button", { name: "Start" }).first().click();
  await page.getByRole("button", { name: "Complete" }).first().click();
  await expect(page.getByText("Completed").first()).toBeVisible();
});
