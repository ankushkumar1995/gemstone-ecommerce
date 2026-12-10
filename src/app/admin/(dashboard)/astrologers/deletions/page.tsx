"use client";

/**
 * Admin: partner account deletion requests (DPDP). A request hides the
 * partner at once; after the grace period you complete it here once their
 * balance is paid out (or tick "settled outside"). Completing removes the
 * account and erases notes, codes, prefs and consents; tax, payout and session
 * records stay. The partner can cancel any time before you complete it.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { AdminButton, AdminTextarea, Badge, Card, Field, Modal, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { partnerDeletionAdminApi, type AdminDeletionView } from "@/lib/admin-astro-api";

type F = "scheduled" | "completed" | "cancelled";
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const rs = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function PartnerDeletionsPage() {
  const { toast } = useAdminToast();
  const [f, setF] = useState<F>("scheduled");
  const [rows, setRows] = useState<AdminDeletionView[] | null>(null);
  const [due, setDue] = useState(0);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<AdminDeletionView | null>(null);
  const [note, setNote] = useState("");
  const [force, setForce] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const r = await partnerDeletionAdminApi.list(f);
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setRows(r.data.items); setDue(r.data.due);
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const complete = async () => {
    if (!open) return;
    const r = await partnerDeletionAdminApi.complete(open.id, note, force);
    if (!r.ok) return toast(r.message, "error");
    toast("Account deleted", "success");
    setOpen(null); void load();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Partner deletions" subtitle="Astrologers who asked to delete their account. Complete each one after the grace period and the final payout." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<F> variant="pills" value={f} onChange={(v) => { setF(v); setRows(null); }} tabs={[{ value: "scheduled", label: "Open", count: due || undefined }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }]} />
        <AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton>
      </div>
      {!rows ? <StatsSkeleton count={3} /> : rows.length === 0 ? (
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>Nothing here.</p></Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                <th className="px-4 py-3">Astrologer</th><th className="px-4 py-3">Reason</th><th className="px-4 py-3">Requested</th><th className="px-4 py-3">{f === "scheduled" ? "Can complete from" : "Closed"}</th><th className="px-4 py-3">Balance</th><th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const owed = r.balance ? r.balance.availablePaise + r.balance.onHoldPaise + r.balance.inPayoutPaise : 0;
                return (
                  <tr key={r.id} className="border-b align-top" style={{ borderColor: "var(--a-border)" }}>
                    <td className="px-4 py-3"><Link href={`/admin/astrologers/${r.astrologerId}`} className="font-medium hover:underline" style={{ color: "var(--a-fg)" }}>{r.name}</Link><p className="text-xs" style={{ color: "var(--a-faint)" }}>{r.email}</p></td>
                    <td className="max-w-[260px] px-4 py-3 text-xs">{r.reason}{r.note ? <p style={{ color: "var(--a-muted)" }}>{r.note}</p> : null}</td>
                    <td className="px-4 py-3 text-xs">{when(r.requestedAt)}</td>
                    <td className="px-4 py-3 text-xs">{f === "scheduled" ? <>{when(r.scheduledFor)} {r.due && <Badge tone="rose">due</Badge>}</> : r.closedAt ? when(r.closedAt) : "–"}</td>
                    <td className="px-4 py-3 text-xs">{r.balance ? (owed > 0 ? <span className="text-rose-700">{rs(owed)} to pay</span> : "Settled") : "–"}</td>
                    <td className="px-4 py-3 text-right">{r.status === "scheduled" && <AdminButton variant="outline" disabled={!r.due} onClick={() => { setOpen(r); setNote(""); setForce(false); }}>Complete</AdminButton>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title="Complete this deletion?" subtitle={open?.name} size="md">
        {open && (
          <div className="space-y-3 text-sm">
            <p style={{ color: "var(--a-muted)" }}>The account is removed and sign-in stops. Private notes, follow-up settings, referral code, online time and consents are erased. KYC, tax, payout and session records stay as the law requires.</p>
            {open.balance && open.balance.availablePaise + open.balance.onHoldPaise + open.balance.inPayoutPaise > 0 && (
              <label className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-rose-900">
                <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5" />
                <span>The balance is not zero. Tick only if it was settled outside the panel.</span>
              </label>
            )}
            <Field label="Note (optional)"><AdminTextarea rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
            <AdminButton className="w-full" variant="danger" onClick={complete}>Delete the account</AdminButton>
          </div>
        )}
      </Modal>
    </div>
  );
}
