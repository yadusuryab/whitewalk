"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CustomerDetailsForm } from "@/components/checkout/checkout-form";
import { ManualPayment } from "@/components/checkout/manual-payment";
import { compressImage } from "@/lib/compress-image";
import { fbTrackCustom } from "@/lib/fbq";
import { display, H2, LivePill, PillCTA } from "@/components/checkout/ui";

import { OrderSummary } from "@/components/checkout/order-summary";
import {
  BASE_PRICE,
  SHOE_CLEANER_PRICE,
  ONLINE_DELIVERY_MIN_DAYS,
  ONLINE_DELIVERY_MAX_DAYS,
  COD_DELIVERY_MIN_DAYS,
  COD_DELIVERY_MAX_DAYS,
  OFFER_CONFIG,
  UPI_ID,
  buildUpiLink,
  toPairCount,
  getOfferShipping,
  getCodCharge,
  getOutsideSurcharge,
  type PairCount,
} from "@/lib/checkout-constants";
import { StepProgress } from "@/components/checkout/step-progress";
import { CartItem } from "@/lib/types/checkout";
import { CheckoutStep, CustomerDetails } from "@/lib/types/checkout";
import { getExpectedDelivery } from "@/lib/checkout-utils";
import { EmptyCart } from "@/components/checkout/empty-cart";
import { PaymentStep } from "@/components/checkout/payment-step";
import { PromoCodeInput } from "@/components/checkout/promo-code-input"; // 👈 NEW
import { site } from "@/lib/site-config";
import { checkoutMode } from "@/lib/site-config/checkoutMode";

// Resolved at build time from NEXT_PUBLIC_CHECKOUT_MODE.
// "whatsapp" => WhatsApp checkout (no UPI screenshot step).
// Anything else => the existing manual UPI / COD flow.
const IS_WHATSAPP = checkoutMode === "whatsapp";

const REQUIRED_FIELDS = [
  "name",
  "contact1",
  "address",
  "district",
  "state",
  "pincode",
] as const;

