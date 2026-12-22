/** Dump the MUI chooser dialog buttons HTML to find the real confirm button. */
const H = require("./harness");
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function typeInto(page, ph, val) {
  const el = await page.$(`input[placeholder="${ph}"]`);
  if (!el) throw new Error("input not found: " + ph);
  await el.click({ clickCount: 3 }); await el.type(val, { delay: 8 });
}
async function deepestClick(page, re) {
  return page.evaluate((src) => {
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const matches = els.filter((d) => r.test((d.textContent || "").trim()));
    const btn = matches[matches.length - 1];
    const clickable = btn && (btn.closest('[role="button"]') || btn);
    if (clickable) { clickable.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); return true; }
    return false;
  }, re);
}
async function main() {
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await H.newPage(browser);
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
    await deepestClick(page, "tap to upload");
    await sleep(1500);
    const info = await page.evaluate(() => {
      // All leaf elements whose exact text is Choose Photo / Cancel, with clickable ancestors.
      const leaves = Array.from(document.querySelectorAll("div,span,button,a")).filter((d) =>
        /^(choose photo|cancel)$/i.test((d.textContent || "").trim()) && d.children.length === 0
      );
      const rows = Array.from(document.querySelectorAll("div")).filter((d) => {
        const t = d.textContent || "";
        return /choose photo/i.test(t) && /cancel/i.test(t) &&
          !Array.from(d.children).some((c) => /choose photo/i.test(c.textContent || "") && /cancel/i.test(c.textContent || ""));
      });
      return {
        leaves: leaves.map((d) => {
          let chain = [];
          let cur = d;
          for (let i = 0; i < 6 && cur; i++) { chain.push(cur.tagName + (cur.getAttribute("tabindex") !== null ? "[tabindex]" : "") + (cur.getAttribute("role") ? "[role=" + cur.getAttribute("role") + "]" : "")); cur = cur.parentElement; }
          return chain.join(" > ");
        }),
        rowHtml: rows.length ? rows[0].outerHTML.slice(0, 3000) : "not found",
      };
    });
    console.log("LEAVES:\n" + info.leaves.join("\n"));
    console.log("\nROW HTML:\n" + info.rowHtml);
  } finally { await browser.close(); }
}
main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
