/**
 * Chat message policy for MeroKitab.
 *
 * Links, one-time-password style codes and obvious spam are rejected before anything reaches the
 * server. The checks are intentionally conservative: ordinary book enquiries, prices and short
 * messages must keep working, while the patterns below cover the shapes spammers use.
 */

export const CHAT_POLICY_MESSAGE =
  "Sorry, your message looks like spam. Failed to send due to MeroKitab policy and rules.";

export type ChatPolicyReason = "link" | "otp" | "spam";

export type ChatPolicyResult =
  | { allowed: true }
  | { allowed: false; reason: ChatPolicyReason; message: string };

/** Raised by the central send/edit path so no screen can bypass the policy. */
export class ChatPolicyError extends Error {
  readonly reason: ChatPolicyReason;

  constructor(reason: ChatPolicyReason, message: string = CHAT_POLICY_MESSAGE) {
    super(message);
    this.name = "ChatPolicyError";
    this.reason = reason;
    Object.setPrototypeOf(this, ChatPolicyError.prototype);
  }
}

// http(s):// and www. links, plus bare domains such as example.com, t.me/x or wa.me/98...
const LINK_PATTERN =
  /\b(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|np|co|me|ly|app|xyz|info|online|site|shop|link|in|uk|us|ru|cn|de|ai|dev|store|club|live|tv|biz|pro)\b(?:\/[^\s]*)?/i;
// Spammers write "example[dot]com" or "example . com" to evade simple filters.
const OBFUSCATED_LINK_PATTERN =
  /\b[a-z0-9][a-z0-9-]*\s*(?:\[dot\]|\(dot\)|\[\.\]|\(\.\))\s*(?:com|net|org|io|np|co|me|ly|app|xyz|info|online|site|shop|link)\b/i;
const SPACED_DOT_LINK_PATTERN =
  /\b[a-z0-9][a-z0-9-]*\s+\.\s+(?:com|net|org|io|np|co|me|ly|app|xyz|info|online|site|shop|link|in|uk|us|ru|cn|de|ai|dev|store|club|live|tv|biz|pro)\b/i;
// A standalone 6-digit code. The lookahead keeps 10-digit phone numbers from matching a slice.
const SIX_DIGIT_CODE_PATTERN = /(^|[^\d])\d{6}(?!\d)/;
// OTPs are also sometimes written as "123 456" or "123-456".
const SPACED_SIX_DIGIT_CODE_PATTERN = /(^|[^\d])\d{3}[\s-]\d{3}(?!\d)/;
// Eight or more identical characters ("!!!!!!!!", "aaaaaaa").
const REPEATED_CHARACTER_PATTERN = /(.)\1{7,}/;
// The same word repeated eight or more times.
const REPEATED_WORD_PATTERN = /\b([a-z0-9]{2,})\b(?:\s+\1\b){7,}/i;
// Common bulk-message hooks. Kept narrow so normal marketplace wording is not rejected.
const SPAM_PHRASE_PATTERN =
  /\b(?:click\s+here|free\s+recharge|earn\s+money\s+fast|work\s+from\s+home|buy\s+followers|guaranteed\s+profit|lottery\s+winner|loan\s+offer|join\s+my\s+channel|subscribe\s+my\s+channel|dm\s+me|whatsapp\s+me|telegram\s+me)\b/i;

function normalizeMessage(input: unknown): string {
  return String(input ?? "")
    // Zero-width characters are a common way to hide links from naive filters.
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();
}

/** Checks one outgoing message without touching the network. */
export function checkChatMessagePolicy(input: unknown): ChatPolicyResult {
  const text = normalizeMessage(input);
  if (!text) return { allowed: true };

  if (LINK_PATTERN.test(text) || OBFUSCATED_LINK_PATTERN.test(text) || SPACED_DOT_LINK_PATTERN.test(text)) {
    return { allowed: false, reason: "link", message: CHAT_POLICY_MESSAGE };
  }
  if (SIX_DIGIT_CODE_PATTERN.test(text) || SPACED_SIX_DIGIT_CODE_PATTERN.test(text)) {
    return { allowed: false, reason: "otp", message: CHAT_POLICY_MESSAGE };
  }
  if (
    REPEATED_CHARACTER_PATTERN.test(text) ||
    REPEATED_WORD_PATTERN.test(text) ||
    SPAM_PHRASE_PATTERN.test(text)
  ) {
    return { allowed: false, reason: "spam", message: CHAT_POLICY_MESSAGE };
  }

  return { allowed: true };
}

/**
 * Central guard: returns the original text when allowed and throws ChatPolicyError otherwise.
 * sendMessage/editMessage call this before encrypting or uploading anything.
 */
export function assertChatMessageAllowed(input: unknown): string {
  const text = String(input ?? "");
  const result = checkChatMessagePolicy(text);
  if (!result.allowed) throw new ChatPolicyError(result.reason, result.message);
  return text;
}
