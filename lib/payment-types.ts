export type DonationStatus = "pending" | "paid" | "expired" | "failed" | "refunded";
export type WithdrawalStatus = "requested" | "processing" | "paid" | "failed" | "canceled";

/** All amounts are integer cents in the configured currency. */
export type Balance = {
  availableCents: number;
  reservedCents: number;
  receivedCents: number;
  paidOutCents: number;
  refundedCents: number;
};

export type PayoutDestination = { id: string; label: string };

export type DonationRecord = {
  id: string;
  amountCents: number;
  netCents: number | null;
  status: DonationStatus;
  createdAt: string;
  paidAt: string | null;
};

export type WithdrawalRecord = {
  id: string;
  amountCents: number;
  status: WithdrawalStatus;
  destinationLabel: string;
  createdAt: string;
  updatedAt: string;
  failureReason: string | null;
};

export type PaymentsOverview = {
  app: { id: string; name: string; enabled: boolean; donationsEnabled: boolean };
  balance: Balance;
  donations: DonationRecord[];
  withdrawals: WithdrawalRecord[];
  canWrite: boolean;
  canWithdraw: boolean;
};

export const DONATION_STATUS_LABEL: Record<DonationStatus, string> = {
  pending: "Pending",
  paid: "Received",
  expired: "Expired",
  failed: "Failed",
  refunded: "Refunded",
};

export const WITHDRAWAL_STATUS_LABEL: Record<WithdrawalStatus, string> = {
  requested: "Reserved",
  processing: "Sent to Stripe",
  paid: "Paid out",
  failed: "Failed (funds returned)",
  canceled: "Canceled",
};
