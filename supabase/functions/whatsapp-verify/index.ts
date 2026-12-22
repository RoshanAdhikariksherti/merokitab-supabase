import {
  authenticateUser,
  callRpc,
  errorResponse,
  jsonResponse,
  optionalEnv,
  preflight,
  requiredEnv,
  routePath,
  serviceHeaders,
} from "../_shared/supabase.ts";

function generateOtp(): string {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return String(100000 + (value[0] % 900000));
}

async function hashOtp(userId: string, phone: string, code: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(requiredEnv("WHATSAPP_OTP_SECRET")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${userId}:${phone}:${code}`),
  );
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (cleaned.startsWith("+") && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  if (/^9\d{9}$/.test(digits)) return `+977${digits}`;
  if (digits.startsWith("977") && digits.length === 13) return `+${digits}`;
  return null;
}

async function sendWhatsApp(phone: string, code: string): Promise<void> {
  const token = optionalEnv("WHATSAPP_API_TOKEN");
  const phoneId = optionalEnv("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) throw new Error("WhatsApp delivery is not configured");

  const response = await fetch(`https://graph.facebook.com/v18.0/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone.slice(1),
      type: "text",
      text: { body: `Your MeroKitab WhatsApp verification code is: ${code}. Valid for 10 minutes.` },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("WhatsApp message could not be delivered");
}

async function saveVerifiedPhone(userId: string, phone: string): Promise<void> {
  const baseUrl = requiredEnv("SUPABASE_URL").replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/rest/v1/users?id=eq.${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: serviceHeaders({ Prefer: "return=representation" }),
    body: JSON.stringify({
      phone,
      phone_verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) throw new Error("Verified phone could not be saved");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Verified phone could not be saved");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized. Please log in to verify your phone number.", 401);

  const action = routePath(req, "whatsapp-verify")[0] || "send";
  try {
    const body = (await req.json().catch(() => ({}))) as { phone?: string; code?: string };
    const phone = normalizePhone(String(body.phone || ""));
    if (!phone) return errorResponse("Enter a valid phone number with country code.");

    if (action === "send") {
      const code = generateOtp();
      const codeHash = await hashOtp(auth.userId, phone, code);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const issued = await callRpc<boolean>("mk_whatsapp_otp_issue", {
        p_user_id: auth.userId,
        p_phone: phone,
        p_code_hash: codeHash,
        p_expires_at: expiresAt,
      });
      if (!issued) return errorResponse("Please wait before requesting another code.", 429);

      try {
        await sendWhatsApp(phone, code);
      } catch {
        await callRpc<boolean>("mk_whatsapp_otp_cancel", { p_user_id: auth.userId }).catch(() => false);
        return errorResponse("WhatsApp delivery is unavailable. Please try again later.", 503);
      }
      return jsonResponse({ ok: true, message: "Verification code sent to your WhatsApp number." });
    }

    if (action === "verify") {
      const code = String(body.code || "").trim();
      if (!/^\d{6}$/.test(code)) return errorResponse("Please enter a valid 6-digit verification code.");
      const codeHash = await hashOtp(auth.userId, phone, code);
      const verified = await callRpc<boolean>("mk_whatsapp_otp_verify", {
        p_user_id: auth.userId,
        p_phone: phone,
        p_code_hash: codeHash,
      });
      if (!verified) return errorResponse("Invalid or expired verification code.", 400);
      return jsonResponse({ ok: true, message: "WhatsApp number verified successfully!" });
    }

    if (action === "sms-confirm") {
      const response = await fetch(
        `${requiredEnv("SUPABASE_URL").replace(/\/+$/, "")}/auth/v1/admin/users/${encodeURIComponent(auth.userId)}`,
        { headers: serviceHeaders() },
      );
      if (!response.ok) throw new Error("Unable to confirm the Auth phone number");
      const result = await response.json() as { phone?: string; phone_confirmed_at?: string | null };
      if (normalizePhone(result.phone || "") !== phone || !result.phone_confirmed_at) {
        return errorResponse("The SMS phone number is not confirmed.", 403);
      }
      await saveVerifiedPhone(auth.userId, phone);
      return jsonResponse({ ok: true, message: "SMS phone number verified successfully!" });
    }

    return errorResponse("Invalid action route", 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Phone verification failed";
    return errorResponse(message, 500);
  }
});
