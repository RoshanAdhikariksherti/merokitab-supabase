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
    await page.evaluate(() => { try { localStorage.removeItem("mk_sell_draft_v1"); } catch {} });
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Book Details|Book Title/i, 60000);
    await sleep(2500);
    // type title + author FIRST like the full test does
    const title = await page.$('input[placeholder="e.g. Muna Madan"]');
    await title.click({ clickCount: 3 }); await title.type("QA Debug Title", { delay: 8 });
    const author = await page.$('input[placeholder="e.g. Laxmi Prasad"]');
    await author.click({ clickCount: 3 }); await author.type("QA Author", { delay: 8 });
    await sleep(500);
    const price = await page.$('input[placeholder="200"]');
    console.log("price input found:", !!price);
    if (price) {
      await price.click({ clickCount: 3 });
      await price.type("250", { delay: 20 });
      await sleep(800);
      const state = await page.evaluate(() => {
        const el = document.querySelector('input[placeholder="200"]');
        return { value: el ? el.value : "gone", preview: (document.body.innerText.match(/Rs\. [^\n]{0,12}/) || [""])[0] };
      });
      console.log("after typing:", JSON.stringify(state));
      const inputs = await page.evaluate(() =>
        Array.from(document.querySelectorAll("input, textarea")).map((i) => ({
          ph: i.placeholder.slice(0, 30), v: (i.value || "").slice(0, 15), dis: i.disabled, ro: i.readOnly,
        }))
      );
      console.log("ALL INPUTS:", JSON.stringify(inputs, null, 1));
    }
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
