"use client";

/**
 * Admin: partner referrals. Who referred whom, progress to the bonus, paid
 * bonuses, and automatic rejections (same phone, email, PAN, bank or UPI).
 * Reject an open referral by hand if you find fraud. Rules: Program settings →
 * Partner referrals.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { AdminButton, AdminTextarea, Badge, Card, Field, Modal, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { partnerReferralAdminApi, type AdminReferralView } from "@/lib/admin-astro-api";

type F = "all" | "applied" | "approved" | "paid" | "expired" | "rejected";
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const rs = (p: number) => `₹${(p / 100).toLocaleString("en-IN")}`;
const TONE = { applied: "muted", approved: "gold", paid: "green", expired: "rose", rejected: "rose" } as const;

export default function PartnerReferralsAdminPage() {
  const { toast } = useAdminToast();
  const [f, setF] = useState<F>("all");
  const [rows, setRows] = useState<AdminReferralView[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rej, setRej] = useState<AdminReferralView | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await partnerReferralAdminApi.list({ status: f === "all" ? undefined : f, before });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setRows((cur) => (before && cur ? [...cur, ...r.data.items] : r.data.items));
    setNext(r.data.nextBefore);
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const reject = async () => {
    if (!rej) return;
    const r = await partnerReferralAdminApi.reject(rej.id, reason);
    if (!r.ok) return toast(r.message, "error");
    toast("Referral rejected", "success");
    setRej(null); setReason(""); void load();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Partner referrals" subtitle="Astrologers who brought new astrologers. Bonuses are paid into earnings automatically." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<F> variant="pills" value={f} onChange={(v) => { setF(v); setRows(null); }} tabs={[{ value: "all", label: "All" }, { value: "applied", label: "Applied" }, { value: "approved", label: "In progress" }, { value: "paid", label: "Paid" }, { value: "expired", label: "Expired" }, { value: "rejected", label: "Rejected" }]} />
        <AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton>
      </div>
      {!rows ? <StatsSkeleton count={3} /> : rows.length === 0 ? (
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>No referrals here.</p></Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                <th className="px-4 py-3">New partner</th><th className="px-4 py-3">Referred by</th><th className="px-4 py-3">Progress</th><th className="px-4 py-3">Status</th><th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b align-top" style={{ borderColor: "var(--a-border)" }}>
                  <td className="px-4 py-3"><Link href={`/admin/astrologers/${r.refereeId}`} className="font-medium underline-offset-2 hover:underline" style={{ color: "var(--a-fg)" }}>{r.name}</Link><p className="text-xs" style={{ color: "var(--a-faint)" }}>applied {when(r.appliedAt)}</p></td>
                  <td className="px-4 py-3"><Link href={`/admin/astrologers/${r.referrerId}`} className="underline-offset-2 hover:underline">{r.code}</Link></td>
                  <td className="px-4 py-3 text-xs">{r.approvedAt ? `${r.sessions}/${r.target} sessions${r.deadline ? ` by ${when(r.deadline)}` : ""}` : "Not approved yet"}{r.paidAt ? <p className="text-emerald-700">{rs(r.bonusPaise)} paid {when(r.paidAt)}</p> : null}</td>
                  <td className="px-4 py-3"><Badge tone={TONE[r.status]}>{r.status}</Badge>{r.reason && <p className="mt-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.reason}</p>}</td>
                  <td className="px-4 py-3 text-right">{(r.status === "applied" || r.status === "approved") && <AdminButton variant="ghost" onClick={() => { setRej(r); setReason(""); }}>Reject</AdminButton>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="p-3 text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </Card>
      )}
      <Modal open={!!rej} onClose={() => setRej(null)} title="Reject this referral" subtitle={rej?.name} size="md">
        <div className="space-y-3">
          <Field label="Reason (the referrer sees it)"><AdminTextarea rows={3} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
          <AdminButton className="w-full" disabled={reason.trim().length < 5} onClick={reject}>Reject, no bonus</AdminButton>
        </div>
      </Modal>
    </div>
  );
}
