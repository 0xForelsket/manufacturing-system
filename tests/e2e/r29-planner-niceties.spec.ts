import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mes$/);
}

test("planner exposes bulk scheduling templates and handover print flow", async ({ page }) => {
  await login(page, "planner1@factory.local", "5555");

  await page.goto("/mes/planner");
  await expect(page).toHaveURL(/\/mes\/planner$/);

  await expect(page.getByText("Bulk Reschedule", { exact: true })).toBeVisible();
  await expect(page.getByText("Planner Templates", { exact: true })).toBeVisible();
  await expect(page.getByText("Conflict heatmap", { exact: false })).toBeVisible();
  await expect(page.getByText("Shift Handover Logbook", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Create Shift Handover Draft" }).click();
  await expect(page.getByText("Shift handover created", { exact: false })).toBeVisible();

  await expect(page.getByRole("link", { name: "Print Summary" })).toBeVisible();
});
