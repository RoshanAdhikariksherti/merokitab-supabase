/**
 * Isolated realtime probe (no app): buyer subscribes to postgres_changes on `messages`,
 * seller sends a message via RPC — does the buyer's channel receive the INSERT?
 * Decouples "app bug" from "Supabase realtime service/publication issue".
 */
const path = require("path");
const { createClient } = require(path.join(__dirname, "..", "node_modules", "@supabase", "supabase-js"));
const fs = require("fs");

const CHAT_ID = "d4f4d7e0-4bdc-4c45-b40e-31848fb6bffd";
const MARK = "realtime probe " + Date.now().toString().slice(-4);

function anonKey() {
  const txt = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
  return txt.match(/^EXPO_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m)[1].trim().replace(/^["']|["']$/g, "");
}

(async () => {
  const url = "https://lxsfzqcicsqkucavkbjr.supabase.co";
  const anon = anonKey();

  // EXACT app client shape (lib/supabase.ts): same realtime params.
  const buyer = createClient(url, anon, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  await buyer.auth.signInWithPassword({ email: "qa.merokitab+buyer@gmail.com", password: "MeroTest#2024" });
  const uid = (await buyer.auth.getUser()).data.user.id;

  const statuses = [];
  const events = [];
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const channel = buyer
    .channel(`mk:chat-mux:${uid}:${nonce}`, {
      config: { broadcast: { self: false }, presence: { key: uid } },
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
      events.push(payload.new);
      console.log("EVENT RECEIVED:", JSON.stringify(payload.new).slice(0, 160));
    })
    .subscribe((status, err) => {
      statuses.push(status);
      console.log("CHANNEL STATUS:", status, err ? String(err).slice(0, 160) : "");
    });
  // mimic the app: track presence once subscribed
  setTimeout(() => { void channel.track({ userId: uid, onlineAt: new Date().toISOString() }); }, 3000);

  await new Promise((r) => setTimeout(r, 5000));

  // seller sends a message through the same RPC the app uses
  const seller = createClient(url, anon);
  await seller.auth.signInWithPassword({ email: "qa.merokitab+seller@gmail.com", password: "MeroTest#2024" });
  const { data, error } = await seller.rpc("mk_send_chat_message", {
    p_chat_id: CHAT_ID,
    p_content: MARK,
    p_message_type: "text",
    p_reply_to_message_id: null,
  });
  console.log("send via RPC:", error ? "ERR " + error.message : "OK " + JSON.stringify(data).slice(0, 100));

  // wait up to 20s for the event
  for (let i = 0; i < 20 && !events.length; i += 1) await new Promise((r) => setTimeout(r, 1000));

  console.log("\nRESULT:", events.length
    ? "REALTIME WORKS — postgres_changes delivered in " + (Date.now() - (globalThis.t0 || 0)) + "ms"
    : "REALTIME BROKEN — no INSERT event after 20s (statuses: " + statuses.join(", ") + ")");
  buyer.removeChannel(channel);
  process.exit(events.length ? 0 : 2);
})();
