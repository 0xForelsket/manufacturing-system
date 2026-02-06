import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mes$/);
}

test("planner escalation policy controls and MES SLA badges are visible", async ({ page }) => {
  await login(page, "supervisor1@factory.local", "9999");

  await page.goto("/mes/planner");
  await expect(page).toHaveURL(/\/mes\/planner$/);
  await expect(page.getByText("Exception Escalation", { exact: true })).toBeVisible();

  await page.getByPlaceholder("Ack SLA (min)").fill("15");
  await page.getByPlaceholder("Resolve SLA (min)").fill("180");
  await page.getByPlaceholder("Escalation interval (min)").fill("20");
  await page.getByPlaceholder("Escalation roles (one per line)").fill("supervisor\ndepartment_manager\nplant_admin");
  await page.getByRole("button", { name: "Save Escalation Policy" }).click();

  await expect(page.getByText("Escalation policy saved")).toBeVisible();

  await page.goto("/mes");
  await expect(page.getByRole("heading", { name: "MES Control Deck" })).toBeVisible();
  await expect(page.getByText(/Ack SLA:/).first()).toBeVisible();
});
