export type PromoCode = {
  code: string;
  discountType: "flat" | "percentage";
  discountValue: number;
  maxDiscount?: number;
  minOrderValue?: number;
  expiresAt?: string;
  usageLimit?: number;
  active?: boolean;
};

export type PromoResult =
  | { valid: true; discount: number; code: string }
  | { valid: false; reason: string };

/**
 * Validates a promo code against the list from Sanity and works out the
 * discount. `subtotal` = product price only (no shipping, no add-ons).
 * Use this on the server (validate-promo route AND both order routes).
 */
export function applyPromoCode(
  input: string,
  promoCodes: PromoCode[] | undefined | null,
  subtotal: number,
  timesUsed = 0,
): PromoResult {
  const promo = promoCodes?.find(
    (p) => p?.code?.toUpperCase() === input.trim().toUpperCase(),
  );

  if (!promo || promo.active === false) {
    return { valid: false, reason: "Invalid promo code" };
  }
  if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) {
    return { valid: false, reason: "This promo code has expired" };
  }
  if (promo.usageLimit && timesUsed >= promo.usageLimit) {
    return { valid: false, reason: "This promo code is no longer available" };
  }
  if (promo.minOrderValue && subtotal < promo.minOrderValue) {
    return {
      valid: false,
      reason: `Minimum order of ₹${promo.minOrderValue} required`,
    };
  }

  let discount =
    promo.discountType === "percentage"
      ? (subtotal * promo.discountValue) / 100
      : promo.discountValue;

  if (promo.discountType === "percentage" && promo.maxDiscount) {
    discount = Math.min(discount, promo.maxDiscount);
  }

  // Never discount more than the product price
  discount = Math.min(Math.round(discount), subtotal);

  return { valid: true, discount, code: promo.code.toUpperCase() };
}