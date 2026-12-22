/**
 * Masks contact details before they reach a screen that other people can see.
 *
 * Chat previews, quick-chat rows and roster names are read in public places (someone looking
 * over a shoulder, a screenshot, a shared phone), so phone numbers, emails, addresses, links and
 * long numeric ids are replaced with a fixed placeholder. The floating chat masks every string it
 * renders; the dedicated chat screen remains the place for deliberate, full conversations.
 */
export const MASK = "•••";

const EMAIL_PATTERN = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
// International and Nepali mobile formats, with or without separators.
const PHONE_PATTERN = /(\+?\d{1,3}[\s.-]?)?(\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}/g;
// A run of 7+ digits is a phone/account id in this app (e.g. 9800000000).
const LONG_DIGITS = /\d{7,}/g;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/gi;
// Addresses are free-form, so mask either an explicit "address is ..." label or the common
// "I live at ..." / "located at ..." phrasing. The capture stops at sentence punctuation so a
// message such as "address is Imadol, Gwarko. See you at 5" keeps its non-address tail.
const ADDRESS_LABEL_PATTERN =
  /\b(?:my\s+|the\s+|delivery\s+|home\s+|pickup\s+|shipping\s+)?address(?:\s+is|\s*:|\s*-)?\s+[^\n.!?]{3,120}/gi;
const ADDRESS_PHRASE_PATTERN =
  /\b(?:i\s+(?:live|stay|am\s+located)\s+(?:at|in|near)|(?:i'm|im)\s+(?:at|in)|live\s+at|staying\s+at|located\s+(?:at|in)|location\s*[:\-])\s+[^\n.!?]{3,120}/gi;
// House/street/ward numbers: an address marker followed by a number and the rest of the block.
const STREET_NUMBER_PATTERN =
  /\b(?:house|flat|apartment|apt|street|road|ward|block|plot)\s*(?:no\.?|number|#)?\s*\d+[^\n.!?]{0,40}/gi;
// Raw GPS coordinates are precise location data.
const COORDINATES_PATTERN = /-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/g;

function looksLikePhone(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return false;
  // Reject plain years/prices that happen to be long, accept real dialling shapes.
  return /^\+?\d[\d\s().-]{5,}$/.test(value.trim());
}

export function redactSensitiveText(input: unknown): string {
  const text = String(input ?? "");
  if (!text) return "";

  let output = text;
  output = output.replace(EMAIL_PATTERN, MASK);
  output = output.replace(URL_PATTERN, MASK);
  output = output.replace(PHONE_PATTERN, (match) => (looksLikePhone(match) ? MASK : match));
  output = output.replace(LONG_DIGITS, MASK);
  output = output.replace(ADDRESS_LABEL_PATTERN, "address " + MASK);
  output = output.replace(ADDRESS_PHRASE_PATTERN, "location " + MASK);
  output = output.replace(STREET_NUMBER_PATTERN, MASK);
  output = output.replace(COORDINATES_PATTERN, MASK);
  return output.replace(/\s{2,}/g, " ").trim();
}

/** True when the string hides nothing but contact details (used to pick a fallback label). */
export function isMostlyMasked(value: string): boolean {
  const text = String(value || "").trim();
  if (!text) return true;
  const withoutMask = text.split(MASK).join("").replace(/[\s.,:;-]/g, "");
  return withoutMask.length === 0;
}

/** Display name with any contact detail removed (some sellers type a phone as their name). */
export function safeDisplayName(name: unknown, fallback = "MeroKitab user"): string {
  const clean = redactSensitiveText(name);
  const text = clean && !isMostlyMasked(clean) ? clean : fallback;
  return text.slice(0, 40);
}

/** True when a message body contains something we should not preview verbatim. */
export function containsSensitiveData(value: unknown): boolean {
  const text = String(value ?? "");
  if (!text) return false;
  return redactSensitiveText(text) !== text.replace(/\s{2,}/g, " ").trim();
}
