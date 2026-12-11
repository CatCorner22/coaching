import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ executablePath: process.env.CAMERA_E2E_CHROMIUM, headless: true, args: ["--no-sandbox"] });
try {
  const context = await browser.newContext({
    httpCredentials: process.env.CAMERA_E2E_SITE_PASSWORD
      ? { username: process.env.SITE_USER ?? "us", password: process.env.CAMERA_E2E_SITE_PASSWORD }
      : undefined,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  await page.goto("http://localhost:8080/", { waitUntil: "networkidle" });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Step inside", exact: true }).click();
  await page.goto("http://localhost:8080/negotiate", { waitUntil: "networkidle" });
  await page.locator("li").filter({ hasText: "Chest / karada harnesses" }).getByRole("button", { name: "yes", exact: true }).click();
  await page.goto("http://localhost:8080/studio?tie=karada", { waitUntil: "networkidle" });
  await page.getByRole("combobox").nth(1).selectOption("5");
  await page.getByRole("button", { name: /^Stop ·/ }).first().click();
  const other = await context.newPage();
  await other.goto("http://localhost:8080/studio", { waitUntil: "networkidle" });
  await other.getByRole("button", { name: "Reset only after release and renewed agreement", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Stop & release — session stopped" }).waitFor({ state: "detached" });
  assert.equal(await page.getByRole("combobox").nth(1).inputValue(), "0", "Studio must follow the shared release reset, including a reset from another tab");
  await page.getByRole("link", { name: "Rig mode", exact: true }).first().click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("knotty-session")).state.stepIndex), 0);
  console.log("PASS Studio and Rig both resume at step 1 after another tab's release reset");
} finally {
  await browser.close();
}
