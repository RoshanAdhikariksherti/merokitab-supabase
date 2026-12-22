const H = require("./harness");
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function typeInto(page, ph, val) {
  const el = await page.$(`input[placeholder="${ph}"]`);
  if (!el) throw new Error("input not found: " + ph);
  await el.click({ clickCount: 3 }); await el.type(val, { delay: 8 });
}
async function mouseClickText(page, label) {
  const box = await page.evaluate((lbl) => {
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const matches = els.filter((d) => (d.textContent || "").trim().toLowerCase() === lbl && d.offsetParent !== null);
    const btn = matches[matches.length - 1];
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, label.toLowerCase());
  if (!box) return false;
  await page.mouse.click(box.x, box.y);
  return true;
}
async function main() {
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox", "--window-size=460,920"] });
  try {
    const page = await H.newPage(browser);
    await page.setViewport({ width: 420, height: 880 });
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await mouseClickText(page, "Skip");
    await sleep(2000);
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(email|password)/i, 60000);
    await typeInto(page, "name@email.com", SELLER.email);
    await typeInto(page, "Min. 6 characters", SELLER.pass);
    await mouseClickText(page, "Login");
    await sleep(6000);
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Softcopy/i, 60000);
    const roles = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll("[role]")) {
        if (["switch","checkbox","button","slider"].includes(el.getAttribute("role"))) {
          const r = el.getBoundingClientRect();
          out.push({ role: el.getAttribute("role"), text: (el.textContent || "").slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y), visible: r.width > 0 });
        }
      }
      return out;
    });
    console.log("ROLES:", JSON.stringify(roles, null, 1));
    // click the Softcopy switch by coordinates
    const target = roles.filter((r) => r.role === "switch" && r.visible).pop();
    if (target) {
      await page.mouse.click(target.x + target.w / 2, target.y + target.h / 2);
      await sleep(1500);
      const text = await H.pageText(page);
      console.log("after switch click, has PDF section:", /PDF/i.test(text));
      console.log("price placeholder now:", await page.evaluate(() => {
        const el = Array.from(document.querySelectorAll("input")).find((i) => /free|9-29/i.test(i.placeholder));
        return el ? el.placeholder : "(still 200)";
      }));
    } else {
      console.log("no switch found");
    }
  } finally { await browser.close(); }
}
main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
