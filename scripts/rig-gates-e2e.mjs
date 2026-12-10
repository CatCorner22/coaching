import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.RIG_E2E_ORIGIN ?? "http://localhost:8080";
const browser = await chromium.launch({
  executablePath: process.env.RIG_E2E_CHROMIUM || undefined,
  headless: true,
  args: ["--no-sandbox"],
});

async function context() {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, serviceWorkers: "block",
    httpCredentials: process.env.RIG_E2E_SITE_PASSWORD ? {
      username: process.env.RIG_E2E_SITE_USERNAME ?? "us", password: process.env.RIG_E2E_SITE_PASSWORD,
    } : undefined,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin, { waitUntil: "networkidle" });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Step inside", exact: true }).click();
  return { context, page };
}

try {
  const a = await context();
  await a.page.goto(`${origin}/negotiate`, { waitUntil: "networkidle" });
  await a.page.locator('[aria-labelledby="neg-label-cuffs"]').getByRole("button", { name: "yes", exact: true }).click();
  await a.page.goto(`${origin}/studio?tie=single-column`, { waitUntil: "networkidle" });
  await a.page.getByRole("combobox").first().selectOption("tie:karada");
  await a.page.getByText("This step is not available for practice", { exact: false }).waitFor();
  await a.page.getByRole("link", { name: "Rig mode", exact: true }).first().click();
  await a.page.getByText("No tie selected.", { exact: false }).waitFor();
  assert.equal(await a.page.getByText("Rigger", { exact: true }).count(), 0);
  console.log("PASS A: blocked Studio selection clears the previous Rig instructions");
  await a.context.close();

  const b = await context();
  await b.page.goto(`${origin}/negotiate`, { waitUntil: "networkidle" });
  await b.page.locator('[aria-labelledby="neg-label-torso"]').getByRole("button", { name: "yes", exact: true }).click();
  await b.page.goto(`${origin}/studio?tie=karada&step=4`, { waitUntil: "networkidle" });
  await b.page.getByRole("link", { name: "Rig mode", exact: true }).first().click();
  await b.page.getByRole("button", { name: "Next", exact: true }).click();
  await b.page.getByRole("heading", { name: "Step withheld", exact: true }).waitFor();
  assert.equal(await b.page.getByText("Rigger", { exact: true }).count(), 0);
  await b.page.getByRole("button", { name: "Previous", exact: true }).click();
  await b.page.getByText("Rigger", { exact: true }).waitFor();
  await b.page.getByRole("button", { name: "Next", exact: true }).click();
  await b.page.getByRole("heading", { name: "Step withheld", exact: true }).waitFor();
  if (process.env.S) await b.page.screenshot({ path: `${process.env.S}/pr42-round2-rig-withheld.png` });
  await b.page.getByRole("button", { name: "Skip step", exact: true }).click();
  await b.page.getByText("Rigger", { exact: true }).waitFor();
  console.log("PASS B: withheld optional Rig step hides instructions while Previous and Skip step remain usable");
  await b.context.close();

  const c = await context();
  await c.page.goto(`${origin}/negotiate`, { waitUntil: "networkidle" });
  await c.page.locator('[aria-labelledby="neg-label-torso"]').getByRole("button", { name: "yes", exact: true }).click();
  await c.page.goto(`${origin}/studio?tie=karada&step=4`, { waitUntil: "networkidle" });
  await c.page.getByRole("combobox").nth(1).selectOption("5");
  await c.page.getByText("This step is not available for practice", { exact: false }).waitFor();
  const saved = await c.page.evaluate(() => JSON.parse(localStorage.getItem("knotty-session")).state);
  assert.equal(saved.tieSlug, "karada");
  assert.equal(saved.stepIndex, 5);
  await c.page.getByRole("link", { name: "Rig mode", exact: true }).first().click();
  await c.page.getByRole("heading", { name: "Step withheld", exact: true }).waitFor();
  assert.equal(await c.page.getByText("Rigger", { exact: true }).count(), 0);
  await c.page.getByRole("link", { name: "Exit rig mode", exact: true }).click();
  assert.equal(await c.page.getByRole("combobox").first().inputValue(), "tie:karada");
  assert.equal(await c.page.getByRole("combobox").nth(1).inputValue(), "5");
  console.log("PASS round 3: withheld optional step retains allowed tie and selected step through Rig and back to Studio");
  await c.context.close();

  const d = await context();
  await d.page.goto(`${origin}/negotiate`, { waitUntil: "networkidle" });
  await d.page.locator('[aria-labelledby="neg-label-torso"]').getByRole("button", { name: "yes", exact: true }).click();
  await d.page.goto(`${origin}/studio?tie=karada&step=5`, { waitUntil: "networkidle" });
  await d.page.getByRole("button", { name: /^Stop ·/ }).first().click();
  await d.page.getByRole("button", { name: "Reset only after release and renewed agreement", exact: true }).click();
  assert.equal(await d.page.getByRole("combobox").nth(1).inputValue(), "0");
  const reset = await d.page.evaluate(() => JSON.parse(localStorage.getItem("knotty-session")).state);
  assert.equal(reset.tieSlug, "karada");
  assert.equal(reset.stepIndex, 0);
  await d.page.getByRole("link", { name: "Rig mode", exact: true }).first().click();
  await d.page.getByText("Rigger", { exact: true }).waitFor();
  await d.page.getByRole("link", { name: "Exit rig mode", exact: true }).click();
  assert.equal(await d.page.getByRole("combobox").nth(1).inputValue(), "0");
  console.log("PASS round 4: reset returns both Studio and Rig to the first step of the active tie");
  await d.context.close();
} finally {
  await browser.close();
}
