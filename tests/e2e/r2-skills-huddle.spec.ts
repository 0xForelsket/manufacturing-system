import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/scan$/);
}

test("skills matrix and huddle board workflows", async ({ page }) => {
  const skillName = `E2E Skill ${Date.now()}`;
  const skillKey = `e2e_skill_${Date.now()}`;
  const blockerTitle = `E2E blocker ${Date.now()}`;

  await login(page, "supervisor1@factory.local", "9999");

  await page.getByRole("link", { name: "Skills" }).click();
  await expect(page).toHaveURL(/\/skills$/);

  await page.locator("#skill-name").fill(skillName);
  await page.locator("#skill-key").fill(skillKey);
  await page.locator("#skill-description").fill("Created by Playwright R2 E2E.");
  await page.getByRole("button", { name: "Create Skill" }).click();

  await page.locator("#assign-skill").click();
  await page.getByRole("option", { name: skillName }).click();
  await page.locator("#assign-user").click();
  await page.getByRole("option", { name: "Operator One" }).click();
  await page.getByRole("button", { name: "Assign Skill" }).click();

  const supervisorAssignmentCard = page.locator("div.rounded-lg.border").filter({ hasText: skillName }).first();
  await expect(supervisorAssignmentCard).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await login(page, "operator1@factory.local", "1234");

  await page.getByRole("link", { name: "Skills" }).click();
  await expect(page).toHaveURL(/\/skills$/);

  const operatorAssignmentCard = page.locator("div.rounded-lg.border").filter({ hasText: skillName }).first();
  await expect(operatorAssignmentCard).toBeVisible();
  await operatorAssignmentCard.getByRole("button", { name: "Start" }).click();
  await expect(operatorAssignmentCard).toContainText("In Progress");
  await operatorAssignmentCard.getByRole("button", { name: "Complete" }).click();
  await expect(operatorAssignmentCard).toContainText("Completed");

  await page.getByRole("link", { name: "Huddle" }).click();
  await expect(page).toHaveURL(/\/huddle$/);
  await page.locator("#huddle-view-filter").click();
  await page.getByRole("option", { name: "Include Done" }).click();

  await page.locator("#huddle-title").fill(blockerTitle);
  await page.locator("#huddle-description").fill("Playwright-created blocker.");
  await page.getByRole("button", { name: "Add Blocker" }).click();
  await expect(page.getByText(blockerTitle, { exact: true })).toBeVisible();

  const blockerCard = page.locator("div.rounded-lg.border").filter({ hasText: blockerTitle }).first();
  await blockerCard.getByRole("button", { name: "Edit" }).click();
  await page.locator("#edit-huddle-status").click();
  await page.getByRole("option", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save Changes" }).click();
  const updatedBlockerCard = page.locator("div.rounded-lg.border").filter({ hasText: blockerTitle }).first();
  await expect(updatedBlockerCard).toContainText("Done");
});
