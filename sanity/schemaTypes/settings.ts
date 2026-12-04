export const settings = {
  name: "settings",
  title: "Site Settings",
  type: "document",
  fields: [
    {
      name: "title",
      title: "Settings Label",
      type: "string",
      initialValue: "Global Settings",
      readOnly: true,
    },
    {
      name: "freeSocksOffer",
      title: "Free Socks Offer",
      type: "boolean",
      initialValue: false,
      description: "Enable/disable free socks offer site-wide",
    },
    {
      name: "shoeCleanerAddon",
      title: "Shoe Cleaner Addon",
      type: "boolean",
      initialValue: false,
      description: "Enable/disable shoe cleaner addon site-wide",
    },
    {
      name: "upiId",
      title: "UPI ID",
      type: "string",
      description: "Payee UPI ID shown at checkout (e.g. name@bank)",
      validation: (Rule: any) =>
        Rule.regex(/^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/, { name: "upi" }).warning(
          "Format: name@bank",
        ),
    },
    {
      name: "promoCodes",
      title: "Promo Codes",
      type: "array",
      description: "Discount codes customers can apply at checkout",
      of: [
        {
          type: "object",
          name: "promoCode",
          title: "Promo Code",
          fields: [
            {
              name: "code",
              title: "Code",
              type: "string",
              description: "What the customer types, e.g. WELCOME200 (not case-sensitive)",
              validation: (Rule: any) =>
                Rule.required()
                  .regex(/^[A-Za-z0-9_-]{3,20}$/, {
                    name: "promo-code",
                  })
                  .error("3-20 characters: letters, numbers, - or _ only")
                  .custom((value: string | undefined, context: any) => {
                    if (!value) return true;
                    const codes: any[] = context.document?.promoCodes || [];
                    const duplicates = codes.filter(
                      (c) => c?.code?.toUpperCase() === value.toUpperCase(),
                    );
                    return duplicates.length > 1
                      ? "This code is already used"
                      : true;
                  }),
            },
            {
              name: "discountType",
              title: "Discount Type",
              type: "string",
              initialValue: "flat",
              options: {
                list: [
                  { title: "Flat amount off (₹)", value: "flat" },
                  { title: "Percentage off (%)", value: "percentage" },
                ],
                layout: "radio",
                direction: "horizontal",
              },
              validation: (Rule: any) => Rule.required(),
            },
            {
              name: "discountValue",
              title: "Discount Value",
              type: "number",
              description: "₹ amount for flat (e.g. 200), or 1-100 for percentage (e.g. 15)",
              validation: (Rule: any) =>
                Rule.required()
                  .positive()
                  .custom((value: number | undefined, context: any) => {
                    if (value === undefined) return true;
                    if (context.parent?.discountType === "percentage" && value > 100) {
                      return "Percentage cannot exceed 100";
                    }
                    return true;
                  }),
            },
            {
              name: "maxDiscount",
              title: "Maximum Discount (₹)",
              type: "number",
              description: "Optional cap for percentage codes (e.g. 15% off, up to ₹500)",
              hidden: ({ parent }: any) => parent?.discountType !== "percentage",
              validation: (Rule: any) => Rule.positive(),
            },
            {
              name: "minOrderValue",
              title: "Minimum Order Value (₹)",
              type: "number",
              description: "Optional. Code only works if the cart total is at least this much",
              validation: (Rule: any) => Rule.min(0),
            },
            {
              name: "expiresAt",
              title: "Expires At",
              type: "datetime",
              description: "Optional. Leave empty for no expiry",
            },
            {
              name: "usageLimit",
              title: "Total Usage Limit",
              type: "number",
              description: "Optional. Max number of times this code can be redeemed overall",
              validation: (Rule: any) => Rule.integer().positive(),
            },
            {
              name: "active",
              title: "Active",
              type: "boolean",
              initialValue: true,
              description: "Turn off to disable the code without deleting it",
            },
          ],
          preview: {
            select: {
              code: "code",
              type: "discountType",
              value: "discountValue",
              active: "active",
            },
            prepare({ code, type, value, active }: any) {
              const off = type === "percentage" ? `${value}% OFF` : `₹${value} OFF`;
              return {
                title: code || "Untitled code",
                subtitle: `${off}${active === false ? " · Inactive" : ""}`,
              };
            },
          },
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Frontend / API helper: validate a code and compute the discount.
// Do the final check on the server too, never trust the client alone.
// ---------------------------------------------------------------------------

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
  | { valid: true; discount: number; total: number; code: string }
  | { valid: false; reason: string };

export function applyPromoCode(
  input: string,
  promoCodes: PromoCode[] | undefined,
  cartTotal: number,
  timesUsed = 0,
): PromoResult {
  const promo = promoCodes?.find(
    (p) => p.code.toUpperCase() === input.trim().toUpperCase(),
  );

  if (!promo || promo.active === false) {
    return { valid: false, reason: "Invalid promo code" };
  }
  if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) {
    return { valid: false, reason: "This promo code has expired" };
  }
  if (promo.usageLimit && timesUsed >= promo.usageLimit) {
    return { valid: false, reason: "This promo code has reached its usage limit" };
  }
  if (promo.minOrderValue && cartTotal < promo.minOrderValue) {
    return {
      valid: false,
      reason: `Minimum order of ₹${promo.minOrderValue} required`,
    };
  }

  let discount =
    promo.discountType === "percentage"
      ? (cartTotal * promo.discountValue) / 100
      : promo.discountValue;

  if (promo.discountType === "percentage" && promo.maxDiscount) {
    discount = Math.min(discount, promo.maxDiscount);
  }

  discount = Math.min(Math.round(discount), cartTotal); // never go below ₹0

  return {
    valid: true,
    discount,
    total: cartTotal - discount,
    code: promo.code.toUpperCase(),
  };
}