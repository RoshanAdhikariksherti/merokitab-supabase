const H = require("./harness");
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function setField(page, ph, val) {
  return page.evaluate((args) => {
    const [phv, v] = args;
    const el = document.querySelector(`input[placeholder="${phv}"], textarea[placeholder="${phv}"]`);
    if (!el) return false;
    el.focus();
    const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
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
    await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); localStorage.removeItem("mk_sell_draft_v1"); } catch {} });
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
    await setField(page, "name@email.com", SELLER.email);
    await setField(page, "Min. 6 characters", SELLER.pass);
    const box = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await H.waitForText(page, /Namaste|Complete your profile/i, 60000);
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Book Details|Book Title/i, 60000);
    await sleep(2500);
    await setField(page, "e.g. Muna Madan", "QA Debug Title 2");
    await sleep(300);
    await setField(page, "e.g. Laxmi Prasad", "QA Author");
    await sleep(300);
    await setField(page, "200", "250");
    await sleep(800);
    const state = await page.evaluate(() => ({
      title: document.querySelector('input[placeholder="e.g. Muna Madan"]').value,
      author: document.querySelector('input[placeholder="e.g. Laxmi Prasad"]').value,
      price: document.querySelector('input[placeholder="200"]').value,
      preview: (document.body.innerText.match(/Rs\. [^\n]{0,12}/) || [""])[0],
    }));
    console.log("RESULT:", JSON.stringify(state));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
