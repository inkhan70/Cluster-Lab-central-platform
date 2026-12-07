import { NextResponse } from "next/server";
import Stripe from "stripe";
import type { DocumentData } from "firebase-admin/firestore";
import { CURRENCY, formatMoney } from "./payment-config";
import type {
  Balance,
  DonationRecord,
  DonationStatus,
  PayoutDestination,
  WithdrawalRecord,
  WithdrawalStatus,
} from "./payment-types";
import { db } from "./server";

export class PaymentError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "PaymentError";
  }
}

let stripeClient: Stripe | null = null;
let platformAccountId: string | null = null;

function stripeSecretKey(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new PaymentError("Payments are not configured: STRIPE_SECRET_KEY is missing.", 503);
  return key;
}

export function stripe(): Stripe {
  stripeClient ??= new Stripe(stripeSecretKey());
  return stripeClient;
}

/** The SDK requires an explicit account ID, so the platform's own ID is read once from the REST account endpoint. */
async function getPlatformAccountId(): Promise<string> {
  if (platformAccountId) return platformAccountId;
  const response = await fetch("https://api.stripe.com/v1/account", {
    headers: { Authorization: `Bearer ${stripeSecretKey()}` },
    cache: "no-store",
  });
  const body = (await response.json()) as { id?: string; error?: { message?: string } };
  if (!response.ok || !body.id) {
    throw new PaymentError(`Could not read the Stripe account: ${body.error?.message ?? response.status}`, 502);
  }
  platformAccountId = body.id;
  return body.id;
}

export function paymentFailure(error: unknown) {
  if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("[payments] unexpected failure", error);
  return NextResponse.json({ error: "Payment request failed. Check the server logs for details." }, { status: 500 });
}

const now = () => new Date().toISOString();
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const balanceRef = (appId: string) => db().doc(`apps/${appId}/finance/balance`);
const donationsCol = (appId: string) => db().collection(`apps/${appId}/donations`);
const withdrawalsCol = (appId: string) => db().collection(`apps/${appId}/withdrawals`);

function readBalance(data: DocumentData | undefined): Balance {
  return {
    availableCents: num(data?.availableCents),
    reservedCents: num(data?.reservedCents),
    receivedCents: num(data?.receivedCents),
    paidOutCents: num(data?.paidOutCents),
    refundedCents: num(data?.refundedCents),
  };
}

export async function getBalance(appId: string): Promise<Balance> {
  return readBalance((await balanceRef(appId).get()).data());
}

export async function listRecentDonations(appId: string): Promise<DonationRecord[]> {
  const snap = await donationsCol(appId).orderBy("createdAt", "desc").limit(25).get();
  return snap.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      amountCents: num(data.amountCents),
      netCents: typeof data.netCents === "number" ? data.netCents : null,
      status: data.status as DonationStatus,
      createdAt: String(data.createdAt),
      paidAt: typeof data.paidAt === "string" ? data.paidAt : null,
    };
  });
}

export async function listRecentWithdrawals(appId: string): Promise<WithdrawalRecord[]> {
  const snap = await withdrawalsCol(appId).orderBy("createdAt", "desc").limit(25).get();
  return snap.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      amountCents: num(data.amountCents),
      status: data.status as WithdrawalStatus,
      destinationLabel: String(data.destinationLabel ?? ""),
      createdAt: String(data.createdAt),
      updatedAt: String(data.updatedAt ?? data.createdAt),
      failureReason: typeof data.failureReason === "string" ? data.failureReason : null,
    };
  });
}

