/** Dump buyer orders + order_items + QA book status. */
const path = require("path");
const { createClient } = require(path.join(__dirname, "..", "node_modules", "@supabase", "supabase-js"));
const fs = require("fs");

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
  await sb.auth.signInWithPassword({ email: "qa.merokitab+buyer@gmail.com", password: "MeroTest#2024" });
  const uid = (await sb.auth.getUser()).data.user.id;

  const { data: orders } = await sb.from("orders").select("id,order_number,delivery_status,payment_status,total_amount,created_at").eq("buyer_id", uid).order("created_at", { ascending: false }).limit(8);
  console.log("ORDERS:");
  (orders || []).forEach((o) => console.log(" ", o.order_number, o.delivery_status, o.payment_status, "Rs." + o.total_amount, o.created_at));

  if (orders && orders.length) {
    const ids = orders.map((o) => o.id);
    const { data: items, error } = await sb.from("order_items").select("order_id,book_id,title").in("order_id", ids);
    console.log("ITEMS:", error ? "ERR " + error.message : JSON.stringify(items));
  }

  const { data: book } = await sb.from("books").select("id,status").eq("id", "22751ccf-4536-4096-a19f-845dd082ade4").single();
  console.log("QA BOOK:", JSON.stringify(book));
})();
