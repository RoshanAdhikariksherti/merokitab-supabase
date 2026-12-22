/** Debug: chat send mechanics — does testID selector exist, does typed text reach React state, is the send button enabled? */
const H = require("./harness");
const path = require("path");
const fs = require("fs");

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
  return ok;
}

(async () => {
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH, headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  const page = await H.newPage(browser);
  try {
    // reuse an existing session: login
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
    await typeInto(page, "name@email.com", "qa.merokitab+buyer@gmail.com");
    await sleep(300);
    await typeInto(page, "Min. 6 characters", "MeroTest#2024");
    const box = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await H.waitForText(page, /Namaste|Complete your profile/i, 60000);

    require("child_process").execSync("node " + path.join(__dirname, "cancel-pending.js"), { stdio: "ignore" });
    const qaBook = JSON.parse(fs.readFileSync(path.join(__dirname, "qa-book.json"), "utf8"));
    await page.goto(H.APP_URL + "/book/" + qaBook.id, { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Chat with Seller/i, 60000);

    // click Chat with Seller
    const clicked = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const m = els.filter((d) => (d.textContent || "").trim() === "Chat with Seller" && d.offsetParent !== null);
      const btn = m[m.length - 1];
      if (!btn) return false;
      const t = btn.closest('[role="button"]') || btn;
      t.scrollIntoView({ block: "center" });
      const r = t.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (clicked) await page.mouse.click(clicked.x, clicked.y);
    await H.waitForText(page, /Type your message/i, 60000);
    console.log("chat url:", page.url());

    // type the message
    const typed = await typeInto(page, "Type your message...", "debug chat message 001");
    console.log("typed:", typed);

    const probe = await page.evaluate(() => {
      const inp = document.querySelector('input[placeholder="Type your message..."]');
      const send = document.querySelector('[data-testid="chat-send-button"]');
      const sendAll = Array.from(document.querySelectorAll('[data-testid]')).map((e) => e.getAttribute("data-testid")).slice(0, 30);
      return {
        inputValue: inp ? inp.value : null,
        sendExists: !!send,
        sendDisabled: send ? send.getAttribute("aria-disabled") : "n/a",
        testids: sendAll,
      };
    });
    console.log("PROBE:", JSON.stringify(probe, null, 2));

    if (probe.sendExists) {
      const send = await page.$('[data-testid="chat-send-button"]');
      await send.click();
      await sleep(3000);
      const text = await H.pageText(page);
      console.log("after send, page contains msg?", text.includes("debug chat message 001"));
      console.log("PAGE TEXT (300):", text.slice(0, 300).split("\n").join(" | "));
    }
    await H.shot(page, "debug-chat-send");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error("CRASH:", e.message); process.exit(1); });
