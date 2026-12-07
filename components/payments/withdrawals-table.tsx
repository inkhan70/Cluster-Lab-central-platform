"use client";
import { useState } from "react";
import { apiCall } from "@/lib/api-client";
import { formatDateTime, formatMoney } from "@/lib/payment-config";
import { WITHDRAWAL_STATUS_LABEL, type WithdrawalRecord } from "@/lib/payment-types";

type Props = {
  appId: string;
  withdrawals: WithdrawalRecord[];
  canWithdraw: boolean;
  onChanged: () => void;
};

export function WithdrawalsTable({ appId, withdrawals, canWithdraw, onChanged }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const act = async (withdrawalId: string, action: "send" | "cancel") => {
    if (action === "send" && !confirm("Send this payout now? Stripe will transfer the reserved amount to the selected bank account.")) {
      return;
    }
    setError("");
    setBusyId(withdrawalId);
    try {
      await apiCall(`/api/apps/${appId}/withdrawals/${withdrawalId}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="dashboard-section" aria-labelledby="withdrawals-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">WITHDRAWALS</p>
          <h2 id="withdrawals-heading">Withdrawal history</h2>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {withdrawals.length === 0 ? (
        <p className="mut">No withdrawals yet.</p>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Requested</th>
                <th scope="col">Bank account</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {withdrawals.map((withdrawal) => {
                const actionable = canWithdraw && (withdrawal.status === "requested" || withdrawal.status === "processing");
                return (
                  <tr key={withdrawal.id}>
                    <td>{formatDateTime(withdrawal.createdAt)}</td>
                    <td>{withdrawal.destinationLabel}</td>
                    <td>{formatMoney(withdrawal.amountCents)}</td>
                    <td>
                      {WITHDRAWAL_STATUS_LABEL[withdrawal.status]}
                      {withdrawal.failureReason && <span className="field-hint"> — {withdrawal.failureReason}</span>}
                    </td>
                    <td>
                      {actionable && (
                        <span className="button-row">
                          <button onClick={() => act(withdrawal.id, "send")} disabled={busyId !== null}>
                            {withdrawal.status === "requested" ? "Send payout" : "Retry send"}
                          </button>
                          {withdrawal.status === "requested" && (
                            <button className="button-secondary" onClick={() => act(withdrawal.id, "cancel")} disabled={busyId !== null}>
                              Cancel
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
