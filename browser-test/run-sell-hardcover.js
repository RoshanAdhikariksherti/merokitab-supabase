/**
 * Sell flow (hardcover, no media): login as QA Seller, fill the form with a
 * condition + category + pickup address, submit, and verify the listing lands
 * in the catalog. Media uploads belong to a separate workstream.
 * Run: MSYS_NO_PATHCONV=1 node run-sell-hardcover.js
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
const TITLE = "QA Hardy Boys Hardcover " + Date.now().toString().slice(-5);
const PRICE = "250";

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

/** Find deepest element by text (or selector), scrollIntoView, real mouse click. */
async function scrollClick(page, matcher, { exact = false } = {}) {
  const findBox = () => page.evaluate((args) => {
    const [src, ex] = args;
    let target = null;
    if (src.startsWith("SELECT:")) {
      target = document.querySelector(src.slice(6));
      if (!target) return null;
    } else {
      const r = new RegExp(src, "i");
      const bare = src.replace(/^\^/, "").replace(/\$$/, "");
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const matches = els.filter((d) => {
        const t = (d.textContent || "").trim();
        return t && (ex ? t.toLowerCase() === bare.toLowerCase() : r.test(t)) && d.offsetParent !== null;
      });
      const btn = matches[matches.length - 1];
      if (!btn) return null;
      target = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
    }
    target.scrollIntoView({ block: "center" });
    const rect = target.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, [matcher, exact]);
  const box1 = await findBox();
  if (!box1) return false;
  await sleep(700);
  const box2 = await findBox();
  if (!box2) return false;
  await page.mouse.click(box2.x, box2.y);
  return true;
}

async function logPrice(page, tag) {
  const v = await page.evaluate(() => {
    const el = document.querySelector('input[placeholder="200"], input[placeholder="1 (Free) or 9-29"]');
    return el ? el.value : "(no price input)";
  });
  H.log("[price after " + tag + "]", JSON.stringify(v));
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

    // login
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await scrollClick(page, "^Skip$", { exact: true });
    await sleep(2500);
    await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
    await typeInto(page, "name@email.com", SELLER.email);
    await sleep(400);
    await typeInto(page, "Min. 6 characters", SELLER.pass);
    const loginBox = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      if (!btn) return null;
      const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(loginBox.x, loginBox.y);
    await H.waitForText(page, /Namaste|Complete your profile/i, 60000);
    H.record("seller-login", true, page.url());

    // sell screen
    await page.evaluate(() => { try { localStorage.removeItem("mk_sell_draft_v1"); } catch {} });
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Book Details|Book Title/i, 60000);
    H.record("sell-screen-open", true);
    // Let the draft autosave hydration and first layout settle before typing,
    // otherwise early keystrokes can race the first controlled re-render.
    await sleep(2500);

    // fill form
    await typeInto(page, "e.g. Muna Madan", TITLE);
    await typeInto(page, "e.g. Laxmi Prasad", "QA Author");
    await typeInto(page, "200", PRICE);
    await logPrice(page, "price-typed");
    await typeInto(page, "Describe the book condition, edition, highlights, and selling reason.",
      "A well kept hardcover edition listed by the automated QA suite for end-to-end verification of the MeroKitab marketplace flows and checkout path.");

    await logPrice(page, "description-typed");
    // condition: Good (condition rows appear for hardcover)
    const condOk = await scrollClick(page, "^Good$", { exact: true });
    await logPrice(page, "condition-clicked");
    H.record("sell-condition-selected", !!condOk);

    // category: open the dropdown first, then pick Science. Some RN-web
    // Pressables respond to synthetic clicks, others need real pointer
    // sequences — try both and verify the rows appear.
    const opened = await scrollClick(page, "Select one or more categories", { exact: false });
    let catVisible = await H.waitForText(page, /Fiction/, 4000).catch(() => null);
    if (!catVisible) {
      await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll("div,button,span,a"));
        const m = els.filter((d) => /Select one or more categories/i.test(d.textContent || "") && d.offsetParent !== null);
        const btn = m[m.length - 1];
        const target = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
        for (const type of ["pointerdown", "pointerup"]) {
          target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0 }));
        }
        target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
      catVisible = await H.waitForText(page, /Fiction/, 5000).catch(() => null);
    }
    H.record("sell-category-dropdown-open", !!catVisible, "rows visible: " + !!catVisible);
    const catOk = catVisible ? await scrollClick(page, "^Science$", { exact: true }) : false;
    H.record("sell-category-selected", !!catOk);
    await logPrice(page, "category-clicked");

    await logPrice(page, "before-pickup");
    // pickup address (geolocation absent in headless; placeholder changed recently)
    const pickFilled = await typeInto(page, "Required when exact location is unavailable", "QA Suite, Jhamsikhel, Lalitpur").then(() => true).catch(() => false);
    if (!pickFilled) {
      await typeInto(page, "e.g. House no., landmark, tole", "QA Suite, Jhamsikhel, Lalitpur").catch(() => H.log("pickup field not found"));
    }
    await H.shot(page, "sell-hardcover-filled");

    await logPrice(page, "before-submit");
    // submit -> (validation warning | confirm dialog) -> create
    const submitOk = await scrollClick(page, "Add to Listing", { exact: true });
    H.record("sell-submit-clicked", !!submitOk);
    await sleep(2200);
    const dialogText = await H.pageText(page);
    const dialogType = /Listing not ready/i.test(dialogText) ? "validation-warning"
      : /Before Uploading/i.test(dialogText) ? "before-upload" : "none";
    H.record("sell-dialog-shown", dialogType !== "none", "dialog: " + dialogType + " " + (dialogText.match(/Listing not ready[\s\S]{0,120}/) || [""])[0].split(String.fromCharCode(10)).join(" | "));
    if (dialogType === "before-upload") {
      const continueOk = await scrollClick(page, "^Continue$", { exact: true });
      H.record("sell-confirm-continue", !!continueOk);
    } else {
      H.record("sell-confirm-continue", false, "no Before Uploading dialog (" + dialogType + ")");
      await H.shot(page, "sell-dialog-state");
    }

    const outcome = await H.waitForText(page, /(Book Listed|live and visible|Listing Failed|Listing not ready|Failed)/i, 90000);
    await sleep(2500);
    await H.shot(page, "sell-hardcover-result");
    H.record("sell-listing-created", /Book Listed|live and visible/i.test(outcome || ""),
      (outcome || "timeout").slice(0, 120).replace(/\n/g, " | "));

    // verify in catalog
    const ANON = Object.fromEntries(
      fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8").split(/\r?\n/)
        .filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
    ).EXPO_PUBLIC_SUPABASE_ANON_KEY;
    const res = await fetch("https://lxsfzqcicsqkucavkbjr.supabase.co/rest/v1/rpc/mk_search_books", {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json", Authorization: "Bearer " + ANON },
      body: JSON.stringify({ p_page: 1, p_limit: 10, p_category: null, p_condition: null, p_search: TITLE.slice(0, 25), p_softcopy_only: false, p_sort: null, p_lat: null, p_lng: null }),
    });
    const catalog = await res.json().catch(() => ({}));
    const book = (catalog.books || []).find((b) => String(b.title || "").includes(TITLE.slice(0, 20)));
    H.record("sell-listing-in-catalog", !!book, JSON.stringify((catalog.books || []).map((b) => ({ t: b.title, p: b.price }))).slice(0, 200));
    if (book) {
      fs.writeFileSync(path.join(__dirname, "qa-book.json"), JSON.stringify(book, null, 2));
      H.log("QA book:", book.id, book.title, "price:", book.price);
    }
  } finally {
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 220));
    if (H.pageErrors.length) { H.log("Page errors:"); H.pageErrors.slice(0, 8).forEach((e) => H.log(" -", e.slice(0, 250))); }
    fs.writeFileSync(path.join(__dirname, "report-sell-hardcover.json"), JSON.stringify({
      results: H.results, pageErrors: H.pageErrors.slice(0, 20), consoleErrors: H.consoleErrors.slice(0, 40),
    }, null, 2));
    await browser.close();
  }
}

main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
