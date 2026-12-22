/** Debug a route while logged in. Usage: MSYS_NO_PATHCONV=1 node debug-auth.js /settings */
const H = require("./harness");
const fs = require("fs");
const path = require("path");
const envVars = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8")
    .split(/\r?\n/).filter((l) => l.includes("="))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024" };

async function typeInto(page, ph, val) {
  const el = await page.$(`input[placeholder="${ph}"]`);
  if (!el) throw new Error(`input not found: ${ph}`);
  await el.click({ clickCount: 3 });
  await el.type(val, { delay: 8 });
}

async function main() {
  const routes = process.argv.slice(2);
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await H.newPage(browser);
    page.setDefaultTimeout(120000);
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button"));
      const btn = els.find((d) => (d.textContent || "").trim().toLowerCase() === "skip");
      if (btn) { (btn.closest('[role="button"]') || btn).dispatchEvent(new MouseEvent("click", { bubbles: true })); }
    });
    await new Promise((r) => setTimeout(r, 2000));
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(email|password)/i, 60000);
    await typeInto(page, "name@email.com", BUYER.email);
    await typeInto(page, "Min. 6 characters", BUYER.pass);
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button"));
      const btn = els.find((d) => (d.textContent || "").trim().toLowerCase() === "login");
      if (btn) { (btn.closest('[role="button"]') || btn).dispatchEvent(new MouseEvent("click", { bubbles: true })); }
    });
    await new Promise((r) => setTimeout(r, 6000));
    for (const route of routes) {
      await page.goto(H.APP_URL + route, { waitUntil: "domcontentloaded" });
      await new Promise((r) => setTimeout(r, 5000));
      const text = await H.pageText(page);
      console.log(`\n=========== ${route} ===========`);
      console.log(text.slice(0, 3000));
      await H.shot(page, "debug-auth-" + route.replace(/[^a-z0-9]/gi, "_"));
    }
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
