/** Keyword-matched in-app support replies; no network service is needed. */
export function buildSupportBotReply(message: string): string {
  const q = message.toLowerCase();
  if (/sell|listing|post/.test(q)) {
    return "To sell on MeroKitab, add a clear cover photo, price, and description. Verified sellers with accurate details close deals faster.";
  }
  if (/buy|checkout|order|payment|khalti|esewa/.test(q)) {
    return "For buying, browse nearby books, confirm condition in chat, then place order with eSewa or Khalti. Keep all negotiation in app chat for support records.";
  }
  if (/softcopy|pdf|digital/.test(q)) {
    return "Digital listings should include a readable PDF and clear title metadata. Buyers can preview a limited section before purchasing full access.";
  }
  if (/report|fraud|fake|scam/.test(q)) {
    return "Use the report feature from book/seller pages with a clear reason and evidence. MeroKitab can review repeated abuse and restrict accounts.";
  }
  if (/chat|negotiat|bargain|price/.test(q)) {
    return "Best negotiation flow: ask condition, edition, delivery area, and final price. Confirm meeting place and payment method before checkout.";
  }
  if (/password|reset|login|account|delete/.test(q)) {
    return "You can update your profile in Edit Profile, verify WhatsApp/phone in Settings, reset your password from the Login screen, or permanently delete your account under Settings > Support & Legal.";
  }
  if (/theme|dark|color|notification|mute|alert/.test(q)) {
    return "Appearance themes and notification switches in Settings are saved locally and synced to your account. Turning off All Notifications mutes OS banners while keeping your in-app inbox updated.";
  }
  if (/verify|whatsapp|phone|otp/.test(q)) {
    return "Open Settings > WhatsApp & Phone Verification to link and verify your number. Verified sellers earn stronger buyer trust.";
  }
  return "MeroKitab helps with second-hand and digital books: listing guidance, buyer safety, payments, account settings, and seller trust. Ask about selling, buying, PDF, verification, themes, or reports.";
}

export function supportBotSuggestions(): string[] {
  return [
    "How do I sell a book?",
    "How do I pay with eSewa?",
    "How do digital PDFs work?",
    "How do I verify my phone?",
    "How do I report a listing?",
  ];
}
