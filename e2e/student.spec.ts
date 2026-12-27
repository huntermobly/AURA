import { expect, test } from "@playwright/test";

// Student app in a real browser against the demo data.
const APP = "http://localhost:5174";
const PAGES = ["/", "/event", "/team", "/journey", "/schedule", "/announcements", "/problems", "/mentors", "/event-day", "/submission", "/results", "/rewards", "/rating", "/community", "/profile"];

test("the demo student signs in with a password and every page loads without errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 500) problems.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email").fill("participant@aura.test");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Password").fill("aura-dev-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${APP}/`);
  for (const path of PAGES) {
    await page.goto(`${APP}${path}`);
    await expect(page.locator("main h1, main h2").first(), path).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test("a new student opens the link on screen and registers", async ({ page }) => {
  await page.goto(`${APP}/signup`);
  await page.getByLabel("Email").fill(`new.${Date.now()}@student.test`);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("link", { name: "Open the sign-in link" }).click();
  await expect(page).toHaveURL(`${APP}/onboarding`);
  await page.getByLabel("Full name").fill("Browser Test");
  await page.getByLabel("College").fill("SAKEC");
  await page.getByLabel("City you travel from").fill("Mumbai");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "React", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  // The consent box starts empty, and registering without it is refused.
  const consent = page.getByRole("checkbox");
  await expect(consent).not.toBeChecked();
  await page.getByRole("button", { name: "Finish and register" }).click();
  await expect(page.getByText("Please accept the code of conduct")).toBeVisible();
  await consent.check();
  await page.getByRole("button", { name: "Finish and register" }).click();
  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByText("You are registered!")).toBeVisible();
});
