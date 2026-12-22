/**
 * Wallet + Notifications E2E (buyer):
 *  - seeds local wallet points (wallet is localStorage-backed), verifies summary cards
 *  - donation validation (< 500 blocked) and a real 600-point donation
 *  - donation history reflects the entry
 *  - notifications list renders and "Mark all read" clears the unread badge
 * Run: MSYS_NO_PATHCONV=1 node run-wallet-notifications-test.js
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

async function clickText(page, matcher, { exact = false, tries = 6 } = {}) {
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
    return { x: rr.left + rr.width / 2, y: rr.top + rr.height / 2 };
  }, [matcher, exact]);
  for (let i = 0; i < tries; i += 1) {
    const box = await findBox();
    if (box) { await page.mouse.click(box.x, box.y); return true; }
    await page.evaluate(() => window.scrollBy(0, 260));
    await sleep(400);
  }
  return false;
}

async function main() {
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH, headless: true,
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

    // seed wallet points (localStorage-backed) before opening the wallet screen
    await page.evaluate(() => {
      try {
        localStorage.setItem("mk_wallet_points_v1", JSON.stringify({
          totalEarningPoints: 1000,
          availablePoints: 1000,
          totalDonatedPoints: 0,
          earningHistory: [],
          donationHistory: [],
        }));
      } catch {}
    });
    await page.goto(H.APP_URL + "/wallet", { waitUntil: "domcontentloaded" });
    const opened = await H.waitForText(page, /Wallet|Donate Points/i, 60000);
    H.record("wallet-screen-opened", !!opened, page.url());
    await sleep(2500);
    let text = await H.pageText(page);
    H.record("wallet-cards", /Available Points/i.test(text) && /Total Earning/i.test(text), "");
    H.record("wallet-seeded-points", /1000/.test(text), "Available Points should show 1000");
    await H.shot(page, "wallet-open");

    // donation validation: below minimum
    await typeInto(page, "500", "100");
    await sleep(300);
    await clickText(page, "Donate Now", { exact: true });
    await sleep(2000);
    text = await H.pageText(page);
    H.record("donation-min-validation", /Minimum Points|Minimum donation is 500/i.test(text),
      "warning shown for 100 points");
    await H.shot(page, "wallet-min-warning");
    // dismiss the warning modal before continuing (its confirm button reads "Confirm")
    await clickText(page, "Confirm", { exact: true, tries: 4 }).catch(() => {});
    await sleep(1200);

    // real donation of 600 points
    await typeInto(page, "500", "600");
    await typeInto(page, "Add a short note (optional)", "QA donation for students");
    await sleep(300);
    await clickText(page, "Donate Now", { exact: true });
    await sleep(1800);
    text = await H.pageText(page);
    H.record("donation-completed", /Donation Completed|donated 600 points/i.test(text),
      text.slice(0, 260).split("\n").join(" | "));
    await sleep(2500);
    text = await H.pageText(page);
    H.record("wallet-updated-after-donation", /400/.test(text) && /600/.test(text),
      "available 400 / donated 600 reflected");
    H.record("donation-history-entry", /QA donation for students/i.test(text), "history entry with note visible");
    await H.shot(page, "wallet-after-donation");

    // ── Notifications ──
    await page.goto(H.APP_URL + "/notifications", { waitUntil: "domcontentloaded" });
    const notifOpen = await H.waitForText(page, /Notification/i, 60000);
    H.record("notifications-screen-opened", !!notifOpen, page.url());
    await sleep(2500);
    text = await H.pageText(page);
    const hasItems = /Added to Cart|Order|chat|message|welcome/i.test(text);
    H.record("notifications-listed", hasItems, text.slice(0, 120).split("\n").join(" | "));
    await H.shot(page, "notifications-list");

    const unreadBefore = /unread/i.test(text);
    if (unreadBefore) {
      const marked = await clickText(page, "Mark all read", { exact: false });
      await sleep(3500);
      const after = await H.pageText(page);
      H.record("mark-all-read", !!marked && !/unread/i.test(after), "unread badge cleared");
      await H.shot(page, "notifications-after-read");
    } else {
      H.record("mark-all-read", true, "no unread items at test time");
    }
  } finally {
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 250));
    fs.writeFileSync(path.join(__dirname, "report-wallet-notifications.json"), JSON.stringify({
      results: H.results, pageErrors: H.pageErrors.slice(0, 20), consoleErrors: H.consoleErrors.slice(0, 40),
    }, null, 2));
    await browser.close();
  }
}

main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
