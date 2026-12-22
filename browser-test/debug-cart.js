/** Diagnose cart state + mk_add_to_cart RPC as the QA buyer. Usage: node debug-cart.js [bookId] */
const path = require("path");
const { createClient } = require(path.join(__dirname, "..", "node_modules", "@supabase", "supabase-js"));

const BOOK_ID = process.argv[2] || (require(path.join(__dirname, "qa-book.json")) || {}).id;

function envAnonKey() {
  const fs = require("fs");
  try {
    const txt = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
    const m = txt.match(/^EXPO_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {}
  return process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
}

(async () => {
  const sb = createClient("https://lxsfzqcicsqkucavkbjr.supabase.co", envAnonKey());
  const { error: ae } = await sb.auth.signInWithPassword({ email: "qa.merokitab+buyer@gmail.com", password: "MeroTest#2024" });
  if (ae) { console.log("LOGIN ERR", ae.message); process.exit(1); }
  const uid = (await sb.auth.getUser()).data.user.id;
  console.log("buyer uid:", uid, "book:", BOOK_ID);

  // What does the remote cart hold right now?
  const { data: cartRows, error: ce } = await sb.from("cart").select("*").eq("buyer_id", uid);
  console.log("remote cart rows:", cartRows ? JSON.stringify(cartRows) : "ERR " + ce.message);

  // Call the RPC exactly like the app does.
  const { data, error } = await sb.rpc("mk_add_to_cart", { p_book_id: BOOK_ID });
  console.log("mk_add_to_cart:", error ? "ERR " + error.message + " (code " + error.code + ")" : "OK " + JSON.stringify(data));

  const { data: after, error: ce2 } = await sb.from("cart").select("*").eq("buyer_id", uid);
  console.log("remote cart after:", after ? JSON.stringify(after) : "ERR " + ce2.message);
})();
