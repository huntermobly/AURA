import { expect, test, type Page } from "@playwright/test";

// Admin portal in a real browser against the demo data.

const PASSWORD = "aura-dev-123";

const ORGANIZER_PAGES: [string, string][] = [
  ["/dashboard", "Live dashboard"],
  ["/event", "Event setup"],
  ["/staff", "Staff"],
  ["/participants", "Participants"],
  ["/duplicates", "Duplicates"],
  ["/eligibility", "Eligibility"],
  ["/teams", "Teams"],
  ["/waitlist", "Waitlist & rescue"],
  ["/rooms", "Slots & rooms"],
  ["/content", "Participant page"],
  ["/checkin", "Check-in"],
  ["/schedule", "Schedule"],
  ["/problems", "Problem statements"],
  ["/announcements", "Announcements"],
  ["/messages", "Messages"],
  ["/mentors", "Mentors"],
  ["/operations", "Volunteer ops"],
  ["/judging", "Judging setup"],
  ["/judge", "Judge panel"],
  ["/results", "Results"],
  ["/rewards", "Rewards & feedback"],
  ["/exports", "Exports & analytics"],
  ["/audit", "Audit log"],
];

/** Collects uncaught errors and failed API calls while a test runs. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 400) problems.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  return problems;
}

async function signIn(page: Page, email: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("A2: each role lands on its own home screen and only sees its own menu", async ({ browser }) => {
  for (const [email, home, heading, notInMenu] of [
    ["organizer1@aura.test", "/dashboard", "Live dashboard", null],
    ["mentor1@aura.test", "/mentor", "My mentoring", "Live dashboard"],
    ["judge1@aura.test", "/judge", "Judge panel", "Live dashboard"],
  ] as const) {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, email);
    await expect(page).toHaveURL(new RegExp(`${home}$`));
    await expect(page.locator(".nav-item.active")).toHaveText(heading);
    if (notInMenu) {
      await expect(page.locator(".sidebar nav")).not.toContainText(notInMenu);
      await page.goto("/dashboard");
      await expect(page.getByText("Not available for your role")).toBeVisible();
    }
    await page.context().close();
  }
});

test("every organizer screen loads without errors", async ({ page }) => {
  const problems = watch(page);
  await signIn(page, "organizer1@aura.test");
  await expect(page).toHaveURL(/\/dashboard$/);
  for (const [path, label] of ORGANIZER_PAGES) {
    await page.goto(path);
    await expect(page.locator(".nav-item.active"), path).toHaveText(label);
    // The dashboard keeps asking for numbers, so wait for the loading placeholders
    // to go instead of "network idle".
    await expect(page.locator(".skeleton-stack"), `${path} still loading`).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(400);
    await expect(page.locator(".ui-error"), `${path} shows an error`).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test("organizer flows: rubric weights, announcement preview, judge scoring view", async ({ page }) => {
  const problems = watch(page);
  await signIn(page, "organizer1@aura.test");
  await expect(page).toHaveURL(/\/dashboard$/);

  // Dashboard shows the seeded numbers.
  await expect(page.locator(".stat-card").first()).toContainText("200");

  // Announcement audience preview counts a track.
  await page.goto("/announcements");
  await page.locator(".audience-picker select").selectOption("track");
  await page.locator(".audience-picker .chip", { hasText: "AI" }).click();
  await expect(page.getByText(/people will be notified/)).toBeVisible();

  // Rubric: weights must total 100 before saving.
  await page.goto("/judging");
  await expect(page.getByText("Total weight: 100 / 100")).toBeVisible();

  // Results: the harsh seeded judge is flagged.
  await page.goto("/results");
  await expect(page.getByText(/Outliers:/)).toBeVisible();
  expect(problems).toEqual([]);
});

test("a volunteer signs in with a PIN, checks someone in by name and gives them a meal", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Volunteer login").click();
  await page.getByLabel("Event code").fill("HACK26");
  await page.getByLabel("6-digit PIN").fill("100001");
  await page.getByRole("button", { name: "Sign in as a volunteer" }).click();
  await expect(page).toHaveURL(/\/checkin$/);
  await page.getByLabel("Participant name").fill("an");
  const row = page.locator(".person-search tbody tr", { has: page.getByRole("button", { name: "Check in" }) }).first();
  const name = await row.locator("td").first().innerText();
  await row.getByRole("button", { name: "Check in" }).click();
  await expect(page.locator(".big-result.ok")).toContainText(`${name} is checked in`);
  // Meals ask for a checked-in person; the demo meals are not served yet.
  await page.goto("/food");
  await page.getByLabel("Participant name").fill(name);
  await page.getByRole("button", { name: "Give meal" }).first().click();
  await expect(page.locator(".big-result")).toBeVisible();
});
