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
  return "MeroKitab helps with second-hand and digital books: listing guidance, buyer safety, payments, and seller trust. Ask about selling, buying, PDF, or reports.";
}

export function supportBotSuggestions(): string[] {
  return ["How do I sell a book?", "How do I pay with eSewa?", "How do digital PDFs work?", "How do I report a listing?"];
}
