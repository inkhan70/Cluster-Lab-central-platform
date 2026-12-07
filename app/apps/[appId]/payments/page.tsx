import type { Metadata } from "next";
import { PaymentsDashboard } from "@/components/payments/payments-dashboard";

export const metadata: Metadata = { title: "Donations & payouts" };

export default function PaymentsPage({ params }: { params: { appId: string } }) {
  return <PaymentsDashboard appId={params.appId} />;
}