export default function CheckoutPage() {
  const router = useRouter();
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [shippingMethod, setShippingMethod] = useState<"online" | "cod">(
    "online",
  );
  const [addShoeCleaner, setAddShoeCleaner] = useState(false);
  const [currentStep, setCurrentStep] = useState<CheckoutStep>("payment");
  const [showPay, setShowPay] = useState(false);
  const [customerDetails, setCustomerDetails] = useState<CustomerDetails>({
    name: "",
    contact1: "",
    contact2: "",
    address: "",
    district: "",
    state: "",
    pincode: "",
    landmark: "",
    instagramId: "",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [orderDate] = useState<Date>(() => new Date());

  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [utr, setUtr] = useState("");

  const [freeSocksOffer, setFreeSocksOffer] = useState(false);
  const [shoeCleanerAddon, setShoeCleanerAddon] = useState(false);
  const [upiIdSetting, setUpiIdSetting] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // 👈 NEW: promo applied via /api/checkout/validate-promo
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discount: number;
  } | null>(null);

  useEffect(() => {
    try {
      const cart = JSON.parse(localStorage.getItem("cart") || "[]");
      setCartItems(Array.isArray(cart) ? cart : []);
    } catch {
      setCartItems([]);
    }
  }, []);

  // Settings come from our cached /api/settings route (not Sanity directly)
  // and are kept in sessionStorage so repeat visits cost zero requests.
  // NOTE: do NOT include promoCodes in that route's response, codes are
  // validated server-side so customers can't read the full list.
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const apply = (d: any) => {
      setFreeSocksOffer(!!d?.freeSocksOffer);
      setShoeCleanerAddon(!!d?.shoeCleanerAddon);
      setUpiIdSetting((d?.upiId || "").trim());
    };

    try {
      const c = sessionStorage.getItem("settings");
      if (c) {
        apply(JSON.parse(c));
        setSettingsLoaded(true);
        return;
      }
    } catch {}

    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        try {
          sessionStorage.setItem("settings", JSON.stringify(d ?? {}));
        } catch {}
        apply(d);
      })
      .catch(() => apply({}))
      .finally(() => setSettingsLoaded(true));
  }, []);

  useEffect(() => {
    if (settingsLoaded && !shoeCleanerAddon && addShoeCleaner) {
      setAddShoeCleaner(false);
    }
  }, [settingsLoaded, shoeCleanerAddon, addShoeCleaner]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [currentStep, showPay]);

  // Sanity value first, env constant as fallback.
  const activeUpiId = upiIdSetting || UPI_ID;

  // ---------- Pricing (display only; server recomputes) ----------
  const mainProduct = cartItems[0];
  const freeProduct = mainProduct?.freeProduct;

  // 1, 2 or 3 pairs. Carts saved before pairCount existed fall back to 2.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pairCount: PairCount = toPairCount((mainProduct as any)?.pairCount);
  const offer = OFFER_CONFIG[pairCount];

  // 3rd pair is a random pair: no product is stored, the customer only gives
  // the size. The warehouse picks the pair based on stock for that size.
  const isRandomThird = pairCount === 3;
  const randomThirdSize: string | null = isRandomThird
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((mainProduct as any)?.thirdPairSize ?? null)
    : null;

  const pair1Extra = Math.max(
    0,
    (mainProduct?.price || BASE_PRICE) - BASE_PRICE,
  );
  const pair2Extra =
    pairCount >= 2
      ? Math.max(0, (freeProduct?.price || BASE_PRICE) - BASE_PRICE)
      : 0;
  // Random 3rd pair — its value is already in the base offer price.
  // No premium is charged because the customer didn't choose it.
  const pair3Extra = 0;

  const subtotal = offer.basePrice + pair1Extra + pair2Extra + pair3Extra;

  // 👈 NEW: if the product total ever changes, the old discount is stale
  useEffect(() => {
    setAppliedPromo(null);
  }, [subtotal]);

  // 👈 NEW: discount is applied to the product price only (never shipping)
  const promoDiscount = appliedPromo
    ? Math.min(appliedPromo.discount, subtotal)
    : 0;

  const isCod = shippingMethod === "cod";

  // Raw values by region — independent of the payment method the user picked.
  const prepaidShipping = getOfferShipping(pairCount, customerDetails.state);
  const codFee = getCodCharge(pairCount, customerDetails.state);

  // Applied values — only ONE of these is non-zero at a time.
  const offerShipping = isCod ? 0 : prepaidShipping;
  const codCharge = isCod ? codFee : 0;

  // Extra for being outside Kerala (display split only; total is unchanged).
  const outsideSurcharge = getOutsideSurcharge(
    pairCount,
    customerDetails.state,
    isCod,
  );
  // Kerala-rate portions shown on the normal row.
  const baseOfferShipping = offerShipping - (isCod ? 0 : outsideSurcharge);
  const baseCodCharge = codCharge - (isCod ? outsideSurcharge : 0);

  const shippingCharge = offerShipping + codCharge;
  const cleanerCharge =
    shoeCleanerAddon && addShoeCleaner ? SHOE_CLEANER_PRICE : 0;
  // 👈 CHANGED: subtract the promo discount
  const totalAmount = subtotal - promoDiscount + shippingCharge + cleanerCharge;

  // How much cheaper prepaid is vs COD — same regardless of selection.
  const codSavings = Math.max(0, codFee - prepaidShipping);

  // COD: no advance, full amount paid on delivery
  const paymentAmount = isCod ? 0 : totalAmount;
  const remainingAmount = isCod ? totalAmount : 0;

  const onlineDelivery = getExpectedDelivery(
    ONLINE_DELIVERY_MIN_DAYS,
    ONLINE_DELIVERY_MAX_DAYS,
    orderDate,
  );
  const codDelivery = getExpectedDelivery(
    COD_DELIVERY_MIN_DAYS,
    COD_DELIVERY_MAX_DAYS,
    orderDate,
  );
  const activeDelivery =
    shippingMethod === "online" ? onlineDelivery : codDelivery;

  const upiLink = useMemo(
    () =>
      buildUpiLink({
        amount: paymentAmount,
        payeeName: site.name || "whitewalk",
        note: `${pairCount} ${pairCount === 1 ? "pair" : "pairs"} order`,
        upiId: activeUpiId,
      }),
    [paymentAmount, pairCount, activeUpiId],
  );

  // ---------- Validation ----------
  const phoneValid = /^\d{10}$/.test(customerDetails.contact1.trim());
  const pincodeValid = /^\d{6}$/.test(customerDetails.pincode.trim());

  const missingFields = REQUIRED_FIELDS.filter(
    (field) => !customerDetails[field]?.trim(),
  );
  const isFormValid = missingFields.length === 0 && phoneValid && pincodeValid;

  const getFieldError = (field: string): string | undefined => {
    if (!touched[field]) return undefined;
    if (
      (REQUIRED_FIELDS as readonly string[]).includes(field) &&
      !customerDetails[field as keyof CustomerDetails]?.trim()
    ) {
      return "This field is required";
    }
    if (
      field === "contact1" &&
      customerDetails.contact1.trim() &&
      !phoneValid
    ) {
      return "Enter a valid 10-digit phone number";
    }
    if (
      field === "pincode" &&
      customerDetails.pincode.trim() &&
      !pincodeValid
    ) {
      return "Enter a valid 6-digit pincode";
    }
    return undefined;
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { name, value } = e.target;
    setCustomerDetails((prev) => ({ ...prev, [name]: value }));
  };

  const handleInputBlur = (
    e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { name } = e.target;
    setTouched((prev) => ({ ...prev, [name]: true }));
  };

  const goToDetailsStep = () => setCurrentStep("details");

  // Shared by the manual-order and whatsapp-order requests
  const buildLines = () => {
    const lines: {
      productId: string;
      selectedSize: string | undefined;
      isFreeItem: boolean;
    }[] = [
      {
        productId: mainProduct._id,
        selectedSize: mainProduct.selectedSize,
        isFreeItem: false,
      },
    ];
    if (pairCount >= 2 && freeProduct) {
      lines.push({
        productId: freeProduct._id,
        selectedSize: freeProduct.selectedSize,
        isFreeItem: pairCount === 2,
      });
    }
    return lines;
  };

  // Same payload shape the manual-order route already receives
  const buildPayload = () => ({
    lines: buildLines(),
    pairCount,
    // 3rd pair: random pair, warehouse picks by stock. Only size is known.
    randomThird: isRandomThird ? { size: randomThirdSize } : null,
    customerDetails,
    shippingMethod,
    addShoeCleaner: shoeCleanerAddon && addShoeCleaner,
    expectedDeliveryLabel: activeDelivery.label,
    // 👈 NEW: server re-validates this code and recomputes the discount
    promoCode: appliedPromo?.code ?? null,
    clientAmount: totalAmount,
  });

  // ---------- Place order (manual UPI / COD) ----------
  const placeOrder = async () => {
    if (!isCod && !screenshot) {
      toast.error("Upload your payment screenshot");
      return;
    }

    if (isRandomThird && !randomThirdSize) {
      setFormErrors(["Select a size for your 3rd pair and try again."]);
      return;
    }

    setIsLoading(true);
    setFormErrors([]);

    try {
      const payload = {
        ...buildPayload(),
        utr: isCod ? null : utr.trim() || null,
      };

      const fd = new FormData();
      fd.append("payload", JSON.stringify(payload));
      // Compressed in-browser (~100-200 KB instead of 2-8 MB).
      if (screenshot && !isCod) {
        fd.append("screenshot", await compressImage(screenshot));
      }

      const res = await fetch("/api/checkout/manual-order", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Could not place order");
      }

      fbTrackCustom(isCod ? "CodOrderPlaced" : "ManualOrderPlaced", {
        value: totalAmount,
        currency: "INR",
      });

      localStorage.removeItem("cart");
      window.dispatchEvent(new Event("cartUpdated"));
      router.push(
        `/order-confirmed?order_id=${data.orderId}${isCod ? "&cod=1" : "&manual=1"}`,
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setFormErrors([e?.message || "Could not place order. Try again."]);
      setIsLoading(false);
    }
  };

  // WhatsApp checkout. Saves the order on the server (WA- prefix),
  // then opens WhatsApp with the server-calculated total.
  const buildWhatsAppMessage = (orderId: string, serverTotal: number) => {
    const origin = "https://whitewalk.shop";
    const pairs: string[] = [
      `*PAIR 1 :* ${origin}/p/${mainProduct._id}\nSize: ${mainProduct.selectedSize || "N/A"}`,
    ];
    if (pairCount >= 2 && freeProduct) {
      pairs.push(
        `*PAIR 2 :* ${origin}/p/${freeProduct._id}\nSize: ${freeProduct.selectedSize || "N/A"}`,
      );
    }
    if (isRandomThird) {
      pairs.push(
        `*PAIR 3 :* Random pair (we pick by stock)\nSize: ${randomThirdSize || "N/A"}`,
      );
    }

    const c = customerDetails;
    const shippingParts = [
      shippingCharge === 0
        ? "Free (Prepaid)"
        : `₹${shippingCharge} (${isCod ? "COD" : "Prepaid"})`,
    ];

    return [
      `*ORDER CONFIRMATION – ${pairCount} ${pairCount === 1 ? "PAIR" : "PAIRS"}*`,
      `Order ID: ${orderId}`,
      ``,
      `*CUSTOMER INFORMATION*`,
      `Name: ${c.name}`,
      `Instagram ID: ${c.instagramId || "N/A"}`,
      `Address: ${c.address}`,
      `District: ${c.district}`,
      `State: ${c.state}`,
      `Pincode: ${c.pincode}`,
      `Landmark: ${c.landmark || "N/A"}`,
      `Phone 1: ${c.contact1}`,
      `Alternative Phone 2: ${c.contact2 || "N/A"}`,
      ``,
      `*PRODUCT DETAILS*`,
      ``,
      pairs.join("\n\n"),
      ``,
      `*PAYMENT SUMMARY*`,
      `- Product Price: ₹${subtotal}`,
      // 👈 NEW
      appliedPromo && promoDiscount > 0
        ? `- Promo (${appliedPromo.code}): -₹${promoDiscount}`
        : null,
      cleanerCharge > 0
        ? `- Add-on: Shoe Cleaner (+₹${SHOE_CLEANER_PRICE})`
        : null,
      freeSocksOffer ? `- Free Flame Socks included` : null,
      `- Shipping: ${shippingParts.join("")}`,
      `- Payment: ${isCod ? "Cash on Delivery" : "Prepaid (send payment after we confirm)"}`,
      ``,
      `*Total Amount Payable: ₹${serverTotal}* ✅`,
    ]
      .filter((l) => l !== null)
      .join("\n");
  };

  const placeWhatsAppOrder = async () => {
    if (isRandomThird && !randomThirdSize) {
      setFormErrors(["Select a size for your 3rd pair and try again."]);
      return;
    }

    setIsLoading(true);
    setFormErrors([]);

    try {
      const res = await fetch("/api/checkout/whatsapp-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });

      const text = await res.text();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(
          `Server returned ${res.status} (not JSON). Check that /api/checkout/whatsapp-order exists.`,
        );
      }
      if (!res.ok) throw new Error(data?.error || "Could not place order");

      // Payment isn't confirmed yet, so this is a custom event, not Purchase
      fbTrackCustom("WhatsAppOrder", {
        value: data.totalAmount,
        currency: "INR",
      });

      const message = buildWhatsAppMessage(
        data.humanOrderId,
        data.totalAmount ?? totalAmount,
      );
      localStorage.removeItem("cart");
      window.dispatchEvent(new Event("cartUpdated"));
      // Navigate (not window.open): after an await, popups are blocked on iOS
      window.location.href = `https://wa.me/${site.phone}?text=${encodeURIComponent(message)}`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setFormErrors([e?.message || "Could not place order. Try again."]);
      setIsLoading(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const goToPay = () => {
    setTouched((prev) => {
      const next = { ...prev };
      REQUIRED_FIELDS.forEach((f) => (next[f] = true));
      return next;
    });
    if (!isFormValid) return;

    // WhatsApp site skips the UPI/screenshot step entirely
    if (IS_WHATSAPP) {
      placeWhatsAppOrder();
      return;
    }

    if (isCod) {
      placeOrder();
      return;
    }
    if (!settingsLoaded) {
      setFormErrors(["Loading payment details. Try again in a moment."]);
      return;
    }
    if (!activeUpiId) {
      setFormErrors(["Payment is not configured. Please contact us."]);
      return;
    }
    setFormErrors([]);
    setShowPay(true);
  };

  if (!cartItems.length || !mainProduct) {
    return <EmptyCart isInvalid={cartItems.length > 0} />;
  }

  const stepKey =
    currentStep === "payment" ? "payment" : showPay ? "pay" : "details";

  return (
    <main
      className={`${display.className} container mx-auto min-h-screen max-w-2xl px-5 pb-40 text-neutral-950 sm:px-8`}
    >
      <div className="py-6">
        <StepProgress currentStep={currentStep} />

        {formErrors.length > 0 && (
          <div
            role="alert"
            className="mb-5 rounded-3xl bg-red-50 p-4 text-sm font-semibold text-red-700 duration-300 animate-in fade-in slide-in-from-top-2"
          >
            <ul className="space-y-1">
              {formErrors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        <div
          key={stepKey}
          className="duration-500 animate-in fade-in slide-in-from-bottom-4"
        >
          {currentStep === "payment" ? (
            <>
              <div className="mb-6">
                <LivePill>Almost there</LivePill>
                <div className="mt-4">
                  <H2>Your order.</H2>
                </div>
              </div>
              <PaymentStep
                mainProduct={mainProduct}
                freeProduct={pairCount >= 2 ? freeProduct : undefined}
                pairCount={pairCount}
                randomThirdSize={randomThirdSize}
                freeSocksOffer={freeSocksOffer}
                shoeCleanerAddon={shoeCleanerAddon}
                addShoeCleaner={addShoeCleaner}
                setAddShoeCleaner={setAddShoeCleaner}
                shippingMethod={shippingMethod}
                setShippingMethod={setShippingMethod}
                onlineDeliveryLabel={onlineDelivery.label}
                codDeliveryLabel={codDelivery.label}
                codSavings={codSavings}
                onContinue={goToDetailsStep}
              />
            </>
          ) : showPay && !isCod && !IS_WHATSAPP ? (
            <div>
              <button
                type="button"
                onClick={() => setShowPay(false)}
                disabled={isLoading}
                className="mb-5 text-sm font-semibold text-neutral-500 underline-offset-4 transition-colors hover:text-neutral-950 hover:underline"
              >
                ← Edit details
              </button>
              <ManualPayment
                amount={paymentAmount}
                upiLink={upiLink}
                upiId={activeUpiId}
                isCod={false}
                remainingAmount={0}
                file={screenshot}
                onFileChange={setScreenshot}
                utr={utr}
                onUtrChange={setUtr}
              />
            </div>
          ) : (
            <div>
              <H2>
                Delivery
                <br />
                details.
              </H2>
              <p className="mb-6 mt-3 text-base font-medium text-neutral-500">
                Where should we send it?
              </p>
              <CustomerDetailsForm
                customerDetails={customerDetails}
                handleInputChange={handleInputChange}
                handleInputBlur={handleInputBlur}
                getFieldError={getFieldError}
              />
            </div>
          )}

          {/* 👈 NEW: promo code box (hidden on the UPI payment screen) */}
          {/* {!showPay && (
            <PromoCodeInput
              subtotal={subtotal}
              applied={appliedPromo}
              onApply={setAppliedPromo}
              onRemove={() => setAppliedPromo(null)}
              disabled={isLoading}
            />
          )} */}

          <OrderSummary
            pairCount={pairCount}
            basePrice={offer.basePrice}
            pair1Extra={pair1Extra}
            pair2Extra={pair2Extra}
            pair3Extra={pair3Extra}
            offerShipping={baseOfferShipping}
            codCharge={baseCodCharge}
            outsideSurcharge={outsideSurcharge}
            codSavings={codSavings}
            freeSocksOffer={freeSocksOffer}
            shoeCleanerAddon={shoeCleanerAddon}
            addShoeCleaner={addShoeCleaner}
            shippingMethod={shippingMethod}
            activeDeliveryEnd={activeDelivery.end}
            totalAmount={totalAmount}
          />

          {/* 👈 NEW: discount line (so OrderSummary needs no changes) */}
          {appliedPromo && promoDiscount > 0 && (
            <div className="mt-3 flex items-center justify-between rounded-3xl bg-green-50 px-5 py-3 text-sm font-semibold text-green-700">
              <span>Promo ({appliedPromo.code}) is applied in your total</span>
              <span>−₹{promoDiscount}</span>
            </div>
          )}

          {isCod && !showPay && (
            <p className="mt-4 text-center text-sm font-medium text-neutral-500">
              Pay ₹{remainingAmount} on delivery
            </p>
          )}
        </div>
      </div>

      {currentStep === "details" && (
        <div className="fixed bottom-0 left-0 right-0 border-t border-neutral-200 bg-white/90 py-3 backdrop-blur-md duration-500 animate-in slide-in-from-bottom-full">
          <div className="container mx-auto max-w-2xl px-5 sm:px-8">
            {showPay && !isCod && !IS_WHATSAPP ? (
              <PillCTA
                onClick={placeOrder}
                loading={isLoading}
                disabled={!screenshot}
              >
                {isLoading ? "Placing order…" : "I've paid — place order"}
              </PillCTA>
            ) : (
              <>
                <PillCTA onClick={goToPay} loading={isLoading}>
                  {IS_WHATSAPP
                    ? isLoading
                      ? "Preparing order…"
                      : `Order via WhatsApp · ₹${totalAmount}`
                    : isCod
                      ? isLoading
                        ? "Placing order…"
                        : `Place order · Pay ₹${totalAmount} on delivery`
                      : `Pay ₹${totalAmount}`}
                </PillCTA>
                {!isFormValid && (
                  <p className="mt-2 text-center text-xs font-semibold text-red-500">
                    Fill all required fields to continue
                  </p>
                )}
              </>
            )}
            <p className="mt-2 text-center text-xs font-medium text-neutral-500">
              {IS_WHATSAPP
                ? "You'll be redirected to WhatsApp to confirm · "
                : ""}
              Estimated delivery {activeDelivery.label}
            </p>
          </div>
        </div>
      )}
    </main>
  );
}