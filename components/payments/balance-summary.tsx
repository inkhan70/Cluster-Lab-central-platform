import { formatMoney } from "@/lib/payment-config";
import type { Balance } from "@/lib/payment-types";

const ITEMS: { key: keyof Balance; label: string; hint: string }[] = [
  { key: "availableCents", label: "Available to withdraw", hint: "Received donations minus withdrawals and refunds." },
  { key: "reservedCents", label: "Reserved", hint: "Held for withdrawals that are not finished yet." },
  { key: "receivedCents", label: "Total received", hint: "Donations after Stripe fees." },
  { key: "paidOutCents", label: "Paid out", hint: "Sent to your bank account by Stripe." },
  { key: "refundedCents", label: "Refunded", hint: "Refunds reduce the available balance." },
];

export function BalanceSummary({ balance }: { balance: Balance }) {
  return (
    <section className="grid" aria-label="Balance summary">
      {ITEMS.map((item) => (
        <article className="card" key={item.key}>
          <p className="eyebrow">{item.label}</p>
          <h3>{formatMoney(balance[item.key])}</h3>
          <p className="field-hint">{item.hint}</p>
        </article>
      ))}
    </section>
  );
}
