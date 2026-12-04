"use client";
/**
 * Admin: booked appointments. 30-day numbers (bookings by outcome, money
 * taken and refunded), every booking with its money trail (paid from cash /
 * promo, refunded, astrologer's earning, moves, sessions), and cancel with a
 * full refund (audited). The rules live in Program settings → Booked appointments.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { AdminButton, AdminTextarea, Badge, Card, Drawer, Field, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { appointmentAdminApi, type AdminAppointment, type AdminAppointmentStats } from "@/lib/admin-astro-api";

type Filter = "all" | "confirmed" | "live" | "completed" | "cancelled" | "no_show_customer" | "no_show_astrologer";
const STATUS: Record<string, { label: string; tone: "green" | "gold" | "muted" | "rose" | "blue" | "royal" }> = {
  confirmed: { label: "Booked", tone: "blue" }, live: { label: "On now", tone: "green" }, completed: { label: "Done", tone: "green" },
  cancelled: { label: "Cancelled", tone: "muted" }, no_show_customer: { label: "Customer no-show", tone: "gold" }, no_show_astrologer: { label: "Astrologer no-show", tone: "rose" },
};
const CH = { chat: "Chat", call: "Voice call", video: "Video call" } as const;
const rs = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default function AdminAppointmentsPage() {
  const { toast } = useAdminToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [rows, setRows] = useState<AdminAppointment[] | null>(null);
  const [stats, setStats] = useState<AdminAppointmentStats | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<AdminAppointment | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await appointmentAdminApi.list({ status: filter, before });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    if (r.data.stats) setStats(r.data.stats);
    setRows((cur) => (before && cur ? [...cur, ...r.data.items] : r.data.items));
    setNext(r.data.nextBefore);
  }, [filter, toast]);
  useEffect(() => { const x = setTimeout(() => { void load(); }, 0); return () => clearTimeout(x); }, [load]);

  const cancel = async () => {
    if (!open) return;
    const r = await appointmentAdminApi.cancel(open.id, reason.trim());
    if (!r.ok) return toast(r.message, "error");
    toast("Cancelled. The customer got a full refund.", "success");
    setOpen(null); setReason("");
    void load();
  };

  const s = stats;
  return (
    <div className="space-y-6">
      <PageHeader title="Appointments" subtitle="Booked consultations, paid in advance from the wallet." action={<div className="flex gap-2"><Link href="/admin/astrologers/settings"><AdminButton variant="outline">Rules</AdminButton></Link><AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton></div>} />
      {s && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Bookings (30 days)", String(s.total), `${s.byStatus.completed ?? 0} done, ${(s.byStatus.confirmed ?? 0) + (s.byStatus.live ?? 0)} upcoming`],
            ["Booked value", rs(s.grossPaise), `${rs(s.refundPaise)} refunded`],
            ["Cancelled", String(s.byStatus.cancelled ?? 0), "By customers, astrologers or support"],
            ["No-shows", `${s.byStatus.no_show_customer ?? 0} / ${s.byStatus.no_show_astrologer ?? 0}`, "Customer / astrologer"],
          ].map(([k, v, sub]) => <Card key={k} className="p-4"><p className="text-xs" style={{ color: "var(--a-muted)" }}>{k}</p><p className="mt-1 text-2xl font-semibold" style={{ color: "var(--a-fg)" }}>{v}</p><p className="mt-1 text-xs" style={{ color: "var(--a-faint)" }}>{sub}</p></Card>)}
        </div>
      )}
      <Tabs<Filter> variant="pills" value={filter} onChange={(v) => { setRows(null); setFilter(v); }} tabs={[
        { value: "all", label: "All" }, { value: "confirmed", label: "Booked" }, { value: "live", label: "On now" }, { value: "completed", label: "Done" },
        { value: "cancelled", label: "Cancelled" }, { value: "no_show_customer", label: "Customer no-show" }, { value: "no_show_astrologer", label: "Astrologer no-show" },
      ]} />
      {!rows ? <StatsSkeleton count={3} /> : rows.length === 0 ? (
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>No bookings here yet.</p></Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                <th className="px-4 py-3">When</th><th className="px-4 py-3">Astrologer → customer</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Paid / refunded</th><th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b hover:bg-black/[0.02]" style={{ borderColor: "var(--a-border)" }} onClick={() => setOpen(r)}>
                  <td className="px-4 py-3">{when(r.startAt)}<p className="text-xs" style={{ color: "var(--a-faint)" }}>{r.number}</p></td>
                  <td className="px-4 py-3">{r.astrologer.name}<p className="text-xs" style={{ color: "var(--a-muted)" }}>{r.customer.name}</p></td>
                  <td className="px-4 py-3">{CH[r.channel]} · {r.minutes} min</td>
                  <td className="px-4 py-3">{rs(r.pricePaise)}{r.refundPaise ? <p className="text-xs text-emerald-700">{rs(r.refundPaise)} back</p> : null}</td>
                  <td className="px-4 py-3"><Badge tone={STATUS[r.status]?.tone ?? "muted"}>{STATUS[r.status]?.label ?? r.status}</Badge>{r.cancel ? <p className="mt-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.cancel.by}: {r.cancel.reason}</p> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="p-3 text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </Card>
      )}

      <Drawer open={!!open} onClose={() => { setOpen(null); setReason(""); }} title={open ? `Booking ${open.number}` : ""} subtitle={open ? `${when(open.startAt)} · ${CH[open.channel]} · ${open.minutes} min` : ""}>
        {open && (
          <div className="space-y-4 text-sm" style={{ color: "var(--a-fg)" }}>
            <div className="flex flex-wrap gap-2"><Badge tone={STATUS[open.status]?.tone ?? "muted"}>{STATUS[open.status]?.label}</Badge>{open.settledAt ? <Badge tone="muted">Money settled</Badge> : null}</div>
            <p><b>Astrologer:</b> {open.astrologer.name} · <b>Customer:</b> {open.customer.name} ({open.customerId})</p>
            <p><b>Price:</b> {rs(open.pricePaise)} (₹{open.ratePaise / 100}/min) · paid {rs(open.paid.cashPaise)} cash + {rs(open.paid.promoPaise)} promo</p>
            <p><b>Refunded:</b> {rs(open.refundPaise)} · <b>Astrologer earns:</b> {rs(open.earningPaise ?? 0)} if the talk happens</p>
            {open.question && <p><b>Question:</b> {open.question}</p>}
            {open.cancel && <p><b>{open.cancel.by === "system" ? "System" : `Cancelled by ${open.cancel.by}`}:</b> {open.cancel.reason}{open.cancel.late ? " (late)" : ""}</p>}
            {open.reschedules.length > 0 && <p><b>Moved:</b> {open.reschedules.map((m) => `${when(m.from)} → ${when(m.to)}`).join("; ")}</p>}
            {open.sessionIds.length > 0 && <p><b>Sessions:</b> {open.sessionIds.map((sid) => <Link key={sid} href={`/admin/consultations?open=${sid}`} className="mr-2 underline">{sid.slice(-6)}</Link>)}</p>}
            {open.status === "confirmed" && (
              <Card className="space-y-3 p-3">
                <p className="font-semibold">Cancel with a full refund</p>
                <Field label="Reason (the customer and the astrologer see it)"><AdminTextarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <AdminButton variant="danger" disabled={reason.trim().length < 3} onClick={cancel}>Cancel booking</AdminButton>
              </Card>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
