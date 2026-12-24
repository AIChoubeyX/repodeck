import { test, expect } from "@playwright/test";
for (const width of [1440, 820, 390]) {
  test("public layout and keyboard navigation " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/phase5/home-" + width + ".png",
        fullPage: true,
      });
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => document.activeElement !== document.body),
    ).toBeTruthy();
    if (width === 390) {
      const toggle = page.getByRole("button", { name: "Open navigation" });
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("link", { name: "Pricing", exact: true }).first(),
      ).toBeVisible();
    }
    await page.goto("/pricing");
    await expect(
      page.locator("#pricing").getByText(/49/).first(),
    ).toBeVisible();
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/phase5/pricing-" + width + ".png",
        fullPage: true,
      });
    await page.goto("/login");
    if (process.env.REPODECK_SCREENSHOTS === "1")
      await page.screenshot({
        path: "../.repodeck-local/phase5/login-" + width + ".png",
        fullPage: true,
      });
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
  });
}
test("signed out routes preserve only allowed destinations", async ({
  page,
}) => {
  for (const path of [
    "dashboard",
    "account",
    "playground",
    "new",
    "connect/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
    "playground/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
  ]) {
    await page.goto("/" + path);
    await expect(page).toHaveURL((url) => url.pathname === "/login");
    const url = new URL(page.url());
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe("/" + path);
  }
});
test("logout clears HttpOnly cookie, cross-origin requests fail", async ({
  request,
}) => {
  const path = "/api/v1/auth/session";
  expect((await request.delete(path)).status()).toBe(403);
  const result = await request.delete(path, {
    headers: {
      origin: "http://localhost:3000",
      "x-repodeck-request": "session",
      "content-type": "application/json",
    },
  });
  expect(result.status()).toBe(200);
  expect(result.headers()["set-cookie"]).toMatch(/Max-Age=0/i);
  expect(result.headers()["set-cookie"]).toMatch(/HttpOnly/i);
});

test("unauthenticated writes and malformed device requests stop before storage", async ({
  request,
}) => {
  const headers = {
    origin: "http://localhost:3000",
    "x-repodeck-request": "session",
    "content-type": "application/json",
  };
  for (const path of [
    "/api/v1/generate",
    "/api/v1/cli/decision",
    "/api/v1/presentations",
  ]) {
    expect((await request.post(path, { headers, data: {} })).status()).toBe(
      401,
    );
    expect((await request.post(path, { data: {} })).status()).toBe(403);
  }
  expect(
    (await request.post("/api/v1/cli", { headers, data: {} })).status(),
  ).toBe(403);
  for (const data of [
    { action: "start", secret: "bad" },
    { action: "transfer", payload: "x".repeat(50000) },
  ])
    expect((await request.post("/api/v1/cli", { data })).status()).toBe(400);
});

test("landing remains navigable with reduced motion and leads to protected creation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  for (const id of ["why", "examples", "how-it-works", "pricing"]) {
    const link = page.locator('a[href$="#' + id + '"]:visible').first();
    await expect(link).toBeVisible();
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#" + id)).toBeInViewport();
  }
  await expect(page.locator("#pricing")).toContainText(/49/);
  await expect(
    page.getByText("repodeck init", { exact: false }).first(),
  ).toBeAttached();
  const plan = page.getByRole("switch", { name: /planned premium/ });
  await plan.click();
  await expect(
    page.getByRole("button", { name: "Purchases unavailable" }),
  ).toBeDisabled();
  await expect(page.locator("#pricing")).toContainText("10 additional");
  await plan.click();
  const question = page.getByRole("button", { name: "What is RepoDeck?" });
  const before = await question.getAttribute("aria-expanded");
  await question.scrollIntoViewIfNeeded();
  await question.click();
  await expect(question).toHaveAttribute(
    "aria-expanded",
    before === "true" ? "false" : "true",
  );
  await question.press("Enter");
  await expect(question).toHaveAttribute("aria-expanded", before!);
  await page
    .getByRole("link", { name: /get started/i })
    .first()
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/login");
  expect(errors).toEqual([]);
});
