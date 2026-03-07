export const FREE_SOFTCOPY_PRICE = 1;

export function isFreeSoftcopyPrice(price: number, isSoftcopy?: boolean): boolean {
  return Boolean(isSoftcopy && Number(price) <= FREE_SOFTCOPY_PRICE);
}

export function formatBookPriceLabel(price: number, isSoftcopy?: boolean): string {
  if (isFreeSoftcopyPrice(price, isSoftcopy)) return "Unlock for Free";
  return `Rs. ${price}`;
}