/** Creates a hosted Stripe Checkout session for a voluntary donation and returns its redirect URL. */
export async function startDonationCheckout(appId: string, appName: string, amountCents: number, origin: string): Promise<string> {
  const client = stripe();
  const donationRef = donationsCol(appId).doc();
  const createdAt = now();
  await donationRef.set({
    amountCents,
    currency: CURRENCY,
    netCents: null,
    status: "pending",
    stripeSessionId: null,
    stripePaymentIntentId: null,
    createdAt,
    updatedAt: createdAt,
  });

  const metadata = { appId, donationId: donationRef.id };
  try {
    const session = await client.checkout.sessions.create(
      {
        mode: "payment",
        ui_mode: "hosted_page",
        submit_type: "donate",
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: CURRENCY,
              unit_amount: amountCents,
              product_data: { name: `Support ${appName}` },
            },
          },
        ],
        success_url: `${origin}/support/${appId}?status=thanks`,
        cancel_url: `${origin}/support/${appId}?status=cancelled`,
        metadata,
        payment_intent_data: { metadata },
      },
      { idempotencyKey: `donation-session-${donationRef.id}` },
    );
    if (!session.url) throw new PaymentError("Stripe did not return a checkout link. Try again.", 502);
    await donationRef.update({ stripeSessionId: session.id, updatedAt: now() });
    return session.url;
  } catch (error) {
    await donationRef.update({ status: "failed", updatedAt: now() });
    throw error;
  }
}

export type PaidCheckout = {
  sessionId: string;
  paymentIntentId: string;
  grossCents: number;
  currency: string;
  netCents: number;
};

/** Credits a paid donation exactly once. Repeated webhook deliveries return "already". */
export async function creditDonation(
  appId: string,
  donationId: string,
  paid: PaidCheckout,
): Promise<"credited" | "already" | "mismatch" | "missing"> {
  return db().runTransaction(async (tx) => {
    const donationRef = donationsCol(appId).doc(donationId);
    const donationSnap = await tx.get(donationRef);
    if (!donationSnap.exists) return "missing";
    const donation = donationSnap.data() ?? {};
    if (donation.status === "paid" || donation.status === "refunded") return "already";
    if (donation.stripeSessionId !== paid.sessionId || donation.amountCents !== paid.grossCents || paid.currency !== CURRENCY) {
      return "mismatch";
    }

    const ledgerRef = balanceRef(appId);
    const balance = readBalance((await tx.get(ledgerRef)).data());
    const at = now();
    tx.update(donationRef, {
      status: "paid",
      netCents: paid.netCents,
      stripePaymentIntentId: paid.paymentIntentId,
      paidAt: at,
      updatedAt: at,
    });
    tx.set(
      ledgerRef,
      {
        availableCents: balance.availableCents + paid.netCents,
        receivedCents: balance.receivedCents + paid.netCents,
        updatedAt: at,
      },
      { merge: true },
    );
    return "credited";
  });
}

export async function closeOpenDonation(appId: string, donationId: string, status: "expired" | "failed"): Promise<void> {
  await db().runTransaction(async (tx) => {
    const donationRef = donationsCol(appId).doc(donationId);
    const donationSnap = await tx.get(donationRef);
    if (!donationSnap.exists || donationSnap.get("status") !== "pending") return;
    tx.update(donationRef, { status, updatedAt: now() });
  });
}

/** Removes a previously credited donation from the available balance after a full refund. */
export async function refundDonation(appId: string, donationId: string): Promise<boolean> {
  return db().runTransaction(async (tx) => {
    const donationRef = donationsCol(appId).doc(donationId);
    const donationSnap = await tx.get(donationRef);
    if (!donationSnap.exists || donationSnap.get("status") !== "paid") return false;
    const netCents = num(donationSnap.get("netCents"));
    const ledgerRef = balanceRef(appId);
    const balance = readBalance((await tx.get(ledgerRef)).data());
    const at = now();
    tx.update(donationRef, { status: "refunded", updatedAt: at });
    tx.set(
      ledgerRef,
      {
        availableCents: balance.availableCents - netCents,
        refundedCents: balance.refundedCents + netCents,
        updatedAt: at,
      },
      { merge: true },
    );
    return true;
  });
}

