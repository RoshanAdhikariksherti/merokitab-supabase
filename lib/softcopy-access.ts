/**
 * Softcopy access rules, kept pure so they can be unit tested:
 *
 *   not a softcopy        -> unavailable
 *   not signed in         -> signin (any PDF action requires an account)
 *   free listing (<= Rs.1) -> full (any signed-in user may read/download/print it)
 *   paid listing          -> try the entitlement-checked full file, otherwise the 20% preview
 */
export type SoftcopyPlan = "unavailable" | "signin" | "full" | "fullOrPreview";

export function resolveSoftcopyPlan(input: {
  isSoftcopy: boolean;
  isLoggedIn: boolean;
  price: number;
}): SoftcopyPlan {
  if (!input.isSoftcopy) return "unavailable";
  if (!input.isLoggedIn) return "signin";
  const price = Number(input.price);
  if (Number.isFinite(price) && price <= 1) return "full";
  return "fullOrPreview";
}

/** True when the listing is a free softcopy (the app treats Rs.1 or less as free). */
export function isFreeSoftcopyListing(input: { isSoftcopy: boolean; price: number }): boolean {
  return Boolean(input.isSoftcopy) && Number(input.price) <= 1;
}
