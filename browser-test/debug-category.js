const H = require("./harness");
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function main() {
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox", "--window-size=460,920"] });
  try {
    const page = await H.newPage(browser);
    await page.setViewport({ width: 420, height: 880 });
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await sleep(1200);
    await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
    const email = await page.$('input[placeholder="name@email.com"]');
    await email.click({ clickCount: 3 }); await email.type(SELLER.email, { delay: 8 });
    const pass = await page.$('input[placeholder="Min. 6 characters"]');
    await pass.click({ clickCount: 3 }); await pass.type(SELLER.pass, { delay: 8 });
    const box = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await H.waitForText(page, /Namaste|Complete your profile/i, 60000);
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Select one or more categories|Category/i, 60000);
    await sleep(2000);
    // find the dropdown header and dump its HTML region
    const header = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => /Select one or more categories/i.test(d.textContent || "") && d.offsetParent !== null);
      if (!m.length) return "HEADER NOT FOUND";
      const btn = m[m.length - 1];
      const clickable = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
      return { html: clickable.outerHTML.slice(0, 1200), text: clickable.textContent };
    });
    console.log("HEADER:", JSON.stringify(header).slice(0, 800));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
