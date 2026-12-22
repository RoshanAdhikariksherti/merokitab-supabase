# MeroKitab — Edge Functions & Serverless Documentation

## 1. Edge Function Directory & Architecture

Supabase Edge Functions are written in TypeScript and executed on the Deno serverless edge runtime. They handle tasks requiring third-party API secret keys, server-side signature validation, payment webhooks, or push notification dispatch.

Location: `supabase/functions/`

| Function Name | Trigger | Secrets Required | Purpose |
|---|---|---|---|
| `esewa-verify` | HTTP POST (Payment Callback) | `ESEWA_MERCHANT_KEY`, `ESEWA_SECRET` | Verifies eSewa HMAC-SHA256 signature and settles order status. |
| `khalti-verify` | HTTP POST (Payment Callback) | `KHALTI_SECRET_KEY` | Calls Khalti Lookup API to confirm payment authenticity before marking order paid. |
| `send-fcm-push` | Database Webhook / HTTP POST | `FIREBASE_SERVICE_ACCOUNT_KEY` | Formats and sends FCM notification to target device tokens. |
| `generate-pdf-watermark`| HTTP POST | Internal / Service Role | Stamps buyer phone number and name onto purchased softcopy notes. |
| `send-otp-sms` | HTTP POST | `SPARROW_SMS_TOKEN` or Twilio | Sends 6-digit verification code to Nepali mobile numbers. |

---

## 2. Payment Verification Edge Function (`esewa-verify`)

```typescript
// Deno TypeScript Edge Function
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { crypto } from "https://deno.land/std@0.168.0/crypto/mod.ts";

serve(async (req) => {
  try {
    const { orderId, amount, transactionUuid, signature } = await req.json();

    // 1. Verify eSewa HMAC signature using secret key
    const secret = Deno.env.get("ESEWA_SECRET")!;
    const message = `total_amount=${amount},transaction_uuid=${transactionUuid},product_code=EPAYTEST`;
    
    // Hash computation ...
    // If signature matches:
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data, error } = await supabaseAdmin.rpc("mk_mark_order_paid", {
      p_order_id: orderId,
      p_transaction_id: transactionUuid,
      p_gateway: "esewa",
    });

    if (error) throw error;

    return new Response(JSON.stringify({ success: true, orderId }), {
      headers: { "Content-Type": "application/json" },
      status: 200,
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 400 });
  }
});
```

---

## 3. Client Invocation Pattern

Mobile client calls Edge Functions through `lib/supabase-data.ts` using the Supabase Functions client with an automatic 20-second timeout guard:

```typescript
export async function verifyPaymentWithEdgeFunction(payload: PaymentVerifyPayload) {
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Payment verification timed out")), 20000)
  );

  const fetchPromise = supabase.functions.invoke("esewa-verify", {
    body: payload,
  });

  const response = (await Promise.race([fetchPromise, timeoutPromise])) as any;
  if (response.error) throw response.error;
  return response.data;
}
```
