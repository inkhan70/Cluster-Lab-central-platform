import { NextResponse } from "next/server";
import { getBalance, listRecentDonations, listRecentWithdrawals, paymentFailure } from "@/lib/payments";
import type { PaymentsOverview } from "@/lib/payment-types";
import { appId as appIdSchema, can } from "@/lib/schemas";
import { db, requireAdmin } from "@/lib/server";

export async function GET(req: Request, { params }: { params: { appId: string } }) {
  const a = await requireAdmin(req, "payments:read");
  if (a.error) return a.error;
  if (!appIdSchema.safeParse(params.appId).success) return NextResponse.json({ error: "bad app id" }, { status: 400 });

  try {
    const appSnap = await db().doc(`apps/${params.appId}`).get();
    if (!appSnap.exists) return NextResponse.json({ error: "not found" }, { status: 404 });
    const [balance, donations, withdrawals] = await Promise.all([
      getBalance(params.appId),
      listRecentDonations(params.appId),
      listRecentWithdrawals(params.appId),
    ]);
    const overview: PaymentsOverview = {
      app: {
        id: appSnap.id,
        name: String(appSnap.get("name") ?? params.appId),
        enabled: appSnap.get("enabled") === true,
        donationsEnabled: appSnap.get("donationsEnabled") === true,
      },
      balance,
      donations,
      withdrawals,
      canWrite: can(a.role, "apps:write"),
      canWithdraw: can(a.role, "payments:withdraw"),
    };
    return NextResponse.json(overview);
  } catch (error) {
    return paymentFailure(error);
  }
}
