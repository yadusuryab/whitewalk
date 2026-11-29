// app/api/checkout/whatsapp-order/route.ts   (manual-UPI site)
// Save this as route.ts in that project.
//
// Mirror of /api/checkout/manual-order, minus the screenshot/UTR part.
// Same validation, same pricing helpers, same order document shape.
import { NextResponse } from "next/server";
import { createClient } from "@sanity/client";
import { randomUUID } from "crypto";
import {
  BASE_PRICE,
  SHOE_CLEANER_PRICE,
  OFFER_CONFIG,
  isInOffer,
  toPairCount,
  getOfferShipping,
  getCodCharge,
} from "@/lib/checkout-constants";

export const runtime = "nodejs";

const sanity = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID!,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET || "production",
  apiVersion: "2024-01-01",
  token: process.env.SANITY_API_WRITE_TOKEN!, // server only
  useCdn: false,
});

const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status });

const clean = (v: unknown, max = 300) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

export async function POST(req: Request) {
  // Only enabled on the WhatsApp deployment
  if (process.env.NEXT_PUBLIC_CHECKOUT_MODE !== "whatsapp") {
    return fail("Not available", 404);
  }

  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return fail("Invalid request");
    }

    // ---------- Validate input ----------
    const pairCount = toPairCount(body.pairCount); // 1 | 2 | 3
    const shippingMethod = body.shippingMethod;
    if (shippingMethod !== "online" && shippingMethod !== "cod") {
      return fail("Invalid shipping method");
    }
    const isCod = shippingMethod === "cod";

    // 3-pair offer: only 2 chosen products are sent as lines.
    // The 3rd pair is random and sent separately as randomThird.size.
    const expectedLines = pairCount === 3 ? 2 : pairCount;
    if (!Array.isArray(body.lines) || body.lines.length !== expectedLines) {
      return fail("Invalid items");
    }

    let randomThirdSize: number | null = null;
    if (pairCount === 3) {
      randomThirdSize = Number(body.randomThird?.size);
      if (!Number.isFinite(randomThirdSize)) {
        return fail("Select a size for your 3rd pair");
      }
    }

    const cd = body.customerDetails || {};
    const customer = {
      name: clean(cd.name, 100),
      contact1: clean(cd.contact1, 10),
      contact2: clean(cd.contact2, 15),
      address: clean(cd.address, 400),
      district: clean(cd.district, 100),
      state: clean(cd.state, 100),
      pincode: clean(cd.pincode, 6),
      landmark: clean(cd.landmark, 200),
      instagramId: clean(cd.instagramId, 100),
    };
    if (
      !customer.name ||
      !customer.address ||
      !customer.district ||
      !customer.state ||
      !/^\d{10}$/.test(customer.contact1) ||
      !/^\d{6}$/.test(customer.pincode)
    ) {
      return fail("Please check your delivery details");
    }

    // ---------- Prices come from the database ----------
    const ids: string[] = body.lines.map((l: any) => String(l.productId));
    const [products, settings] = await Promise.all([
      sanity.fetch(
        `*[_type == "shoe" && _id in $ids]{
          _id, productName, price, sizes, disabledSizes,
          buyOneGetOne, offer1Pair, offer2Pair, offer3Pair, isDisabled,
          "imageRef": images[0].asset._ref
        }`,
        { ids },
      ),
      sanity.fetch(
        `*[_type == "settings"][0]{ freeSocksOffer, shoeCleanerAddon }`,
      ),
    ]);
    const byId = new Map<string, any>(products.map((p: any) => [p._id, p]));

    const items: any[] = [];
    let extras = 0;

    for (let i = 0; i < body.lines.length; i++) {
      const line = body.lines[i];
      const p = byId.get(String(line.productId));
      if (!p || p.isDisabled || !isInOffer(p, pairCount)) {
        return fail("A product is unavailable");
      }

      const size = Number(line.selectedSize);
      const sizeOk = (p.sizes || []).some((s: any) => Number(s) === size);
      const disabled = (p.disabledSizes || []).some(
        (s: any) => Number(s) === size,
      );
      if (!Number.isFinite(size) || !sizeOk || disabled) {
        return fail(
          `Size ${line.selectedSize} is unavailable for ${p.productName}`,
        );
      }

      const price = p.price || BASE_PRICE;
      extras += Math.max(0, price - BASE_PRICE);

      items.push({
        _key: randomUUID(),
        _type: "orderItem",
        product: { _type: "reference", _ref: p._id },
        productName: p.productName,
        ...(p.imageRef
          ? {
              imageUrl: {
                _type: "image",
                asset: { _type: "reference", _ref: p.imageRef },
              },
            }
          : {}),
        size,
        price,
        // Only the 2nd pair in a 2-pair offer is truly "free".
        isFreeItem: pairCount === 2 && i === 1,
      });
    }

    const offer = OFFER_CONFIG[pairCount];
    const addCleaner = !!body.addShoeCleaner && !!settings?.shoeCleanerAddon;

    // ----- Region-aware pricing (identical to manual-order) -----
    const subtotal = offer.basePrice + extras;
    const offerShipping = isCod
      ? 0
      : getOfferShipping(pairCount, customer.state);
    const codCharge = isCod ? getCodCharge(pairCount, customer.state) : 0;
    const shippingCharge = offerShipping + codCharge;
    const cleanerCharge = addCleaner ? SHOE_CLEANER_PRICE : 0;
    const totalAmount = subtotal + shippingCharge + cleanerCharge;

    // The client always sends the FULL total, even for COD.
    if (Number(body.clientAmount) !== totalAmount) {
      return fail(
        "Prices changed. Please refresh the page and try again.",
        409,
      );
    }

    // ---------- Create order ----------
    // "WA-" prefix marks WhatsApp orders (admin tab / filters use it)
    const orderId = `WA-FX-${Date.now().toString(36).toUpperCase()}${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`;

    const doc = await sanity.create({
      _type: "order",
      orderId,
      items,
      customerName: customer.name,
      instagramId: customer.instagramId,
      contact1: customer.contact1,
      contact2: customer.contact2,
      address: customer.address,
      district: customer.district,
      state: customer.state,
      pincode: customer.pincode,
      landmark: customer.landmark,
      shippingMethod,
      shoeCleanerAddon: addCleaner,
      freeSocksOffer: !!settings?.freeSocksOffer,
      pairCount,
      randomThirdSize: randomThirdSize ?? undefined,
      subtotal,
      shippingCharge,
      codCharge,
      totalAmount,
      // Nothing is collected yet: payment is confirmed on WhatsApp.
      advancePaid: 0,
      remainingAmount: totalAmount,
      expectedDeliveryLabel: clean(body.expectedDeliveryLabel, 100),
      paymentMethod: "whatsapp",
      paymentStatus: "pending",
      fulfillmentStatus: "pending",
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({
      orderId: doc._id,
      orderNumber: orderId, // same key manual-order returns
      humanOrderId: orderId, // what the checkout page reads
      subtotal,
      shippingCharge,
      totalAmount,
    });
  } catch (err) {
    console.error("whatsapp-order error:", err);
    return fail("Could not place order. Please try again.", 500);
  }
}