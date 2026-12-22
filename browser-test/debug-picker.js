const H = require("./harness");
const path = require("path");
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function typeInto(page, ph, val) {
  const el = await page.$(`input[placeholder="${ph}"]`);
  if (!el) throw new Error("input not found: " + ph);
  await el.click({ clickCount: 3 }); await el.type(val, { delay: 8 });
}
async function deepestClick(page, re) {
  const box = await page.evaluate((src) => {
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const matches = els.filter((d) => r.test((d.textContent || "").trim()) && d.offsetParent !== null);
    const btn = matches[matches.length - 1];
    const clickable = btn && (btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn);
    if (!clickable) return null;
    const r2 = clickable.getBoundingClientRect();
    return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 };
  }, re);
  if (!box) return false;
  await page.mouse.click(box.x, box.y);
  return true;
}
async function main() {
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await H.newPage(browser);
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("[console]", m.text().slice(0, 200)); });
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await deepestClick(page, "^skip$");
    await sleep(2000);
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(email|password)/i, 60000);
    await typeInto(page, "name@email.com", SELLER.email);
    await typeInto(page, "Min. 6 characters", SELLER.pass);
    await deepestClick(page, "^login$");
    await sleep(6000);
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Tap to upload/i, 60000);
    console.log("clicked upload:", await deepestClick(page, "tap to upload"));
    await sleep(1500);
    console.log("dialog text present:", /choose photo/i.test(await H.pageText(page)));
    console.log("clicked choose photo:", await deepestClick(page, "^choose photo$"));
    await page.evaluate(() => {
      window.__pickerLog = [];
      const obs = new MutationObserver((muts) => {
        for (const m of muts) for (const n of m.addedNodes) {
          if (n.nodeName === "INPUT") window.__pickerLog.push("added input: " + (n.getAttribute("type") || "?"));
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    });
    await sleep(4000);
    const state = await page.evaluate(() => ({
      fileInput: !!document.querySelector('input[type="file"], [data-testid="file-input"]'),
      inputs: document.querySelectorAll("input").length,
      bodyHasDialog: /choose photo|book cover photo/i.test(document.body.innerText),
    }));
    console.log("after choose:", JSON.stringify(state));
    console.log("page text:", (await H.pageText(page)).slice(0, 400).replace(/\n/g, " | "));
    await H.shot(page, "debug-picker");
  } finally { await browser.close(); }
}
main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
