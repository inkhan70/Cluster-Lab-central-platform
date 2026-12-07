import { describe, expect, it } from "vitest";
import { dollarsToCents, formatMoney } from "../lib/payment-config";
import { PERMISSIONS, can, donationAmount, withdrawalAction, withdrawalCreate } from "../lib/schemas";

describe("donation amounts", () => {
  it("accepts whole-cent amounts between the minimum and maximum", () => {
    expect(donationAmount.safeParse({ amountCents: 100 }).success).toBe(true);
    expect(donationAmount.safeParse({ amountCents: 50_000 }).success).toBe(true);
  });

  it("rejects amounts outside the limits, fractions, and extra fields", () => {
    expect(donationAmount.safeParse({ amountCents: 99 }).success).toBe(false);
    expect(donationAmount.safeParse({ amountCents: 50_001 }).success).toBe(false);
    expect(donationAmount.safeParse({ amountCents: 500.5 }).success).toBe(false);
    expect(donationAmount.safeParse({ amountCents: 500, status: "paid" }).success).toBe(false);
  });
});

describe("withdrawal requests", () => {
  it("requires a Stripe bank account id and a minimum amount", () => {
    expect(withdrawalCreate.safeParse({ amountCents: 1_000, destinationId: "ba_1AbCdEf2" }).success).toBe(true);
    expect(withdrawalCreate.safeParse({ amountCents: 999, destinationId: "ba_1AbCdEf2" }).success).toBe(false);
    expect(withdrawalCreate.safeParse({ amountCents: 1_000, destinationId: "card_1AbCdEf2" }).success).toBe(false);
  });

  it("accepts only send or cancel actions", () => {
    expect(withdrawalAction.safeParse({ action: "send" }).success).toBe(true);
    expect(withdrawalAction.safeParse({ action: "refund" }).success).toBe(false);
  });
});

describe("payment permissions", () => {
  it("lets only the owner withdraw, while admins can read payments", () => {
    expect(can("owner", "payments:withdraw")).toBe(true);
    expect(can("admin", "payments:withdraw")).toBe(false);
    expect(can("admin", "payments:read")).toBe(true);
    expect(can("viewer", "payments:read")).toBe(false);
    expect(PERMISSIONS.viewer).not.toContain("payments:read");
  });
});

describe("money helpers", () => {
  it("converts form dollars to integer cents without floating-point drift", () => {
    expect(dollarsToCents("12.34")).toBe(1234);
    expect(dollarsToCents(" 5 ")).toBe(500);
    expect(Number.isNaN(dollarsToCents("abc"))).toBe(true);
  });

  it("formats cents as USD", () => {
    expect(formatMoney(2500)).toBe("$25.00");
  });
});
