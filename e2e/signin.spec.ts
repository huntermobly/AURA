import { expect, test } from "@playwright/test";
import { DEMO_LOGINS } from "../packages/shared/src/local";

// Staff sign-in with email and password.

test("password sign-in refuses a wrong password and opens the role's home screen with the right one", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("organizer1@aura.test");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".notice")).toBeVisible();
  await page.getByLabel("Password").fill(DEMO_LOGINS.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
  await expect(page.locator(".account small")).toHaveText("organizer");
});

test("a test login on the page fills in the form", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /judge1@aura.test/ }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/judge$/, { timeout: 20_000 });
});

test("someone added on the Staff page signs in with the password they were given", async ({ page }) => {
  const email = `judge.${Date.now()}@aura.test`;
  await page.goto("/");
  await page.getByLabel("Email address").fill("organizer1@aura.test");
  await page.getByLabel("Password").fill(DEMO_LOGINS.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
  await page.goto("/staff");
  const form = page.locator(".staff-create");
  await form.getByLabel("Name").fill("New Judge");
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill("given-password");
  await form.getByLabel("Role").selectOption("judge");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("given-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/judge$/, { timeout: 20_000 });
});
