import { NextResponse } from "next/server";
import { listPayoutDestinations, paymentFailure, requestWithdrawal } from "@/lib/payments";
import { appId as appIdSchema, withdrawalCreate } from "@/lib/schemas";
import { audit, db, requireAdmin } from "@/lib/server";

export async function POST(req: Request, { params }: { params: { appId: string } }) {
  const a = await requireAdmin(req, "payments:withdraw");
  if (a.error) return a.error;
  if (!appIdSchema.safeParse(params.appId).success) return NextResponse.json({ error: "bad app id" }, { status: 400 });
  const body = withdrawalCreate.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: body.error.flatten() }, { status: 400 });

  try {
    if (!(await db().doc(`apps/${params.appId}`).get()).exists) {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    // The label is looked up server-side so the client cannot pick a destination Stripe does not list.
    const destination = (await listPayoutDestinations()).find((item) => item.id === body.data.destinationId);
    if (!destination) {
      return NextResponse.json({ error: "Choose a bank account that is saved in your Stripe account." }, { status: 400 });
    }
    const id = await requestWithdrawal(params.appId, {
      amountCents: body.data.amountCents,
      destination,
      requestedBy: a.email ?? a.uid!,
    });
    await audit(a.uid!, "withdrawal.request", params.appId, {
      withdrawalId: id,
      amountCents: body.data.amountCents,
      destination: destination.label,
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return paymentFailure(error);
  }
}
