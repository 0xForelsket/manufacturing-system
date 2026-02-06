import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#secret").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/scan$/);
}

async function resolveMachine(page: Page): Promise<void> {
  await page.locator("#asset-id").fill("M-100");
  await page.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByText("Filler 1")).toBeVisible();
}

test("operator + supervisor workflows cover R1 forms/issues/feed", async ({ page }) => {
  const issueTitle = `E2E issue ${Date.now()}`;
  const feedTitle = `E2E feed ${Date.now()}`;

  await login(page, "operator1@factory.local", "1234");
  await resolveMachine(page);

  await page.getByTestId("start-camera-scan").click();
  const stopCameraButton = page.getByTestId("stop-camera-scan");
  const cameraUnavailableAlert = page.getByText("Camera unavailable");
  await Promise.race([
    stopCameraButton.waitFor({ state: "visible", timeout: 10_000 }),
    cameraUnavailableAlert.waitFor({ state: "visible", timeout: 10_000 })
  ]);
  if (await page.getByTestId("stop-camera-scan").isVisible()) {
    await page.getByTestId("stop-camera-scan").click();
  }

  await page.getByRole("tab", { name: "Checklists" }).click();
  await page.locator("#field-guard_secured").click();
  await page.getByRole("option", { name: "Yes" }).click();
  await page.locator("#field-pressure_psi").fill("80");
  await page.locator("#field-startup_mode").click();
  await page.getByRole("option", { name: "production" }).click();
  await page.getByTestId("submit-checklist").click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Checklist submitted")).toBeVisible();

  await page.getByRole("button", { name: "Report Issue" }).click();
  await page.locator("#issue-category").fill("quality");
  await page.locator("#issue-title").fill(issueTitle);
  await page.locator("#issue-description").fill("Created from Playwright E2E.");
  await page.getByTestId("create-issue").click();
  await expect(page.getByText(issueTitle)).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await login(page, "supervisor1@factory.local", "9999");
  await resolveMachine(page);
  await page.getByRole("tab", { name: "Issues" }).click();

  const issueCard = page.locator("[data-testid^='issue-card-']").filter({ hasText: issueTitle }).first();
  await expect(issueCard).toBeVisible();
  await issueCard.locator("[data-testid^='issue-assign-self-']").click();
  await issueCard.locator("[data-testid^='issue-status-select-']").click();
  await page.getByRole("option", { name: "Resolved" }).click();
  await issueCard.locator("[data-testid^='issue-status-update-']").click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(issueCard.locator("[data-testid^='issue-status-select-']")).toContainText("Resolved");

  await page.getByRole("link", { name: "Feed" }).click();
  await expect(page).toHaveURL(/\/feed$/);
  await page.locator("#post-title").fill(feedTitle);
  await page.locator("#post-message").fill("Playwright generated call-for-help post.");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(feedTitle)).toBeVisible();
});
