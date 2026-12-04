import { NextResponse } from "next/server";
import { applyPromoCode } from "@/lib/promo";
// 👇 Adjust this import to wherever your Sanity client lives.
import { client } from "@/sanity/lib/client";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { code, subtotal } = await req.json();

    if (typeof code !== "string" || !code.trim()) {
      return NextResponse.json({ error: "Enter a promo code" }, { status: 400 });
    }
    const sub = Number(subtotal);
    if (!Number.isFinite(sub) || sub <= 0) {
      return NextResponse.json({ error: "Invalid order" }, { status: 400 });
    }

    const settings = await client.fetch(
      `*[_type == "settings"][0]{ promoCodes }`,
      {},
      { cache: "no-store" },
    );

    // TODO (only if you use usageLimit): count past orders that used this
    // code and pass the number as the 4th argument.
    const result = applyPromoCode(code, settings?.promoCodes, sub);

    if (!result.valid) {
      return NextResponse.json({ error: result.reason }, { status: 400 });
    }
    return NextResponse.json({ code: result.code, discount: result.discount });
  } catch {
    return NextResponse.json(
      { error: "Could not check promo code" },
      { status: 500 },
    );
  }
}