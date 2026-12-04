// Records a short bot game for the README hero GIF.
// Usage: node scripts/hero-gif.mjs <url>   (needs ffmpeg on PATH)
// Writes docs/screenshots/hero.gif.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";

const url = process.argv[2] ?? "http://127.0.0.1:4294/";
const tmp = "e2e-output/hero-video";
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const size = { width: 1100, height: 700 };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: tmp, size } });
const recordingStarted = Date.now();
await ctx.addInitScript(() => {
  localStorage.setItem("spades.muted", "1");
  localStorage.setItem("spades.settings", JSON.stringify({ difficulty: "normal", playerName: "You", pace: 0.75, rules: { targetScore: 500 } }));
});
const page = await ctx.newPage();
await page.goto(url);
await page.waitForTimeout(1200);
const t0 = Date.now();
const clickAt = (t0 - recordingStarted) / 1000;
await page.getByRole("button", { name: /New game/ }).click();
await page.locator(".bid-grid").waitFor();
await page.waitForTimeout(900);
const suggested = page.locator(".bid-grid .bid-btn.is-suggested");
await (await suggested.count() ? suggested.first() : page.locator(".bid-grid .bid-btn").nth(2)).click();
await page.waitForTimeout(500);
await page.locator(".bid-panel .primary-btn.wide").click();

// Play five of your own cards, hovering first so the lift shows.
let plays = 0;
while (plays < 5 && Date.now() - t0 < 60_000) {
  const playable = page.locator(".me.is-turn .hand-card.is-playable");
  const n = await playable.count();
  if (n) {
    const card = playable.nth(Math.floor(n / 2));
    await card.hover({ force: true, position: { x: 10, y: 30 } });
    await page.waitForTimeout(450);
    await card.click({ force: true, position: { x: 10, y: 30 } });
    plays++;
  }
  await page.waitForTimeout(150);
}
await page.waitForTimeout(2200);
await ctx.close();
await browser.close();

const video = `${tmp}/${readdirSync(tmp).find((f) => f.endsWith(".webm"))}`;
// Start just after "New game", on the bid panel; keep it short so the file stays near 2 MB.
const start = clickAt + 0.6;
const filters = "fps=10,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle";
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", start.toFixed(2), "-t", "14", "-i", video, "-vf", filters, "-loop", "0", "docs/screenshots/hero.gif"], { stdio: "inherit" });
console.log("wrote docs/screenshots/hero.gif");
