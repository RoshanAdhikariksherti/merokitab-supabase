/** Focused checkout debug: select eSewa, click Pay Now, dump everything. */
const H = require("./harness");
const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024" };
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
async function scrollClick(page, matcher) {
  const findBox = () => page.evaluate((src) => {
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const matches = els.filter((d) => {
      const t = (d.textContent || "").trim();
      return t && r.test(t) && d.offsetParent !== null;
    });
    const btn = matches[matches.length - 1];
    if (!btn) return null;
    const target = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
    target.scrollIntoView({ block: "center" });
    const rect = target.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, matcher);
  const box1 = await findBox();
  if (!box1) return false;
  await sleep(700);
  const box2 = await findBox();
  if (!box2) return false;
  await page.mouse.click(box2.x, box2.y);
  return true;
}
async function main() {
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox", "--window-size=460,920"] });
  try {
    const page = await H.newPage(browser);
    await page.setViewport({ width: 420, height: 880 });
    const apiCalls = [];
    page.on("response", (res) => {
      const u = res.url();
      if (u.includes("supabase.co") && /rpc|functions/.test(u)) {
        apiCalls.push(res.status() + " " + u.split("/v1")[1].slice(0, 70));
      }
    });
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
    await page.goto(H.APP_URL + "/checkout", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Select Payment/i, 60000);
    await sleep(2500);
    const sel = await scrollClick(page, "Nepal's most popular digital wallet");
    await sleep(1500);
    const payEnabled = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "pay now" && d.offsetParent !== null);
      if (!m.length) return null;
      const target = m[m.length - 1].closest('[role="button"]') || m[m.length - 1].closest("[tabindex]") || m[m.length - 1];
      return target.getAttribute("aria-disabled") !== "true";
    });
    console.log("esewa selected:", sel, "| pay enabled:", payEnabled);
    apiCalls.length = 0;
    const popupPromise = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 25000);
      page.once("popup", (p) => { clearTimeout(timer); resolve(p); });
    });
    const payClicked = await scrollClick(page, "^Pay Now$");
    console.log("pay clicked:", payClicked);
    const popup = await popupPromise;
    console.log("POPUP:", popup ? popup.url().slice(0, 140) : "none");
    await sleep(8000);
    const text = await H.pageText(page);
    console.log("AFTER PAY FULL:", text.split("\n").join(" | ").slice(0, 1100));
    if (popup) {
      try {
        await popup.setViewport({ width: 480, height: 900 });
        console.log("POPUP TEXT:", (await popup.evaluate(() => document.body.innerText.slice(0, 400))).split("\n").join(" | "));
        await popup.screenshot({ path: "screenshots/debug-gateway.png" });
      } catch (e) { console.log("popup read err:", e.message); }
    }
    console.log("API CALLS SINCE PAY:\n" + apiCalls.join("\n"));
    await H.shot(page, "debug-after-pay-full");
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
