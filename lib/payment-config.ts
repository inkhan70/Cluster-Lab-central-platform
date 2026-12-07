export const CURRENCY = "usd";
export const DONATION_PRESETS_CENTS = [300, 500, 1000, 2500] as const;
export const DONATION_MIN_CENTS = 100;
export const DONATION_MAX_CENTS = 50_000;
export const WITHDRAWAL_MIN_CENTS = 1_000;
export const WITHDRAWAL_MAX_CENTS = 10_000_000;

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: CURRENCY.toUpperCase() });
const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export const formatMoney = (cents: number) => money.format(cents / 100);
export const formatDateTime = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : "—");

/** Converts a dollar string from a form field into integer cents; returns NaN for anything that is not a number. */
export function dollarsToCents(value: string): number {
  const amount = Number(value.trim());
  return Number.isFinite(amount) ? Math.round(amount * 100) : Number.NaN;
}
