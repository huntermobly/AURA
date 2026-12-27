import { expect, test } from "@playwright/test";

// Staff sign-in: email and password, or a sign-in link shown on the page.

test("password sign-in refuses a wrong password and opens the role's home screen with the right one", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("organizer1@hackos.test");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".notice")).toBeVisible();
  await page.getByLabel("Password").fill("hackos-dev-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
  await expect(page.locator(".account small")).toHaveText("organizer");
});

test("the sign-in link is shown on the page and signs in", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("judge1@hackos.test");
  await page.getByRole("button", { name: /Get a sign-in link/ }).click();
  await page.getByRole("link", { name: /Open the sign-in link/ }).click();
  await expect(page).toHaveURL(/\/judge$/, { timeout: 20_000 });
});
