"use client";

/**
 * Admin: partner account health. Give a warning, strike or penalty (with the
 * reason the partner sees), decide appeals, withdraw by mistake. A penalty
 * takes the amount back from the partner's earnings; withdrawing it or
 * accepting the appeal pays it back. Rules: Program settings → Account health.
 */
import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { AdminButton, AdminInput, AdminSelect, AdminTextarea, Badge, Card, Drawer, Field, Modal, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { astroAdminApi, partnerHealthAdminApi, type AdminHealthItemView } from "@/lib/admin-astro-api";

type View = "appeals" | "active" | "all";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const rs = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const KTONE = { warning: "gold", strike: "rose", penalty: "royal" } as const;

export default function PartnerHealthAdminPage() {
  const { toast } = useAdminToast();
  const [view, setView] = useState<View>("appeals");
  const [rows, setRows] = useState<AdminHealthItemView[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<AdminHealthItemView | null>(null);
  const [note, setNote] = useState("");
  const [issueOpen, setIssueOpen] = useState(false);
  const [astros, setAstros] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState({ astrologerId: "", kind: "warning" as "warning" | "strike" | "penalty", title: "", detail: "", sessionNumber: "", amount: "" });

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await partnerHealthAdminApi.list({ view, before });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setRows((cur) => (before && cur ? [...cur, ...r.data.items] : r.data.items));
    setNext(r.data.nextBefore); setPending(r.data.pendingAppeals);
  }, [view, toast]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const openIssue = async () => {
    setIssueOpen(true);
    if (astros.length) return;
    const r = await astroAdminApi.astrologers.list(["approved", "suspended"]);
    if (r.ok) setAstros(r.data.map((a) => ({ id: a.id, name: a.displayName })).sort((a, b) => a.name.localeCompare(b.name)));
  };
  const issue = async () => {
    const amountPaise = form.kind === "penalty" ? Math.round(Number(form.amount) * 100) : undefined;
    const r = await partnerHealthAdminApi.issue({ astrologerId: form.astrologerId, kind: form.kind, title: form.title, detail: form.detail, sessionNumber: form.sessionNumber || undefined, amountPaise });
    if (!r.ok) return toast(r.message, "error");
    toast(`${form.kind[0].toUpperCase()}${form.kind.slice(1)} given. The partner was notified.`, "success");
    setIssueOpen(false);
    setForm({ astrologerId: "", kind: "warning", title: "", detail: "", sessionNumber: "", amount: "" });
    setView("all");
    void load();
  };
  const decide = async (accept: boolean) => {
    if (!open) return;
    const r = await partnerHealthAdminApi.decide(open.id, accept, note);
    if (!r.ok) return toast(r.message, "error");
    toast(accept ? "Appeal accepted" : "Appeal rejected", "success");
    setOpen(r.data.item); void load();
  };
  const withdraw = async () => {
    if (!open) return;
    const r = await partnerHealthAdminApi.withdraw(open.id, note);
    if (!r.ok) return toast(r.message, "error");
    toast("Withdrawn", "success");
    setOpen(r.data.item); void load();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Partner health" subtitle="Warnings, strikes, penalties and appeals. Partners see each one with your reason." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<View> variant="pills" value={view} onChange={(v) => { setView(v); setRows(null); }} tabs={[{ value: "appeals", label: "Appeals to decide", count: pending || undefined }, { value: "active", label: "Active" }, { value: "all", label: "All" }]} />
        <div className="flex gap-2">
          <AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton>
          <AdminButton onClick={openIssue}><Plus size={15} /> Give a warning, strike or penalty</AdminButton>
        </div>
      </div>
      {!rows ? <StatsSkeleton count={3} /> : rows.length === 0 ? (
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>{view === "appeals" ? "No appeals waiting." : "Nothing here."}</p></Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                <th className="px-4 py-3">Astrologer</th><th className="px-4 py-3">What</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Given</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b align-top hover:bg-black/[0.02]" style={{ borderColor: "var(--a-border)" }} onClick={() => { setOpen(r); setNote(""); }}>
                  <td className="px-4 py-3 font-medium" style={{ color: "var(--a-fg)" }}>{r.astrologerName}</td>
                  <td className="max-w-[380px] px-4 py-3"><Badge tone={KTONE[r.kind]}>{r.kind}</Badge> <span style={{ color: "var(--a-fg)" }}>{r.title}</span>{r.kind === "penalty" && <span className="ml-1 text-rose-700">−{rs(r.amountPaise)}</span>}</td>
                  <td className="px-4 py-3">{r.appeal ? <Badge tone={r.appeal.status === "pending" ? "blue" : r.appeal.status === "accepted" ? "green" : "rose"}>appeal {r.appeal.status}</Badge> : r.withdrawn ? <Badge tone="green">withdrawn</Badge> : r.active ? <Badge tone="rose">active</Badge> : <Badge tone="muted">expired</Badge>}</td>
                  <td className="px-4 py-3 text-xs">{when(r.issuedAt)}<p style={{ color: "var(--a-faint)" }}>by {r.by}</p></td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="p-3 text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </Card>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ""} subtitle={open ? `${open.astrologerName} · ${open.kind}` : undefined}>
        {open && (
          <div className="space-y-4 text-sm">
            <p className="whitespace-pre-wrap">{open.detail}</p>
            {open.sessionNumber && <p><b>Session:</b> {open.sessionNumber}</p>}
            {open.kind === "penalty" && <p><b>Amount:</b> {rs(open.amountPaise)} {open.withdrawn ? "(paid back)" : ""}</p>}
            <p style={{ color: "var(--a-muted)" }}>Given {when(open.issuedAt)} by {open.by}{open.expiresAt ? ` · expires ${when(open.expiresAt)}` : ""}</p>
            {open.withdrawn && <p className="text-emerald-700">Withdrawn {when(open.withdrawn.at)}: {open.withdrawn.reason}</p>}
            {open.appeal && (
              <Card className="space-y-2 p-3">
                <p className="font-semibold">Appeal ({open.appeal.status}) · {when(open.appeal.at)}</p>
                <p className="whitespace-pre-wrap">{open.appeal.text}</p>
                {open.appeal.decision && <p style={{ color: "var(--a-muted)" }}>Decision by {open.appealDecidedBy}: {open.appeal.decision}</p>}
              </Card>
            )}
            {(open.appeal?.status === "pending" || !open.withdrawn) && (
              <Field label={open.appeal?.status === "pending" ? "Your decision (the partner sees it)" : "Reason to withdraw"}>
                <AdminTextarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              {open.appeal?.status === "pending" ? (
                <>
                  <AdminButton disabled={note.trim().length < 5} onClick={() => decide(true)}>Accept appeal{open.kind === "penalty" ? " and pay back" : ""}</AdminButton>
                  <AdminButton variant="outline" disabled={note.trim().length < 5} onClick={() => decide(false)}>Reject appeal</AdminButton>
                </>
              ) : !open.withdrawn ? <AdminButton variant="outline" disabled={note.trim().length < 5} onClick={withdraw}>Withdraw{open.kind === "penalty" ? " and pay back" : ""}</AdminButton> : null}
            </div>
          </div>
        )}
      </Drawer>

      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="Give a warning, strike or penalty" subtitle="The partner is notified and sees your reason on Account health." size="md">
        <div className="space-y-3">
          <Field label="Astrologer">
            <AdminSelect value={form.astrologerId} onChange={(e) => setForm({ ...form, astrologerId: e.target.value })}>
              <option value="">Pick an astrologer</option>
              {astros.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </AdminSelect>
          </Field>
          <Field label="Type">
            <AdminSelect value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })}>
              <option value="warning">Warning (reminder, no effect)</option>
              <option value="strike">Strike (counts until it expires)</option>
              <option value="penalty">Penalty (take money back from earnings)</option>
            </AdminSelect>
          </Field>
          <Field label="Title"><AdminInput value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Shared contact details in chat" /></Field>
          <Field label="What happened"><AdminTextarea rows={4} value={form.detail} maxLength={1000} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Session number (optional)"><AdminInput value={form.sessionNumber} onChange={(e) => setForm({ ...form, sessionNumber: e.target.value })} placeholder="CS-2026-000123" /></Field>
            {form.kind === "penalty" && <Field label="Amount (₹)"><AdminInput type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>}
          </div>
          <AdminButton className="w-full" disabled={!form.astrologerId || form.title.trim().length < 5 || form.detail.trim().length < 10 || (form.kind === "penalty" && !(Number(form.amount) >= 1))} onClick={issue}>Give {form.kind}</AdminButton>
        </div>
      </Modal>
    </div>
  );
}