export async function findDonationByPaymentIntent(paymentIntentId: string): Promise<{ appId: string; donationId: string } | null> {
  const snap = await db().collectionGroup("donations").where("stripePaymentIntentId", "==", paymentIntentId).limit(1).get();
  const match = snap.docs[0];
  const appId = match?.ref.parent.parent?.id;
  return match && appId ? { appId, donationId: match.id } : null;
}

/** Reads the settled amount after Stripe fees. Throws until the balance transaction exists, so Stripe retries the webhook. */
export async function settledNetCents(paymentIntentId: string): Promise<number> {
  const intent = await stripe().paymentIntents.retrieve(paymentIntentId, {
    expand: ["latest_charge.balance_transaction"],
  });
  const charge = intent.latest_charge;
  if (!charge || typeof charge === "string") throw new Error(`Charge for ${paymentIntentId} is not available yet.`);
  const transaction = charge.balance_transaction;
  if (!transaction || typeof transaction === "string") {
    throw new Error(`Balance transaction for ${paymentIntentId} is not available yet.`);
  }
  if (transaction.currency !== CURRENCY) throw new Error(`Unexpected settlement currency for ${paymentIntentId}.`);
  return transaction.net;
}

/** Bank accounts saved in the Stripe account that can receive a payout in the configured currency. */
export async function listPayoutDestinations(): Promise<PayoutDestination[]> {
  const accountId = await getPlatformAccountId();
  const externals = await stripe().accounts.listExternalAccounts(accountId, { limit: 100 });
  return externals.data.flatMap((item) => {
    if (item.object !== "bank_account" || item.currency !== CURRENCY) return [];
    if (item.status === "errored" || item.status === "verification_failed") return [];
    return [{ id: item.id, label: `${item.bank_name ?? "Bank account"} ••••${item.last4}` }];
  });
}

/** Reserves funds for a withdrawal. The balance check and the reservation run in one transaction. */
export async function requestWithdrawal(
  appId: string,
  input: { amountCents: number; destination: PayoutDestination; requestedBy: string },
): Promise<string> {
  const withdrawalRef = withdrawalsCol(appId).doc();
  await db().runTransaction(async (tx) => {
    const ledgerRef = balanceRef(appId);
    const balance = readBalance((await tx.get(ledgerRef)).data());
    if (balance.availableCents < input.amountCents) {
      throw new PaymentError(`Only ${formatMoney(Math.max(balance.availableCents, 0))} is available to withdraw.`, 409);
    }
    const at = now();
    tx.set(withdrawalRef, {
      amountCents: input.amountCents,
      currency: CURRENCY,
      status: "requested",
      destinationId: input.destination.id,
      destinationLabel: input.destination.label,
      stripePayoutId: null,
      failureReason: null,
      requestedBy: input.requestedBy,
      createdAt: at,
      updatedAt: at,
    });
    tx.set(
      ledgerRef,
      {
        availableCents: balance.availableCents - input.amountCents,
        reservedCents: balance.reservedCents + input.amountCents,
        updatedAt: at,
      },
      { merge: true },
    );
  });
  return withdrawalRef.id;
}

/** Moves a withdrawal out of the reserved state and returns its funds to the available balance. */
async function releaseReservation(
  appId: string,
  withdrawalId: string,
  status: "canceled" | "failed",
  reason: string | null,
  allowedFrom: WithdrawalStatus[],
): Promise<boolean> {
  return db().runTransaction(async (tx) => {
    const withdrawalRef = withdrawalsCol(appId).doc(withdrawalId);
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (!withdrawalSnap.exists) throw new PaymentError("Withdrawal not found.", 404);
    if (!allowedFrom.includes(withdrawalSnap.get("status"))) return false;
    const amount = num(withdrawalSnap.get("amountCents"));
    const ledgerRef = balanceRef(appId);
    const balance = readBalance((await tx.get(ledgerRef)).data());
    const at = now();
    tx.update(withdrawalRef, { status, failureReason: reason, updatedAt: at });
    tx.set(
      ledgerRef,
      {
        availableCents: balance.availableCents + amount,
        reservedCents: balance.reservedCents - amount,
        updatedAt: at,
      },
      { merge: true },
    );
    return true;
  });
}

