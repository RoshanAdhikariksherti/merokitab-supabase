const H = require("./harness");
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function main() {
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await H.newPage(browser);
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await sleep(1500);
    await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
    const email = await page.$('input[placeholder="name@email.com"]');
    await email.click({ clickCount: 3 }); await email.type(SELLER.email, { delay: 8 });
    const pass = await page.$('input[placeholder="Min. 6 characters"]');
    await pass.click({ clickCount: 3 }); await pass.type(SELLER.pass, { delay: 8 });
    // real mouse click on Login
    const box = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      const clickable = btn.closest('[role="button"]') || btn;
      const r = clickable.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    for (let i = 0; i < 20; i++) {
      await sleep(1000);
      const url = page.url();
      const text = (await H.pageText(page)).slice(0, 100).replace(/\n/g, " | ");
      if (i % 4 === 0) console.log(`t=${i}s url=${url} text=${text}`);
      if (!/login/.test(url)) { console.log("LOGGED IN at t=" + i + "s ->", url); break; }
    }
    console.log("page errors:", H.pageErrors.slice(0, 3));
    console.log("console errors:", H.consoleErrors.slice(0, 5));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
