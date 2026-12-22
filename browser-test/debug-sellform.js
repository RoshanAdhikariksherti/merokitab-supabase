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
    console.log("logged in:", page.url());
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Book Details|Book Title/i, 60000);
    await sleep(2500);
    const info = await page.evaluate(() => {
      const out = { placeholders: [], condition: [], category: [], pickup: [] };
      out.placeholders = Array.from(document.querySelectorAll("input,textarea")).map((i) => i.placeholder).filter(Boolean);
      for (const el of document.querySelectorAll("div,span,button")) {
        const t = (el.textContent || "").trim();
        if (/^(good|fair|used|like new)$/i.test(t) && el.children.length === 0 && el.offsetParent !== null) {
          let chain = []; let cur = el;
          for (let i = 0; i < 5 && cur; i++) { chain.push(cur.tagName + (cur.getAttribute("role") ? ":" + cur.getAttribute("role") : "") + (cur.getAttribute("tabindex") !== null ? ":tb" : "")); cur = cur.parentElement; }
          out.condition.push(t + " <- " + chain.join(" > "));
        }
        if (/^(science|fiction)$/i.test(t) && el.children.length === 0 && el.offsetParent !== null) {
          let chain = []; let cur = el;
          for (let i = 0; i < 5 && cur; i++) { chain.push(cur.tagName + (cur.getAttribute("role") ? ":" + cur.getAttribute("role") : "") + (cur.getAttribute("tabindex") !== null ? ":tb" : "")); cur = cur.parentElement; }
          out.category.push(t + " <- " + chain.join(" > "));
        }
      }
      return out;
    });
    console.log("placeholders:", JSON.stringify(info.placeholders, null, 1));
    console.log("condition rows:\n" + info.condition.join("\n"));
    console.log("category rows:\n" + info.category.join("\n"));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
