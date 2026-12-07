import type Stripe from "stripe";
import {
  closeOpenDonation,
  completeWithdrawal,
  creditDonation,
  failWithdrawal,
  findDonationByPaymentIntent,
  refundDonation,
  settledNetCents,
} from "./payments";
import { audit } from "./server";

type ObjectWithId = string | { id: string } | null | undefined;
const idOf = (value: ObjectWithId) => (typeof value === "string" ? value : value?.id ?? null);

export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return creditCheckoutSession(event.data.object as Stripe.Checkout.Session);
    case "checkout.session.async_payment_failed":
      return closeCheckoutSession(event.data.object as Stripe.Checkout.Session, "failed");
    case "checkout.session.expired":
      return closeCheckoutSession(event.data.object as Stripe.Checkout.Session, "expired");
    case "charge.refunded":
      return refundCharge(event.data.object as Stripe.Charge);
    case "payout.paid":
      return markPayoutPaid(event.data.object as Stripe.Payout);
    case "payout.failed":
    case "payout.canceled":
      return markPayoutFailed(event.data.object as Stripe.Payout);
    default:
      return;
  }
}

async function creditCheckoutSession(session: Stripe.Checkout.Session): Promise<void> {
  // Delayed payment methods finish later through checkout.session.async_payment_succeeded.
  if (session.payment_status !== "paid") return;
  const appId = session.metadata?.appId;
  const donationId = session.metadata?.donationId;
  const paymentIntentId = idOf(session.payment_intent);
  if (!appId || !donationId || !paymentIntentId || session.amount_total === null) {
    console.warn("[stripe] checkout session without donation metadata", session.id);
    return;
  }

  const netCents = await settledNetCents(paymentIntentId);
  const result = await creditDonation(appId, donationId, {
    sessionId: session.id,
    paymentIntentId,
    grossCents: session.amount_total,
    currency: session.currency ?? "",
    netCents,
  });
  if (result === "credited") {
    await audit("stripe", "donation.received", appId, { donationId, grossCents: session.amount_total, netCents });
  } else if (result === "mismatch") {
    console.error("[stripe] donation does not match its checkout session", { appId, donationId, sessionId: session.id });
    await audit("stripe", "donation.mismatch", appId, { donationId, sessionId: session.id });
  }
}

async function closeCheckoutSession(session: Stripe.Checkout.Session, status: "failed" | "expired"): Promise<void> {
  const appId = session.metadata?.appId;
  const donationId = session.metadata?.donationId;
  if (!appId || !donationId) return;
  await closeOpenDonation(appId, donationId, status);
}

async function refundCharge(charge: Stripe.Charge): Promise<void> {
  if (!charge.refunded) {
    console.warn("[stripe] partial refund not applied to the donation ledger", charge.id);
    return;
  }
  const paymentIntentId = idOf(charge.payment_intent);
  if (!paymentIntentId) return;
  const donation = await findDonationByPaymentIntent(paymentIntentId);
  if (!donation) return;
  if (await refundDonation(donation.appId, donation.donationId)) {
    await audit("stripe", "donation.refunded", donation.appId, { donationId: donation.donationId });
  }
}

function payoutTarget(payout: Stripe.Payout): { appId: string; withdrawalId: string } | null {
  const appId = payout.metadata?.appId;
  const withdrawalId = payout.metadata?.withdrawalId;
  return appId && withdrawalId ? { appId, withdrawalId } : null;
}

async function markPayoutPaid(payout: Stripe.Payout): Promise<void> {
  const target = payoutTarget(payout);
  if (!target) return;
  if (await completeWithdrawal(target.appId, target.withdrawalId, payout.id)) {
    await audit("stripe", "withdrawal.paid", target.appId, { withdrawalId: target.withdrawalId, payoutId: payout.id });
  }
}

async function markPayoutFailed(payout: Stripe.Payout): Promise<void> {
  const target = payoutTarget(payout);
  if (!target) return;
  const reason = payout.failure_message ?? `Stripe reported the payout as ${payout.status}.`;
  if (await failWithdrawal(target.appId, target.withdrawalId, reason)) {
    await audit("stripe", "withdrawal.failed", target.appId, { withdrawalId: target.withdrawalId, reason });
  }
}
