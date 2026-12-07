import { NextResponse } from "next/server";
import { listPayoutDestinations, paymentFailure } from "@/lib/payments";
import { requireAdmin } from "@/lib/server";

export async function GET(req: Request) {
  const a = await requireAdmin(req, "payments:withdraw");
  if (a.error) return a.error;
  try {
    return NextResponse.json({ destinations: await listPayoutDestinations() });
  } catch (error) {
    return paymentFailure(error);
  }
}
