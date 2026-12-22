/** Debug: dump innerText of a given route. Usage: node debug-route.js /notifications */
const H = require("./harness");

async function main() {
  const route = process.argv[2] || "/";
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await H.newPage(browser);
    page.setDefaultTimeout(120000);
    await page.goto(H.APP_URL + route, { waitUntil: "domcontentloaded", timeout: 180000 });
    await new Promise((r) => setTimeout(r, 6000));
    const text = await H.pageText(page);
    console.log("=== URL:", page.url());
    console.log("=== TEXT (first 1500 chars) ===");
    console.log(text.slice(0, 1500));
    await H.shot(page, "debug-" + route.replace(/[^a-z0-9]/gi, "_"));
    const errors = H.consoleErrors.slice(0, 10);
    if (errors.length) console.log("\n=== CONSOLE ===\n" + errors.join("\n"));
    const perr = H.pageErrors.slice(0, 5);
    if (perr.length) console.log("\n=== PAGE ERRORS ===\n" + perr.join("\n"));
  } finally {
    await browser.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
