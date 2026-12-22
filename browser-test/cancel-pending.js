/** Cancel ALL pending orders for the QA buyer via RPC and verify the QA book is active again. */
const path = require("path");
const { createClient } = require(path.join(__dirname, "..", "node_modules", "@supabase", "supabase-js"));
const fs = require("fs");

const QA_BOOK_ID = "22751ccf-4536-4096-a19f-845dd082ade4";

function envAnonKey() {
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
  if (ae) { console.log(JSON.stringify({ ok: false, error: "login: " + ae.message })); process.exit(1); }
  const uid = (await sb.auth.getUser()).data.user.id;

  // Also clear any remote cart rows so each test run starts from a clean cart.
  try { await sb.rpc("mk_clear_cart"); } catch {}

  const { data: pending } = await sb.from("orders").select("id,order_number").eq("buyer_id", uid).eq("delivery_status", "pending");
  const cancelled = [];
  for (const o of pending || []) {
    const { error } = await sb.rpc("mk_cancel_order", { p_order_id: o.id });
    if (error) { console.log(JSON.stringify({ ok: false, error: "cancel " + o.order_number + ": " + error.message })); process.exit(1); }
    cancelled.push(o.order_number);
  }
  const { data: book } = await sb.from("books").select("status").eq("id", QA_BOOK_ID).single();
  const ok = book && book.status === "active";
  console.log(JSON.stringify({ ok, cancelled, bookStatus: book ? book.status : "missing" }));
  process.exit(ok ? 0 : 1);
})();
