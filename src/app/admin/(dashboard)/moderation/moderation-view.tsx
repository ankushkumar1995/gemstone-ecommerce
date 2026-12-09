"use client";

/**
 * Admin: reports from customers on lives, live comments and AI answers
 * (palm, face, rashifal). Open reports first. Actions: hide a comment, open
 * the live, mark actioned or dismissed (all open reports on the same item).
 * Dream and Ask reports stay on their own pages.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { EyeOff, RefreshCw } from "lucide-react";
import { AdminButton, AdminTextarea, Badge, Card, Drawer, Field, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { reportAdminApi, type ReportRow, type ReportStats } from "@/lib/admin-astro-api";

type Status = "open" | "actioned" | "dismissed";
type Kind = "all" | "live" | "live_comment" | "ai_palm" | "ai_face" | "ai_rashifal";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const KIND: Record<string, string> = { live: "Live", live_comment: "Live comment", ai_palm: "Palm reading (AI)", ai_face: "Face reading (AI)", ai_rashifal: "Rashifal (AI)" };
const REASON: Record<string, string> = {
  abuse: "Abuse or harassment", sexual: "Sexual content", hate: "Hate speech", spam: "Spam", scam: "Scam or contact sharing",
  self_harm: "Self-harm", wrong: "Wrong or misleading", harmful: "Harmful or scary", other: "Other",
};
const STATUS_TONE: Record<Status, "rose" | "green" | "muted"> = { open: "rose", actioned: "green", dismissed: "muted" };

export function ModerationAdminView() {
  const { toast } = useAdminToast();
  const [status, setStatus] = useState<Status>("open");
  const [kind, setKind] = useState<Kind>("all");
  const [stats, setStats] = useState<ReportStats | null>(null);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<ReportRow | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await reportAdminApi.list({ status, kind: kind === "all" ? undefined : kind, before });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    if (r.data.stats) setStats(r.data.stats);
    setRows((cur) => (before && cur ? [...cur, ...r.data.rows] : r.data.rows));
    setNext(r.data.nextBefore);
  }, [status, kind, toast]);
  useEffect(() => { const x = setTimeout(() => { void load(); }, 0); return () => clearTimeout(x); }, [load]);

  const resolve = async (s: "actioned" | "dismissed") => {
    if (!open) return;
    const r = await reportAdminApi.resolve(open.id, s, note.trim());
    if (!r.ok) return toast(r.message, "error");
    toast(s === "actioned" ? `Marked actioned (${r.data.updated})` : `Dismissed (${r.data.updated})`, "success");
    setOpen(null);
    void load();
  };
  const hide = async () => {
    if (!open) return;
    const r = await reportAdminApi.hideComment(open.id);
    if (!r.ok) return toast(r.message, "error");
    toast("Comment hidden for everyone", "success");
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Moderation" subtitle="What customers reported in lives and on AI answers. Check each one within 24 hours (Play Store rule for user content)." />
      {!stats || !rows ? <StatsSkeleton count={3} /> : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="rose">Open: {stats.open}</Badge>
              <Badge tone="muted">Last 7 days: {stats.last7}</Badge>
              {Object.entries(stats.byKind).map(([k, n]) => <Badge key={k} tone="gold">{KIND[k] ?? k}: {n}</Badge>)}
            </div>
            <AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton>
          </div>
          <Tabs<Status> variant="pills" value={status} onChange={setStatus} tabs={[{ value: "open", label: "Open", count: stats.open || undefined }, { value: "actioned", label: "Actioned" }, { value: "dismissed", label: "Dismissed" }]} />
          <Tabs<Kind> variant="pills" value={kind} onChange={setKind} tabs={[{ value: "all", label: "All" }, ...Object.entries(KIND).map(([value, label]) => ({ value: value as Kind, label }))]} />
          {rows.length === 0 ? (
            <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>Nothing here.</p></Card>
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                    <th className="px-4 py-3">What</th><th className="px-4 py-3">Reason</th><th className="px-4 py-3">Reports</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">When</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="cursor-pointer border-b align-top hover:bg-black/[0.02]" style={{ borderColor: "var(--a-border)" }} onClick={() => { setOpen(r); setNote(r.resolution?.note ?? ""); }}>
                      <td className="max-w-[420px] px-4 py-3">
                        <p className="text-xs font-semibold" style={{ color: "var(--a-muted)" }}>{KIND[r.kind] ?? r.kind}{r.snapshot.author ? ` · ${r.snapshot.author}` : ""}</p>
                        <p className="line-clamp-2" style={{ color: "var(--a-fg)" }}>{r.snapshot.text || "(no text)"}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">{REASON[r.reason] ?? r.reason}{r.note ? <p className="line-clamp-1" style={{ color: "var(--a-muted)" }}>{r.note}</p> : null}</td>
                      <td className="px-4 py-3">{r.count > 1 ? <Badge tone="rose">{r.count}</Badge> : "1"}</td>
                      <td className="px-4 py-3"><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></td>
                      <td className="px-4 py-3 text-xs">{when(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {next && <div className="p-3 text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
            </Card>
          )}
        </>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title="Report">
        {open && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone="gold">{KIND[open.kind] ?? open.kind}</Badge>
              <Badge tone="rose">{REASON[open.reason] ?? open.reason}</Badge>
              <Badge tone={STATUS_TONE[open.status]}>{open.status}</Badge>
              {open.count > 1 && <Badge tone="rose">{open.count} customers reported this</Badge>}
            </div>
            {open.snapshot.author && <p><b>By:</b> {open.snapshot.author}{open.snapshot.authorId ? ` (customer ${open.snapshot.authorId})` : ""}</p>}
            <p className="whitespace-pre-wrap rounded-lg border p-3" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}>{open.snapshot.text || "(no text)"}</p>
            {open.note && <p><b>Customer note:</b> {open.note}</p>}
            <p style={{ color: "var(--a-muted)" }}>Reported by {open.reporterName || "a customer"} ({open.reporterId}) on {when(open.createdAt)}</p>
            <div className="flex flex-wrap gap-2">
              {open.kind === "live_comment" && <AdminButton variant="outline" onClick={hide}><EyeOff size={15} /> Hide comment</AdminButton>}
              {open.liveId && <Link href="/admin/live" className="inline-flex items-center rounded-lg border px-3 py-2 text-sm" style={{ borderColor: "var(--a-border)" }}>Open the live</Link>}
              {open.snapshot.authorId && <Link href={`/admin/customers/${open.snapshot.authorId}`} className="inline-flex items-center rounded-lg border px-3 py-2 text-sm" style={{ borderColor: "var(--a-border)" }}>Open the customer</Link>}
            </div>
            {open.resolution && <p style={{ color: "var(--a-muted)" }}>Closed by {open.resolution.by} on {when(open.resolution.at)}{open.resolution.note ? `: ${open.resolution.note}` : ""}</p>}
            <Field label="Your note (what you did)"><AdminTextarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex gap-2">
              <AdminButton onClick={() => resolve("actioned")}>Actioned</AdminButton>
              <AdminButton variant="outline" onClick={() => resolve("dismissed")}>Dismiss</AdminButton>
            </div>
            <p className="text-xs" style={{ color: "var(--a-faint)" }}>Both close every open report on this item.</p>
          </div>
        )}
      </Drawer>
    </div>
  );
}
