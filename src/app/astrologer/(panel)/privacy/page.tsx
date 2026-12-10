"use client";

/**
 * Privacy & data (DPDP Act 2023). All on the server:
 *   • what we hold and why, with retention periods
 *   • download: quick JSON now, full archive (sessions, your messages, ledger,
 *     payouts, follow-ups, lives) once per N days; both real files
 *   • consents (optional only), each change logged with its time
 *   • delete account: password + DELETE; offline at once; admin completes it
 *     after the grace period and the final payout; cancel any time before
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Database, Download, FileArchive, Loader2, ShieldCheck, Trash2, UserCog } from "lucide-react";
import { AdminButton, AdminInput, AdminSelect, AdminTextarea, Badge, Card, Field, Modal, PageHeader, StatsSkeleton, Toggle, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type PrivacyState } from "@/lib/astrologer-api";
import { usePartner } from "../../_components/partner-context";
import { fmtDateTime, inr } from "../../_components/demo";

const REASONS = ["Not getting enough customers", "Fees are too high", "Taking a long break", "Joining another platform", "Privacy concerns", "Other"];
const HOLDINGS = [
  { what: "Profile (name, photo, bio, languages, rates)", why: "To show you to customers", keep: "Removed when the deletion is completed" },
  { what: "KYC documents (PAN, Aadhaar, bank proof)", why: "Legal verification and payouts", keep: "Kept as long as the law requires, then deleted" },
  { what: "Payout account", why: "To pay you", keep: "Kept with payout records for tax law" },
  { what: "Earnings, statements and TDS records", why: "Tax law", keep: "Up to 8 years" },
  { what: "Session records and chat transcripts", why: "Customer complaints, refunds and safety", keep: "As long as the customer's records are kept" },
  { what: "Reviews about you", why: "Customer trust", keep: "Kept on the session; your profile is no longer shown" },
  { what: "Private notes, follow-up settings, referral code, online time", why: "Panel features", keep: "Erased when the deletion is completed" },
];
const rs = (p: number) => inr(Math.round(p) / 100);
const kb = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function PrivacyPage() {
  const { me, loading } = usePartner();
  const { toast } = useAdminToast();
  const [s, setS] = useState<PrivacyState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "quick" | "full" | "del" | "cancel">("");
  const [now, setNow] = useState(0);
  const [del, setDel] = useState<null | { reason: string; note: string; confirm: string; password: string }>(null);

  const load = useCallback(async () => {
    const r = await partnerApi.privacy.state();
    if (r.ok) { setS(r.data); setNow(Date.now()); setErr(null); } else setErr(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  if (loading || !me) return <StatsSkeleton count={3} />;
  if (!s) return err ? <Card className="p-5 text-sm text-rose-700">{err}</Card> : <StatsSkeleton count={3} />;

  const download = async (kind: "quick" | "full") => {
    setBusy(kind);
    try {
      const res = await fetch(partnerApi.privacy.exportUrl(kind), { credentials: "same-origin" });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast(b?.error?.message ?? "Could not prepare the file. Please try again.", "error");
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `astrounkle-partner-data-${kind}.json`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      toast(kind === "full" ? "Your full archive was downloaded" : "Your data was downloaded", "success");
      void load();
    } finally { setBusy(""); }
  };
  const setConsent = async (patch: { marketing?: boolean; whatsapp?: boolean; research?: boolean }) => {
    const r = await partnerApi.privacy.setConsents(patch);
    if (!r.ok) return toast(r.message, "error");
    setS({ ...s, consents: r.data });
  };
  const confirmDelete = async () => {
    if (!del) return;
    setBusy("del");
    const r = await partnerApi.privacy.requestDeletion({ password: del.password, confirm: del.confirm, reason: del.reason, note: del.note.trim() || undefined });
    setBusy("");
    if (!r.ok) return toast(r.message, "error");
    setDel(null);
    toast(`Deletion scheduled. You are offline and hidden. You can cancel within ${s.rules.deletionGraceDays} days.`, "info");
    void load();
  };
  const cancel = async () => {
    setBusy("cancel");
    const r = await partnerApi.privacy.cancelDeletion();
    setBusy("");
    if (!r.ok) return toast(r.message, "error");
    toast(r.data.reviewNeeded ? "Deletion cancelled. Your profile is back with our team for a quick review." : "Deletion cancelled.", "success");
    void load();
  };

  const owed = s.balance.availablePaise + s.balance.onHoldPaise + s.balance.inPayoutPaise;
  const d = s.deletion;
  const grievance = s.rules.grievanceEmail;

  return (
    <div className="space-y-6">
      <PageHeader title="Privacy & data" subtitle="Your rights under the Digital Personal Data Protection Act, 2023" />

      <Card className="p-5">
        <p className="mb-3 flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><Database size={16} /> What we hold about you</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs" style={{ color: "var(--a-muted)" }}><th className="py-2 font-medium">Data</th><th className="font-medium">Why</th><th className="font-medium">How long</th></tr></thead>
            <tbody>{HOLDINGS.map((h) => <tr key={h.what} className="border-t" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}><td className="py-2.5 pr-3">{h.what}</td><td className="pr-3" style={{ color: "var(--a-muted)" }}>{h.why}</td><td style={{ color: "var(--a-muted)" }}>{h.keep}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs" style={{ color: "var(--a-muted)" }}><UserCog size={13} /> Something wrong? Correct it in <Link className="underline" href="/astrologer/profile">Profile & rates</Link> or <Link className="underline" href="/astrologer/kyc">KYC & payout</Link>.</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-3 p-5">
          <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><Download size={16} /> Download your data</p>
          <p className="text-sm" style={{ color: "var(--a-muted)" }}>Quick download: account, KYC status (no document files), payout account (masked), agreements, consents, settings, blocks, account health and referrals.</p>
          <AdminButton onClick={() => download("quick")} disabled={busy !== ""}>{busy === "quick" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Download now (JSON)</AdminButton>
          <div className="border-t pt-3" style={{ borderColor: "var(--a-border)" }}>
            <p className="text-sm" style={{ color: "var(--a-muted)" }}>Full archive adds your sessions, your chat messages, earnings ledger, payouts, follow-ups, lives, appointments and private notes. Customer messages are counted, not copied, because they belong to the customer.</p>
            <AdminButton className="mt-2" variant="outline" onClick={() => download("full")} disabled={busy !== "" || Boolean(s.nextFullAt)}>{busy === "full" ? <Loader2 size={15} className="animate-spin" /> : <FileArchive size={15} />} Download full archive</AdminButton>
            {s.nextFullAt && <p className="mt-1 text-xs" style={{ color: "var(--a-faint)" }}>One full archive every {s.rules.fullExportEveryDays} days. Next from {fmtDateTime(s.nextFullAt)}.</p>}
          </div>
          {s.exports.length > 0 && <ul className="space-y-1 text-xs" style={{ color: "var(--a-muted)" }}>{s.exports.slice(0, 5).map((e) => <li key={e.at} className="flex justify-between"><span>{e.kind === "full" ? "Full archive" : "Quick download"} · {fmtDateTime(e.at)}</span><Badge tone="green">{kb(e.bytes)}</Badge></li>)}</ul>}
        </Card>

        <Card className="space-y-3 p-5">
          <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><ShieldCheck size={16} /> Your consents</p>
          <p className="text-xs" style={{ color: "var(--a-muted)" }}>Service messages (requests, payouts, security) are needed to run your account and cannot be turned off here. Everything below is off until you turn it on.</p>
          <Toggle checked={s.consents.marketing} onChange={(v) => setConsent({ marketing: v })} label="Tips, campaigns and offers by email" />
          <Toggle checked={s.consents.whatsapp} onChange={(v) => setConsent({ whatsapp: v })} label="Updates on WhatsApp" />
          <Toggle checked={s.consents.research} onChange={(v) => setConsent({ research: v })} label="Invite me to product research" />
          <p className="text-[11px]" style={{ color: "var(--a-faint)" }}>{s.consents.updatedAt ? `Last changed ${fmtDateTime(s.consents.updatedAt)}` : "Not changed yet"}</p>
        </Card>
      </div>

      <Card className="space-y-3 p-5">
        <p className="flex items-center gap-2 font-semibold text-rose-700"><Trash2 size={16} /> Delete my partner account</p>
        {d ? (
          <div className="space-y-3">
            <p className="text-sm" style={{ color: "var(--a-fg)" }}>Deletion scheduled for <b>{new Date(d.scheduledFor).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</b> ({Math.max(0, Math.ceil((Date.parse(d.scheduledFor) - now) / 86_400_000))} days left). You are offline and hidden from customers until then.</p>
            <p className="text-xs" style={{ color: "var(--a-muted)" }}>Requested {fmtDateTime(d.requestedAt)} · {d.reason}{d.note ? `: ${d.note}` : ""}</p>
            {owed > 0 && <p className="text-xs" style={{ color: "var(--a-muted)" }}>Your balance of {rs(owed)} is paid to your bank before the account is closed.</p>}
            <AdminButton loading={busy === "cancel"} onClick={cancel}>Cancel deletion</AdminButton>
          </div>
        ) : (
          <>
            <ul className="list-disc space-y-1 pl-5 text-sm" style={{ color: "var(--a-muted)" }}>
              <li>You go offline and your profile is hidden at once. It is removed after {s.rules.deletionGraceDays} days. You can cancel any time before that.</li>
              <li>{owed > 0 ? <>Your balance of <b style={{ color: "var(--a-fg)" }}>{rs(owed)}</b> (withdrawable, on hold and in payout) is paid to your bank first.</> : "You have no balance to pay out."}</li>
              <li>Tax, payout and session records are kept only as long as the law requires.</li>
              <li>Want a pause instead? Go offline, or deactivate from the dashboard, and come back any time.</li>
            </ul>
            {s.blockers.map((b) => <p key={b} className="text-sm text-amber-700">{b}</p>)}
            <AdminButton variant="danger" disabled={s.blockers.length > 0} onClick={() => setDel({ reason: REASONS[0], note: "", confirm: "", password: "" })}>Delete my account</AdminButton>
          </>
        )}
        <p className="border-t pt-3 text-xs" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>{grievance ? `Grievance Officer: ${grievance}. ` : ""}If you are not satisfied, you can approach the Data Protection Board of India.</p>
      </Card>

      <Modal open={!!del} onClose={() => setDel(null)} title="Delete your partner account?" subtitle={`You have ${s.rules.deletionGraceDays} days to change your mind.`} size="sm">
        {del && (
          <div className="space-y-4">
            <Field label="Why are you leaving?"><AdminSelect value={del.reason} onChange={(e) => setDel({ ...del, reason: e.target.value })}>{REASONS.map((r) => <option key={r}>{r}</option>)}</AdminSelect></Field>
            <Field label="Anything we should know? (optional)"><AdminTextarea rows={2} value={del.note} onChange={(e) => setDel({ ...del, note: e.target.value.slice(0, 500) })} /></Field>
            <Field label="Your password"><AdminInput type="password" autoComplete="current-password" value={del.password} onChange={(e) => setDel({ ...del, password: e.target.value })} /></Field>
            <Field label="Type DELETE to confirm"><AdminInput value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value.slice(0, 10) })} /></Field>
            <AdminButton className="w-full" variant="danger" loading={busy === "del"} disabled={del.confirm !== "DELETE" || !del.password} onClick={confirmDelete}>Schedule deletion</AdminButton>
          </div>
        )}
      </Modal>
    </div>
  );
}
