"use client";
import { FormEvent, useState } from "react";
import { DONATION_MAX_CENTS, DONATION_MIN_CENTS, DONATION_PRESETS_CENTS, formatMoney, dollarsToCents } from "@/lib/payment-config";

type Props = { appId: string; appName: string; status: "thanks" | "cancelled" | null };

const STATUS_MESSAGE = {
  thanks: "Thank you for your support. Stripe confirms the payment; it can take a moment to appear in the app's totals.",
  cancelled: "Your donation was cancelled. No money was taken.",
} as const;

export function DonationForm({ appId, appName, status }: Props) {
  const [presetCents, setPresetCents] = useState<number>(DONATION_PRESETS_CENTS[1]);
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const customCents = custom.trim() ? dollarsToCents(custom) : null;
  const amountCents = customCents ?? presetCents;
  const amountValid = Number.isInteger(amountCents) && amountCents >= DONATION_MIN_CENTS && amountCents <= DONATION_MAX_CENTS;

  const choosePreset = (cents: number) => {
    setCustom("");
    setPresetCents(cents);
  };

  const donate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!amountValid) {
      setError(`Enter an amount from ${formatMoney(DONATION_MIN_CENTS)} to ${formatMoney(DONATION_MAX_CENTS)}.`);
      return;
    }
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/support/${appId}/checkout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountCents }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.url !== "string") {
        throw new Error(payload.error ?? "Could not start checkout. Try again.");
      }
      window.location.assign(payload.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <section className="card workflow-card" aria-labelledby="donate-heading">
      {status && <p className="form-note" role="status">{STATUS_MESSAGE[status]}</p>}
      <h2 id="donate-heading">Choose an amount</h2>
      <form onSubmit={donate} className="app-form">
        <div className="button-row" role="group" aria-label="Suggested amounts">
          {DONATION_PRESETS_CENTS.map((cents) => {
            const selected = !custom.trim() && presetCents === cents;
            return (
              <button
                key={cents}
                type="button"
                className={selected ? "" : "button-secondary"}
                aria-pressed={selected}
                onClick={() => choosePreset(cents)}
              >
                {formatMoney(cents)}
              </button>
            );
          })}
        </div>
        <label className="form-field">
          Other amount (USD)
          <input
            type="number"
            inputMode="decimal"
            min={DONATION_MIN_CENTS / 100}
            max={DONATION_MAX_CENTS / 100}
            step="0.01"
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            placeholder="5.00"
          />
          <span className="field-hint">
            Between {formatMoney(DONATION_MIN_CENTS)} and {formatMoney(DONATION_MAX_CENTS)}.
          </span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-footer">
          <p className="mut">You will confirm the amount on Stripe&apos;s secure payment page.</p>
          <button type="submit" disabled={busy || !amountValid}>
            {busy ? "Opening payment…" : `Donate ${amountValid ? formatMoney(amountCents) : ""}`.trim()}
          </button>
        </div>
      </form>
    </section>
  );
}
