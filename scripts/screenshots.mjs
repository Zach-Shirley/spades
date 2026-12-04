// README screenshots: node scripts/screenshots.mjs <url> <outDir>
// Captures the bid panel, a settled trick (three cards down, your turn), the blind-nil prompt and
// a hand summary, at desktop size, plus bidding and a trick at phone size.
import { chromium, devices } from "playwright";
import { mkdirSync } from "node:fs";

const [url = "http://localhost:4294", outDir = "e2e-output"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

async function open(options, settings, extra = () => {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(options);
  await ctx.addInitScript(
    ([s]) => {
      localStorage.setItem("spades.settings", JSON.stringify(s));
      localStorage.setItem("spades.muted", "1");
    },
    [settings]
  );
  await extra(ctx);
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: /New game/ }).click();
  return { browser, page };
}

const base = { difficulty: "hard", playerName: "You", pace: 0.5, rules: { targetScore: 500 } };

/** Play a card like a player: tap its visible edge; on touch screens tap the lifted card again. */
async function playOne(page) {
  await page.locator(".me.is-turn .hand-card.is-playable").first().click({ force: true, position: { x: 8, y: 30 } });
  const selected = page.locator(".hand-card.is-selected");
  if (await selected.count()) await selected.click({ force: true, position: { x: 20, y: 30 } });
}

/** Bid what the bot suggests. */
async function bid(page) {
  const suggested = page.locator(".bid-grid .bid-btn.is-suggested");
  if (await suggested.count()) await suggested.first().click();
  else await page.locator(".bid-grid .bid-btn").nth(2).click();
  await page.locator(".bid-panel .primary-btn.wide").click();
}

async function trick(name, options) {
  const { browser, page } = await open(options, base);
  await page.locator(".bid-grid").waitFor();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${outDir}/${name.replace("trick", "bidding")}.png` });
  await bid(page);
  for (let i = 0; i < 3000; i++) {
    if (await page.locator(".me.is-turn .hand-card.is-playable").count()) {
      const onTable = await page.locator(".trick-card").count();
      if (onTable === 3 && (await page.locator(".trick-card.is-winning").count()) === 0) {
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${outDir}/${name}.png` });
        break;
      }
      await playOne(page);
    }
    await page.waitForTimeout(150);
  }
  if (name.includes("desktop")) {
    // Play on to the end of the hand for the summary.
    for (let i = 0; i < 3000; i++) {
      if (await page.getByRole("button", { name: /Deal next hand/ }).count()) {
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${outDir}/readme-desktop-summary.png` });
        break;
      }
      const playable = page.locator(".me.is-turn .hand-card.is-playable");
      if (await playable.count()) await playOne(page);
      await page.waitForTimeout(150);
    }
  }
  await browser.close();
}

async function blindNil() {
  const { browser, page } = await open({ viewport: { width: 1366, height: 820 } }, { ...base, rules: { targetScore: 500, blindNil: "always" } });
  await page.getByRole("button", { name: "Show my cards" }).waitFor();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${outDir}/readme-desktop-blind-nil.png` });
  await browser.close();
}

await trick("readme-desktop-trick", { viewport: { width: 1366, height: 820 } });
await trick("readme-phone-trick", { ...devices["Pixel 7"] });
await blindNil();
console.log("done");
