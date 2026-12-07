import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DonationForm } from "@/components/payments/donation-form";
import { appId as appIdSchema } from "@/lib/schemas";
import { db } from "@/lib/server";

type Props = { params: { appId: string }; searchParams: { status?: string } };

export const dynamic = "force-dynamic";

async function loadDonatableApp(appId: string) {
  if (!appIdSchema.safeParse(appId).success) return null;
  const snap = await db().doc(`apps/${appId}`).get();
  if (!snap.exists || snap.get("enabled") !== true || snap.get("donationsEnabled") !== true) return null;
  return { id: appId, name: String(snap.get("name")) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const app = await loadDonatableApp(params.appId);
  return { title: app ? `Support ${app.name}` : "Support" };
}

export default async function SupportPage({ params, searchParams }: Props) {
  const app = await loadDonatableApp(params.appId);
  if (!app) notFound();
  const status = searchParams.status === "thanks" || searchParams.status === "cancelled" ? searchParams.status : null;

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">VOLUNTARY SUPPORT</p>
          <h1>Support {app.name}</h1>
          <p className="mut">Donations are optional. They do not buy features or change what you get from the app.</p>
        </div>
      </header>
      <DonationForm appId={app.id} appName={app.name} status={status} />
    </main>
  );
}
