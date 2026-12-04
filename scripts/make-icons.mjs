// Renders the PNG app icons from the SVGs in public/. Usage: node scripts/make-icons.mjs
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const jobs = [
  ["public/favicon.svg", "public/icon-512.png", 512],
  ["public/icon-maskable.svg", "public/apple-touch-icon.png", 180],
  ["public/icon-maskable.svg", "public/icon-maskable-512.png", 512]
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [src, out, size] of jobs) {
  const svg = readFileSync(src, "utf8");
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.locator("svg").screenshot({ path: out, omitBackground: true });
  console.log("wrote", out);
}
await browser.close();