export async function cancelWithdrawal(appId: string, withdrawalId: string): Promise<void> {
  const released = await releaseReservation(appId, withdrawalId, "canceled", null, ["requested"]);
  if (!released) throw new PaymentError("Only requested withdrawals can be canceled.", 409);
}

export async function failWithdrawal(appId: string, withdrawalId: string, reason: string): Promise<boolean> {
  return releaseReservation(appId, withdrawalId, "failed", reason, ["requested", "processing"]);
}

export async function completeWithdrawal(appId: string, withdrawalId: string, payoutId: string): Promise<boolean> {
  return db().runTransaction(async (tx) => {
    const withdrawalRef = withdrawalsCol(appId).doc(withdrawalId);
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (!withdrawalSnap.exists) throw new PaymentError("Withdrawal not found.", 404);
    if (withdrawalSnap.get("status") !== "processing") return false;
    const amount = num(withdrawalSnap.get("amountCents"));
    const ledgerRef = balanceRef(appId);
    const balance = readBalance((await tx.get(ledgerRef)).data());
    const at = now();
    tx.update(withdrawalRef, { status: "paid", stripePayoutId: payoutId, paidAt: at, updatedAt: at });
    tx.set(
      ledgerRef,
      {
        reservedCents: balance.reservedCents - amount,
        paidOutCents: balance.paidOutCents + amount,
        updatedAt: at,
      },
      { merge: true },
    );
    return true;
  });
}

async function beginPayout(appId: string, withdrawalId: string): Promise<{ amountCents: number; destinationId: string }> {
  return db().runTransaction(async (tx) => {
    const withdrawalRef = withdrawalsCol(appId).doc(withdrawalId);
    const withdrawalSnap = await tx.get(withdrawalRef);
    if (!withdrawalSnap.exists) throw new PaymentError("Withdrawal not found.", 404);
    const status = withdrawalSnap.get("status");
    if (status !== "requested" && status !== "processing") {
      throw new PaymentError("This withdrawal can no longer be sent.", 409);
    }
    tx.update(withdrawalRef, { status: "processing", updatedAt: now() });
    return {
      amountCents: num(withdrawalSnap.get("amountCents")),
      destinationId: String(withdrawalSnap.get("destinationId")),
    };
  });
}

/**
 * Sends a reserved withdrawal through Stripe. The idempotency key is the withdrawal ID, so
 * retrying an unconfirmed send cannot create a second payout. Only a definitive rejection
 * returns the funds; an unknown outcome leaves the withdrawal in processing for a retry or webhook.
 */
export async function sendPayout(appId: string, withdrawalId: string): Promise<{ payoutId: string }> {
  const { amountCents, destinationId } = await beginPayout(appId, withdrawalId);
  const client = stripe();
  try {
    const payout = await client.payouts.create(
      {
        amount: amountCents,
        currency: CURRENCY,
        destination: destinationId,
        description: `Support withdrawal ${withdrawalId}`,
        metadata: { appId, withdrawalId },
      },
      { idempotencyKey: `withdrawal-${withdrawalId}` },
    );
    await withdrawalsCol(appId).doc(withdrawalId).update({ stripePayoutId: payout.id, updatedAt: now() });
    return { payoutId: payout.id };
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError) {
      await failWithdrawal(appId, withdrawalId, error.message);
      throw new PaymentError(`Stripe rejected the payout: ${error.message}`, 422);
    }
    console.error("[payments] payout outcome unknown", { appId, withdrawalId, error });
    throw new PaymentError(
      "Stripe did not confirm the payout. It stays in processing; select Retry send to try again safely.",
      502,
    );
  }
}
