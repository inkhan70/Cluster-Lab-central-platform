"use client";
import { onAuthStateChanged, User } from "firebase/auth";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { apiCall } from "@/lib/api-client";
import { auth } from "@/lib/client";
import type { PaymentsOverview, PayoutDestination } from "@/lib/payment-types";
import { BalanceSummary } from "./balance-summary";
import { DonationsTable } from "./donations-table";
import { WithdrawForm } from "./withdraw-form";
import { WithdrawalsTable } from "./withdrawals-table";

const fetchApi = (path: string) => apiCall(path);

export function PaymentsDashboard({ appId }: { appId: string }) {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState("");

  useEffect(
    () =>
      onAuthStateChanged(auth(), (next) => {
        setUser(next);
        setAuthChecked(true);
      }),
    [],
  );

  const overview = useSWR<PaymentsOverview>(user ? `/api/apps/${appId}/payments` : null, fetchApi);
  const destinations = useSWR<{ destinations: PayoutDestination[] }>(
    user && overview.data?.canWithdraw ? "/api/payouts/destinations" : null,
    fetchApi,
  );

  const setDonationsEnabled = async (enabled: boolean) => {
    setSettingsError("");
    setSavingSettings(true);
    try {
      await apiCall(`/api/apps/${appId}`, { method: "PATCH", body: JSON.stringify({ donationsEnabled: enabled }) });
      await overview.mutate();
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingSettings(false);
    }
  };

  if (!authChecked) return <main className="page-shell"><p className="mut" role="status">Loading…</p></main>;
  if (!user) {
    return (
      <main className="page-shell">
        <section className="login-card">
          <h1>Sign in required</h1>
          <p className="mut">Open the <Link href="/">dashboard</Link> and sign in first.</p>
        </section>
      </main>
    );
  }

  const header = (
    <header className="page-header">
      <div>
        <p className="eyebrow">SUPPORT &amp; PAYOUTS</p>
        <h1>{overview.data?.app.name ?? appId}</h1>
        <p className="mut">Voluntary donations from your users, and withdrawals to a bank account saved in Stripe.</p>
      </div>
      <Link className="button-link" href="/">← Dashboard</Link>
    </header>
  );

  if (overview.error) {
    return (
      <main className="page-shell">
        {header}
        <div className="card" role="alert">
          <p>{overview.error.message}</p>
          <button onClick={() => overview.mutate()}>Retry loading payments</button>
        </div>
      </main>
    );
  }
  if (!overview.data) return <main className="page-shell">{header}<p className="mut" role="status">Loading payments…</p></main>;

  const data = overview.data;
  const publicPath = `/support/${data.app.id}`;

  return (
    <main className="page-shell">
      {header}
      <section className="card workflow-card" aria-labelledby="public-page-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">PUBLIC PAGE</p>
            <h2 id="public-page-heading">Accept voluntary donations</h2>
          </div>
        </div>
        <label>
          <input
            type="checkbox"
            checked={data.app.donationsEnabled}
            disabled={!data.canWrite || savingSettings}
            onChange={(event) => setDonationsEnabled(event.target.checked)}
          />{" "}
          Show the donation page to users
        </label>
        <p className="mut">
          Donation page: <a href={publicPath}>{publicPath}</a>. Donations are optional and never unlock features.
        </p>
        {!data.app.enabled && <p className="field-hint">The app is disabled, so its donation page is hidden until you enable it.</p>}
        {settingsError && <p className="form-error" role="alert">{settingsError}</p>}
      </section>

      <BalanceSummary balance={data.balance} />

      {data.canWithdraw && (
        <WithdrawForm
          appId={appId}
          destinations={destinations.data?.destinations ?? []}
          destinationsError={destinations.error?.message}
          availableCents={data.balance.availableCents}
          onChanged={() => {
            overview.mutate();
            destinations.mutate();
          }}
        />
      )}

      <WithdrawalsTable
        appId={appId}
        withdrawals={data.withdrawals}
        canWithdraw={data.canWithdraw}
        onChanged={() => overview.mutate()}
      />

      <DonationsTable donations={data.donations} />
    </main>
  );
}
