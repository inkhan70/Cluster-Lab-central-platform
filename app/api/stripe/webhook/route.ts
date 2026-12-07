import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { PaymentError, paymentFailure, stripe } from "@/lib/payments";
import { handleStripeEvent } from "@/lib/payments-webhook";

export async function POST(req: Request) {
  try {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret) throw new PaymentError("Stripe webhook secret is not configured: STRIPE_WEBHOOK_SECRET is missing.", 503);
    const signature = req.headers.get("stripe-signature");
    if (!signature) return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });

    const payload = await req.text();
    let event: Stripe.Event;
    try {
      event = stripe().webhooks.constructEvent(payload, signature, secret);
    } catch {
      return NextResponse.json({ error: "Signature verification failed." }, { status: 400 });
    }

    await handleStripeEvent(event);
    return NextResponse.json({ received: true });
  } catch (error) {
    return paymentFailure(error);
  }
}
