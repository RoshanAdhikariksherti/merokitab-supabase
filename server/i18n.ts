/**
 * @module i18n
 * Server-side internationalization message catalog.
 * All user-facing response strings are centralized here for easy localization.
 *
 * Usage:
 *   import { t } from "../i18n";
 *   res.status(400).json({ error: t("auth.email_exists") });
 *   res.json({ message: t("auth.password_reset_sent") });
 */

type MessageKey = keyof typeof messages;

const messages = {
  // ─── Auth ──────────────────────────────────────────────────────────
  "auth.email_exists": "Email already registered",
  "auth.invalid_credentials": "Invalid email or password",
  "auth.not_authenticated": "Not authenticated",
  "auth.invalid_token": "Invalid token",
  "auth.admin_required": "Admin access required",
  "auth.email_not_verified": "Email not verified. Please verify your email first.",
  "auth.verification_required": "Email verification required",
  "auth.verification_success": "Email verified successfully",
  "auth.verification_already": "Email already verified",
  "auth.verification_expired": "Verification token has expired",
  "auth.verification_used": "Verification token already used",
  "auth.verification_invalid": "Invalid verification token",
  "auth.verification_queued": "If this email exists, a verification message has been queued.",
  "auth.signup_failed": "Verification failed",
  "auth.password_reset_sent": "If this email is registered, a reset code has been sent.",
  "auth.reset_invalid": "Invalid reset token",
  "auth.reset_used": "Reset token already used",
  "auth.reset_expired": "Reset token has expired",
  "auth.password_reset_success": "Password has been reset successfully",
  "auth.password_updated": "Password updated successfully",
  "auth.password_incorrect": "Current password is incorrect",
  "auth.password_invalid": "Invalid password",
  "auth.2fa_required": "Two-factor code required. Please verify login with the 6-digit code.",
  "auth.2fa_invalid": "Invalid two-factor code",
  "auth.2fa_expired": "Two-factor code has expired",
  "auth.2fa_enabled": "Two-factor authentication enabled",
  "auth.2fa_disabled": "Two-factor authentication disabled",
  "auth.social_failed": "Social login failed",
  "auth.google_not_configured": "Google OAuth not configured",
  "auth.avatar_cooldown": "You can change your avatar again in {days} days",
  "auth.avatar_updated": "Avatar updated! Next change available in 60 days.",
  "auth.account_deleted": "Account anonymized and personal data removed",
  "auth.user_not_found": "User not found",
  "auth.refresh_invalid": "Invalid or expired refresh token",
  "auth.logged_out": "Logged out successfully",

  // ─── Books ─────────────────────────────────────────────────────────
  "books.not_found": "Book not found",
  "books.not_yours": "Not your book",
  "books.created": "Book listed successfully!",
  "books.updated": "Book updated",
  "books.price_required": "Price must be greater than 0 for physical books.",
  "books.softcopy_price_invalid": "Softcopy price must be Free (1) or between Rs. 9 and Rs. 29.",
  "books.phone_required": "Please add a phone number before listing a book.",
  "books.seller_not_found": "Seller not found",
  "books.image_rejected": "Image rejected: Not detected as a book image. Please upload a clear photo of the book cover.",
  "books.image_invalid": "Invalid image file signature",
  "books.pdf_invalid": "Invalid PDF file",
  "books.no_image": "No image uploaded",
  "books.no_file": "No file uploaded",
  "books.not_book_image": "This does not appear to be a book image. Verify your book cover picture and try again.",

  // ─── Orders ────────────────────────────────────────────────────────
  "orders.not_found": "Order not found",
  "orders.cart_empty": "Cart is empty",
  "orders.unavailable": "One or more books are no longer available",
  "orders.multi_seller": "Checkout currently supports one seller at a time. Please place separate orders per seller.",
  "orders.placed": "Order created. Complete payment to confirm.",
  "orders.placed_auto": "Order placed successfully!",

  // ─── Payments ──────────────────────────────────────────────────────
  "payments.already_completed": "Payment is already completed for this order",
  "payments.khalti_pidx_required": "Khalti pidx is required. Initiate payment first.",
  "payments.webhook_secret_missing": "Webhook signature validation not configured",
  "payments.webhook_invalid": "Invalid Khalti webhook signature",
  "payments.webhook_secret_required": "KHALTI_WEBHOOK_SECRET must be configured. Set it in your environment variables.",

  // ─── Cart ──────────────────────────────────────────────────────────
  "cart.added": "Added to cart",
  "cart.removed": "Removed from cart",
  "cart.cleared": "Cart cleared",
  "cart.quantity_updated": "Quantity updated",
  "cart.book_unavailable": "Book not available",
  "cart.own_book": "You cannot add your own listing to cart",
  "cart.already_in": "Already in cart",

  // ─── Favorites ─────────────────────────────────────────────────────
  "favorites.added": "Added to favorites",
  "favorites.removed": "Removed from favorites",

  // ─── Chat ──────────────────────────────────────────────────────────
  "chat.not_found": "Chat not found",
  "chat.recipient_not_found": "Recipient not found",
  "chat.self_chat": "Cannot start a chat with yourself",
  "chat.must_include_seller": "Chat must include the book seller",
  "chat.message_not_found": "Message not found",
  "chat.edit_own_only": "You can edit only your own messages",
  "chat.delete_own_only": "You can delete only your own messages",
  "chat.deleted_no_edit": "Deleted messages cannot be edited",
  "chat.deleted_no_forward": "Deleted messages cannot be forwarded",
  "chat.empty_forward": "Message content unavailable for forwarding",
  "chat.source_not_found": "Source chat not found",
  "chat.target_not_found": "Target chat not found",
  "chat.image_required": "Image file is required",
  "chat.image_invalid": "Invalid image file",
  "chat.rate_limited": "Too many chat messages. Please slow down.",

  // ─── Reviews ───────────────────────────────────────────────────────
  "reviews.rating_invalid": "Rating must be between 1 and 5 stars",
  "reviews.self_review": "You cannot review yourself.",
  "reviews.updated": "Review updated!",
  "reviews.posted": "Review posted!",
  "reviews.not_found": "Review not found",
  "reviews.removed": "Review removed",

  // ─── Notifications ─────────────────────────────────────────────────
  "notifications.read": "Notification marked as read",
  "notifications.read_all": "All marked as read",
  "notifications.not_found": "Notification not found",
  "notifications.push_saved": "Push token saved",

  // ─── Wallet ────────────────────────────────────────────────────────
  "wallet.insufficient": "Insufficient balance",

  // ─── Reports ───────────────────────────────────────────────────────
  "reports.submitted": "Report submitted. Our team will review.",

  // ─── Location ──────────────────────────────────────────────────────
  "location.updated": "Location updated",

  // ─── Privacy ───────────────────────────────────────────────────────
  "privacy.data_removed": "Personal data removed successfully",

  // ─── Admin ─────────────────────────────────────────────────────────
  "admin.user_updated": "User updated successfully",
  "admin.user_deleted": "User account anonymized",
  "admin.invalid_status": "Invalid status",

  // ─── PDF Review ────────────────────────────────────────────────────
  "pdf_review.pending": "Your PDF is under review. Estimated approval within 3 days.",
  "pdf_review.approved": "PDF review approved. Your book is now live!",
  "pdf_review.rejected": "PDF review rejected.",
  "pdf_review.not_found": "PDF review not found",
  "pdf_review.already_reviewed": "This PDF has already been reviewed",
  "pdf_review.status_updated": "PDF review status updated",

  // ─── General ───────────────────────────────────────────────────────
  "general.server_error": "Internal server error",
} as const;

/**
 * Retrieve a localized message string by key, with optional interpolation.
 * @param key - Message key from the catalog
 * @param params - Optional key-value pairs for string interpolation
 * @returns The message string with interpolated values
 *
 * @example
 * t("auth.avatar_cooldown", { days: 42 }) → "You can change your avatar again in 42 days"
 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let message: string = messages[key] || key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      message = message.replace(`{${paramKey}}`, String(value));
    }
  }
  return message;
}

export default t;
