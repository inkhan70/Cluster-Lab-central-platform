import { NextResponse } from "next/server";
import { paymentFailure, startDonationCheckout } from "@/lib/payments";
import { DONATION_MAX_CENTS, DONATION_MIN_CENTS, formatMoney } from "@/lib/payment-config";
import { appId as appIdSchema, donationAmount } from "@/lib/schemas";
import { db } from "@/lib/server";

export async function POST(req: Request, { params }: { params: { appId: string } }) {
  if (!appIdSchema.safeParse(params.appId).success) return NextResponse.json({ error: "bad app id" }, { status: 400 });
  const parsed = donationAmount.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: `Choose an amount from ${formatMoney(DONATION_MIN_CENTS)} to ${formatMoney(DONATION_MAX_CENTS)}.` },
      { status: 400 },
    );
  }

  try {
    const appSnap = await db().doc(`apps/${params.appId}`).get();
    if (!appSnap.exists || appSnap.get("enabled") !== true || appSnap.get("donationsEnabled") !== true) {
      return NextResponse.json({ error: "Donations are not available for this app." }, { status: 404 });
    }
    const url = await startDonationCheckout(
      params.appId,
      String(appSnap.get("name")),
      parsed.data.amountCents,
      new URL(req.url).origin,
    );
    return NextResponse.json({ url });
  } catch (error) {
    return paymentFailure(error);
  }
}
