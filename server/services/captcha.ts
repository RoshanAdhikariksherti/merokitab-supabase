/**
 * @module captcha
 * Cloudflare Turnstile CAPTCHA verification service.
 * When TURNSTILE_SECRET_KEY is set, verifies the captchaToken from the client.
 * In development, if not configured, passes through silently.
 */
import logger from "../utils/logger";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY?.trim() || "";
const CAPTCHA_REQUIRED = process.env.CAPTCHA_REQUIRED === "true" || (IS_PRODUCTION && !!TURNSTILE_SECRET_KEY);
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const CAPTCHA_TIMEOUT_MS = 10_000;

export interface CaptchaResult {
  success: boolean;
  error?: string;
}

/**
 * Verify a Cloudflare Turnstile CAPTCHA token.
 * @param token - The turnstile response token from the client
 * @param remoteIp - Optional client IP for additional verification
 * @returns CaptchaResult indicating success or failure
 */
export async function verifyCaptcha(token: string | undefined, remoteIp?: string): Promise<CaptchaResult> {
  // If CAPTCHA is not required (dev without key), pass through
  if (!CAPTCHA_REQUIRED || !TURNSTILE_SECRET_KEY) {
    if (IS_PRODUCTION && !TURNSTILE_SECRET_KEY) {
      logger.warn("CAPTCHA verification skipped: TURNSTILE_SECRET_KEY not configured in production");
    }
    return { success: true };
  }

  // Token is required when CAPTCHA is enabled
  if (!token || !token.trim()) {
    return { success: false, error: "CAPTCHA verification required" };
  }

  try {
    const body: Record<string, string> = {
      secret: TURNSTILE_SECRET_KEY,
      response: token.trim(),
    };
    if (remoteIp) body.remoteip = remoteIp;

    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(CAPTCHA_TIMEOUT_MS),
    });

    const data = await response.json() as { success?: boolean; "error-codes"?: string[] };

    if (data.success) {
      return { success: true };
    }

    const errorCodes = data["error-codes"] || [];
    logger.warn("CAPTCHA verification failed", { errorCodes });
    return { success: false, error: "CAPTCHA verification failed. Please try again." };
  } catch (error) {
    logger.error("CAPTCHA verification error", { error: error instanceof Error ? error.message : error });
    // On timeout or network error, fail open in dev, fail closed in production
    if (IS_PRODUCTION) {
      return { success: false, error: "CAPTCHA verification service unavailable" };
    }
    return { success: true };
  }
}
