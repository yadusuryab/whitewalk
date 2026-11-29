// Add these lines to your existing lib/site-config.ts (keep your `site` export as is).

export type CheckoutMode = "razorpay" | "whatsapp";

// Anything other than "whatsapp" falls back to the payment gateway.
// NEXT_PUBLIC_ vars are inlined at build time, so there is zero runtime cost.
export const checkoutMode: CheckoutMode =
  process.env.NEXT_PUBLIC_CHECKOUT_MODE === "whatsapp" ? "whatsapp" : "razorpay";