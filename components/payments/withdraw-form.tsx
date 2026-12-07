"use client";
import { FormEvent, useState } from "react";
import { apiCall } from "@/lib/api-client";
import { WITHDRAWAL_MIN_CENTS, dollarsToCents, formatMoney } from "@/lib/payment-config";
import type { PayoutDestination } from "@/lib/payment-types";

type Props = {
  appId: string;
  destinations: PayoutDestination[];
  destinationsError?: string;
  availableCents: number;
  onChanged: () => void;
};

export function WithdrawForm({ appId, destinations, destinationsError, availableCents, onChanged }: Props) {
  const [amount, setAmount] = useState("");
  const [chosenId, setChosenId] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const destinationId = destinations.some((item) => item.id === chosenId) ? chosenId : (destinations[0]?.id ?? "");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amountCents = dollarsToCents(amount);
    if (!Number.isInteger(amountCents) || amountCents < WITHDRAWAL_MIN_CENTS) {
      setError(`Enter at least ${formatMoney(WITHDRAWAL_MIN_CENTS)}.`);
      return;
    }
    if (amountCents > availableCents) {
      setError(`Only ${formatMoney(Math.max(availableCents, 0))} is available.`);
      return;
    }
    if (!destinationId) {
      setError("Add a bank account in Stripe first.");
      return;
    }

    setError("");
    setNote("");
    setBusy(true);
    try {
      await apiCall(`/api/apps/${appId}/withdrawals`, {
        method: "POST",
        body: JSON.stringify({ amountCents, destinationId }),
      });
      setAmount("");
      setNote("Withdrawal requested. The amount is reserved until you send it or cancel.");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card workflow-card" aria-labelledby="withdraw-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">WITHDRAW</p>
          <h2 id="withdraw-heading">Request a withdrawal</h2>
          <p className="mut">
            Each request reserves the amount from your balance. Send it when you are ready; Stripe pays it to the bank account you select.
          </p>
        </div>
      </div>
      {destinationsError && <p className="form-error" role="alert">{destinationsError}</p>}
      {!destinationsError && destinations.length === 0 && (
        <p className="mut">No bank accounts found in Stripe. Add one in your Stripe Dashboard, then refresh this page.</p>
      )}
      <form onSubmit={submit} className="app-form">
        <div className="form-grid">
          <label className="form-field">
            Amount (USD)
            <input
              type="number"
              inputMode="decimal"
              min={WITHDRAWAL_MIN_CENTS / 100}
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
              placeholder="10.00"
            />
            <span className="field-hint">
              Available: {formatMoney(Math.max(availableCents, 0))}. Minimum {formatMoney(WITHDRAWAL_MIN_CENTS)}.
            </span>
          </label>
          <label className="form-field">
            Bank account
            <select value={destinationId} onChange={(event) => setChosenId(event.target.value)} disabled={destinations.length === 0}>
              {destinations.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {note && <p className="form-note" role="status">{note}</p>}
        <div className="form-footer">
          <p className="mut">Stripe may hold a payout that exceeds its own available balance; such payouts show as failed here.</p>
          <button type="submit" disabled={busy || destinations.length === 0}>
            {busy ? "Requesting…" : "Request withdrawal"}
          </button>
        </div>
      </form>
    </section>
  );
}
