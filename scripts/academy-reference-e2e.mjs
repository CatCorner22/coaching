import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CAMERA_E2E_CHROMIUM,
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const context = await browser.newContext({
    httpCredentials: process.env.CAMERA_E2E_SITE_PASSWORD
      ? { username: process.env.SITE_USER ?? "us", password: process.env.CAMERA_E2E_SITE_PASSWORD }
      : undefined,
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const g = canvas.getContext("2d");
    const paint = () => {
      g.fillStyle = "#ddd";
      g.fillRect(0, 0, 1920, 1080);
      g.fillStyle = "#754";
      for (let i = 0; i < 8; i++) g.fillRect(200, 100 + i * 100, 1400, 35);
    };
    paint();
    setInterval(paint, 60);
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(15);
    navigator.mediaDevices.enumerateDevices = async () => [];
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto("http://localhost:8080/", { waitUntil: "networkidle" });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Step inside", exact: true }).click();
  await page.goto("http://localhost:8080/negotiate", { waitUntil: "networkidle" });
  await page.locator("li").filter({ hasText: "Photos / video for coaching" })
    .getByRole("button", { name: "yes", exact: true }).click();
  await page.goto("http://localhost:8080/knot/somerville-bowline", { waitUntil: "networkidle" });
  const mirror = page.getByRole("heading", { name: "Practice mirror & self-review", exact: true }).locator("..");
  await mirror.getByRole("button", { name: "Open live camera", exact: true }).click();
  await mirror.getByRole("button", { name: "Burst stills", exact: true }).click();
  const references = page.getByRole("region", { name: "Selected practice references", exact: true });
  await references.waitFor();
  const review = page.getByRole("region", { name: "Review this step", exact: true });
  await review.locator("fieldset").first().getByRole("button", { name: "Yes", exact: true }).click();
  await review.getByRole("heading", { name: "Stop & release", exact: true }).waitFor();
  await references.waitFor({ state: "detached" });
  const other = await context.newPage();
  await other.goto("http://localhost:8080/studio", { waitUntil: "networkidle" });
  await other.getByRole("button", { name: "Reset only after release and renewed agreement", exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("knotty-session")).state.stopped === false);
  await page.waitForTimeout(200);
  assert.equal(await references.count(), 0, "a released session must not resurrect the previous private reference");
  console.log("PASS Academy: a body stop discards references permanently across another tab's release reset");
} finally {
  await browser.close();
}
