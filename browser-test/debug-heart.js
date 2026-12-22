const H = require("./harness");
const fs = require("fs");
const path = require("path");
const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024" };
const qaBook = JSON.parse(fs.readFileSync(path.join(__dirname, "qa-book.json"), "utf8"));
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function typeInto(page, ph, val) {
  await page.evaluate((args) => {
    const [phv, v] = args;
    const el = document.querySelector(`input[placeholder="${phv}"]`);
    if (!el) return;
    el.focus();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, [ph, val]);
}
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
    await typeInto(page, "name@email.com", BUYER.email);
    await sleep(400);
    await typeInto(page, "Min. 6 characters", BUYER.pass);
    const box = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await H.waitForText(page, /Namaste|Complete your profile/i, 60000);
    await page.goto(H.APP_URL + "/book/" + qaBook.id, { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /QA Hardy|Description/i, 60000);
    await sleep(3000);
    const info = await page.evaluate(() => {
      const out = [];
      for (const d of document.querySelectorAll("div,span")) {
        const t = (d.textContent || "");
        if (t.length === 1) {
          const cs = window.getComputedStyle(d);
          const r = d.getBoundingClientRect();
          if (/ionicons/i.test(cs.fontFamily)) {
            let chain = []; let cur = d;
            for (let i = 0; i < 4 && cur; i++) { chain.push(cur.tagName + (cur.getAttribute("tabindex") !== null ? ":tb" : "") + (cs.cursor === "pointer" ? "" : "")); cur = cur.parentElement; }
            out.push({ char: t.charCodeAt(0).toString(16), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), chain: chain.join(">") });
          }
        }
      }
      return out;
    });
    console.log("IONICON GLYPHS:", JSON.stringify(info, null, 1).slice(0, 2200));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
