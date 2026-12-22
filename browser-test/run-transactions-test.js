/**
 * Transaction History screen E2E: buyer opens /transactions, checks the summary
 * cards (Total / Completed / Total Spent), the order cards, and exercises the
 * Print / Download statement modal (expo-print on web — graceful degradation).
 * Run: MSYS_NO_PATHCONV=1 node run-transactions-test.js
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024" };

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function typeInto(page, ph, val) {
  const ok = await page.evaluate((args) => {
    const [phv, v] = args;
    const el = document.querySelector(`input[placeholder="${phv}"], textarea[placeholder="${phv}"]`);
    if (!el) return false;
    el.focus();
    const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, [ph, val]);
  if (!ok) throw new Error(`field not found: ${ph}`);
}

async function scrollClick(page, matcher, { exact = false } = {}) {
  const findBox = () => page.evaluate((args) => {
    const [src, ex] = args;
    const bare = src.replace(/^\^/, "").replace(/\$$/, "");
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const matches = els.filter((d) => {
      const t = (d.textContent || "").trim();
      return t && (ex ? t.toLowerCase() === bare.toLowerCase() : r.test(t)) && d.offsetParent !== null;
    });
    const btn = matches[matches.length - 1];
    if (!btn) return null;
    const target = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
    target.scrollIntoView({ block: "center" });
    const rr = target.getBoundingClientRect();
    return { x: rr.left + rr.width / 2, y: rr.top + rr.height / 2, text: (btn.textContent || "").trim().slice(0, 60) };
  }, [matcher, exact]);

  for (let i = 0; i < 6; i += 1) {
    const box = await findBox();
    if (box) {
      await page.mouse.click(box.x, box.y);
      return box.text;
    }
    await page.evaluate(() => window.scrollBy(0, 260));
    await sleep(400);
  }
  return null;
}

async function main() {
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  try {
    const page = await H.newPage(browser);
    page.setDefaultTimeout(120000);

    // login buyer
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
    H.record("buyer-login", true, page.url());

    // open transaction history
    await page.goto(H.APP_URL + "/transactions", { waitUntil: "domcontentloaded" });
    const ok = await H.waitForText(page, /Transaction History/i, 60000);
    H.record("transactions-screen", !!ok, page.url());
    await sleep(2500);
    const text = await H.pageText(page);

    // summary cards
    H.record("summary-total-card", /Total/i.test(text), "");
    H.record("summary-completed-card", /Completed/i.test(text), "");
    H.record("summary-total-spent", /Total Spent/i.test(text), (text.match(/Total Spent/) ? "present" : "missing"));

    // order cards
    const orderCards = (text.match(/Order #/g) || []).length;
    H.record("order-cards-listed", orderCards > 0, orderCards + " order cards");

    // status text appears for orders
    H.record("order-status-badge", /Pending|Cancelled|Confirmed|Delivered/i.test(text), "");

    // payment method + totals visible
    H.record("payment-method-shown", /ESEWA|KHALTI/i.test(text), "");
    await H.shot(page, "transactions-screen");

    // statement modal
    const stmtBtn = await scrollClick(page, "Print / Download Statement", { exact: false });
    await sleep(1500);
    const modalText = await H.pageText(page);
    const modalOpen = /Print Statement|Download Statement|Transaction Statement/i.test(modalText);
    H.record("statement-modal-opened", !!stmtBtn && modalOpen, (stmtBtn || "btn not found") + " | modal: " + (modalOpen ? "open" : "closed"));
    await H.shot(page, "transactions-statement-modal");

    if (modalOpen) {
      // print statement first (download may close the modal on success)
      const pr = await scrollClick(page, "Print Statement", { exact: true });
      await sleep(3000);
      const afterPr = await H.pageText(page);
      H.record("print-statement-handled", !!pr, "clicked: " + !!pr + " | " +
        (afterPr.match(/Print dialog opened|unavailable[^\n]*|not supported[^\n]*|Failed[^\n]*/i) || ["no visible toast"])[0]);
      await H.shot(page, "transactions-after-print");

      // download statement (expo-print on web — may gracefully fail with a toast)
      const dl = await scrollClick(page, "Download Statement", { exact: false });
      await sleep(2500);
      const afterDl = await H.pageText(page);
      H.record("download-statement-handled", !!dl, "clicked: " + !!dl + " | " +
        (afterDl.match(/PDF Ready|PDF generated|PDF saved[^\n]*|unavailable[^\n]*|not supported[^\n]*|Failed[^\n]*/i) || ["no visible toast"])[0]);
      await H.shot(page, "transactions-after-download");
    }

    fs.writeFileSync(path.join(__dirname, "report-transactions.json"), JSON.stringify({
      results: H.results, pageErrors: H.pageErrors.slice(0, 20), consoleErrors: H.consoleErrors.slice(0, 40),
    }, null, 2));
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 250));
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error("FATAL:", e); process.exit(1); });
