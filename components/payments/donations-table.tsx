import { formatDateTime, formatMoney } from "@/lib/payment-config";
import { DONATION_STATUS_LABEL, type DonationRecord } from "@/lib/payment-types";

export function DonationsTable({ donations }: { donations: DonationRecord[] }) {
  return (
    <section className="dashboard-section" aria-labelledby="donations-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">DONATIONS</p>
          <h2 id="donations-heading">Recent donations</h2>
        </div>
      </div>
      {donations.length === 0 ? (
        <p className="mut">No donations yet. Donations appear here once Stripe confirms the payment.</p>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Donated</th>
                <th scope="col">After fees</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {donations.map((donation) => (
                <tr key={donation.id}>
                  <td>{formatDateTime(donation.paidAt ?? donation.createdAt)}</td>
                  <td>{formatMoney(donation.amountCents)}</td>
                  <td>{donation.netCents === null ? "—" : formatMoney(donation.netCents)}</td>
                  <td>{DONATION_STATUS_LABEL[donation.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
