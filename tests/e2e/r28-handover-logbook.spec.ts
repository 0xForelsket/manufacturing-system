import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mes$/);
}

test("planner handover logbook supports draft, entry, and signoff", async ({ page }) => {
  await login(page, "supervisor1@factory.local", "9999");

  await page.goto("/mes/planner");
  await expect(page).toHaveURL(/\/mes\/planner$/);
  await expect(page.getByText("Shift Handover Logbook", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Create Shift Handover Draft" }).click();
  await expect(page.getByText("Shift handover created")).toBeVisible();

  await page.getByPlaceholder("Entry title").fill("Operator noted startup drift for review");
  await page.getByPlaceholder("Entry details (optional)").fill("Escalate to QA during next shift review.");
  await page.getByRole("button", { name: "Add Handover Entry" }).click();
  await expect(page.getByText("Handover entry added")).toBeVisible();

  await page.getByPlaceholder("Sign-off summary (optional)").fill("Shift complete; unresolved exceptions carried forward.");
  await page.getByRole("button", { name: "Sign Off And Carry Forward Unresolved Exceptions" }).click();
  await expect(page.getByText("Handover signed off")).toBeVisible();
  await expect(page.getByText("signed_off").first()).toBeVisible();
});
