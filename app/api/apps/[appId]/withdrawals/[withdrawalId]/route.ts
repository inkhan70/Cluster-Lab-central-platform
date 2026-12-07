import { NextResponse } from "next/server";
import { cancelWithdrawal, paymentFailure, sendPayout } from "@/lib/payments";
import { appId as appIdSchema, withdrawalAction } from "@/lib/schemas";
import { audit, requireAdmin } from "@/lib/server";

const WITHDRAWAL_ID = /^[A-Za-z0-9]{10,40}$/;

export async function PATCH(req: Request, { params }: { params: { appId: string; withdrawalId: string } }) {
  const a = await requireAdmin(req, "payments:withdraw");
  if (a.error) return a.error;
  if (!appIdSchema.safeParse(params.appId).success || !WITHDRAWAL_ID.test(params.withdrawalId)) {
    return NextResponse.json({ error: "bad id" }, { status: 400 });
  }
  const body = withdrawalAction.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: body.error.flatten() }, { status: 400 });

  try {
    if (body.data.action === "cancel") {
      await cancelWithdrawal(params.appId, params.withdrawalId);
      await audit(a.uid!, "withdrawal.cancel", params.appId, { withdrawalId: params.withdrawalId });
      return NextResponse.json({ ok: true });
    }

    const { payoutId } = await sendPayout(params.appId, params.withdrawalId);
    await audit(a.uid!, "withdrawal.send", params.appId, { withdrawalId: params.withdrawalId, payoutId });
    return NextResponse.json({ ok: true, payoutId });
  } catch (error) {
    return paymentFailure(error);
  }
}
