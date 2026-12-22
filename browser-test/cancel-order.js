/** Cancel a pending order as the QA buyer (frees the book reservation). Usage: node cancel-order.js <orderId> */
const path = require("path");
const { createClient } = require(path.join(__dirname, "..", "node_modules", "@supabase", "supabase-js"));

const orderId = process.argv[2];
if (!orderId) { console.log("usage: node cancel-order.js <orderId>"); process.exit(1); }

function envAnonKey() {
  const fs = require("fs");
  const envPath = path.join(__dirname, "..", ".env");
  try {
    const txt = fs.readFileSync(envPath, "utf8");
    const m = txt.match(/^EXPO_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {}
  return process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
}

(async () => {
  const url = "https://lxsfzqcicsqkucavkbjr.supabase.co";
  const anon = envAnonKey();
  if (!anon) { console.log("no anon key"); process.exit(1); }
  const sb = createClient(url, anon);
  const { error: ae } = await sb.auth.signInWithPassword({ email: "qa.merokitab+buyer@gmail.com", password: "MeroTest#2024" });
  if (ae) { console.log("LOGIN ERR", ae.message); process.exit(1); }
  const { data, error } = await sb.rpc("mk_cancel_order", { p_order_id: orderId });
  console.log("cancel:", error ? "ERR " + error.message : "OK", typeof data === "object" ? JSON.stringify(data) : data);
})();
