import { supabase } from "@/lib/supabase";

// Phone & WhatsApp OTP verification over Supabase (PostgreSQL + Auth + Edge Functions).
// Supports WhatsApp verification OTP, Direct WhatsApp chat dispatch, and standard SMS OTP.

export type PhoneOtpResult = {
  ok: boolean;
  message?: string;
};

/** Normalizes a user-typed number to E.164. Defaults bare local numbers to Nepal (+977). */
export function normalizePhoneToE164(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Keep digits and a single leading +
  let cleaned = trimmed.replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) {
    cleaned = "+" + cleaned.slice(1).replace(/\+/g, "");
  } else {
    cleaned = cleaned.replace(/\+/g, "");
  }
  const digits = cleaned.replace(/\D/g, "");
  if (!digits) return null;
  if (cleaned.startsWith("+")) {
    // E.164: 8–15 digits after the country-code +
    if (digits.length < 8 || digits.length > 15) return null;
    return "+" + digits;
  }
  // Local Nepali mobile: 98XXXXXXXX (10 digits starting with 9)
  if (/^9\d{9}$/.test(digits)) return "+977" + digits;
  // Already has country code but missing +
  if (digits.startsWith("977") && digits.length === 13) return "+" + digits;
  if (digits.length >= 8 && digits.length <= 15) return "+" + digits;
  return null;
}

function classifyPhoneError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes("rate limit") || text.includes("too many requests")) {
    return "Too many attempts. Please wait a minute and try again.";
  }
  if (text.includes("already registered") || text.includes("already in use") || text.includes("phone_number_exists")) {
    return "This phone number is already linked to another account.";
  }
  if (text.includes("invalid") && text.includes("phone")) {
    return "That phone number looks invalid. Include the country code, e.g. +97798XXXXXXXX.";
  }
  if (text.includes("expired") || text.includes("otp")) {
    return "That code is invalid or has expired. Request a new one.";
  }
  if (text.includes("sms") || text.includes("provider")) {
    return "SMS could not be sent right now. Please try again later or use WhatsApp verification.";
  }
  return message;
}

/** Starts a server-managed WhatsApp OTP challenge for the signed-in user. */
export async function sendWhatsAppOtp(phone: string): Promise<PhoneOtpResult> {
  const e164 = normalizePhoneToE164(phone);
  if (!e164) {
    return { ok: false, message: "Enter a valid phone number with country code, e.g. +97798XXXXXXXX." };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return { ok: false, message: "You need to be logged in to verify a phone number." };
  }

  try {
    const { data, error } = await supabase.functions.invoke("whatsapp-verify/send", {
      body: { phone: e164 },
    });
    if (error) return { ok: false, message: classifyPhoneError(error.message) };
    if (!data?.ok) return { ok: false, message: data?.message || "Unable to send WhatsApp code." };
    return { ok: true, message: data.message || "Verification code sent to your WhatsApp number." };
  } catch {
    return { ok: false, message: "WhatsApp verification is temporarily unavailable. Please try again later." };
  }
}

/**
 * Confirms the 6-digit WhatsApp verification code.
 * Upon verification, the server updates the phone and phone_verified_at fields and marks
 * the OTP as used in Supabase. Seller verification remains independent.
 */
export async function verifyWhatsAppOtpCode(phone: string, token: string): Promise<PhoneOtpResult> {
  const e164 = normalizePhoneToE164(phone);
  if (!e164) {
    return { ok: false, message: "The phone number is no longer valid. Go back and re-enter it." };
  }
  const cleanCode = token.replace(/\D/g, "");
  if (cleanCode.length !== 6) {
    return { ok: false, message: "Enter the complete 6-digit verification code." };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return { ok: false, message: "You need to be logged in to verify a phone number." };
  }
  try {
    const { data, error } = await supabase.functions.invoke("whatsapp-verify/verify", {
      body: { phone: e164, code: cleanCode },
    });
    if (error) return { ok: false, message: classifyPhoneError(error.message) };
    if (!data?.ok) return { ok: false, message: data?.message || "Incorrect verification code." };
    return { ok: true, message: data.message || "WhatsApp phone number verified successfully!" };
  } catch {
    return { ok: false, message: "WhatsApp verification is temporarily unavailable. Please try again later." };
  }
}

/** Sends the 6-digit SMS verification code to the given number for the signed-in user. */
export async function sendPhoneOtp(phone: string): Promise<PhoneOtpResult> {
  const e164 = normalizePhoneToE164(phone);
  if (!e164) {
    return { ok: false, message: "Enter a valid phone number with country code, e.g. +97798XXXXXXXX." };
  }
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return { ok: false, message: "You need to be logged in to verify a phone number." };
  }
  const { error } = await supabase.auth.updateUser({ phone: e164 });
  if (error) return { ok: false, message: classifyPhoneError(error.message) };
  return { ok: true };
}

/**
 * Confirms the SMS code. On success Supabase marks the auth user's phone as confirmed;
 * the caller persists phone + phone_verified on the public profile row.
 */
export async function verifyPhoneOtpCode(phone: string, token: string): Promise<PhoneOtpResult> {
  const e164 = normalizePhoneToE164(phone);
  if (!e164) {
    return { ok: false, message: "The phone number is no longer valid. Go back and re-enter it." };
  }
  const code = token.replace(/\D/g, "");
  if (code.length !== 6) {
    return { ok: false, message: "Enter the 6-digit code from the SMS." };
  }
  const { error } = await supabase.auth.verifyOtp({ phone: e164, token: code, type: "phone_change" });
  if (error) return { ok: false, message: classifyPhoneError(error.message) };

  const { data, error: syncError } = await supabase.functions.invoke("whatsapp-verify/sms-confirm", {
    body: { phone: e164 },
  });
  if (syncError) return { ok: false, message: classifyPhoneError(syncError.message) };
  if (!data?.ok) return { ok: false, message: data?.message || "The confirmed phone could not be saved." };
  return { ok: true };
}

