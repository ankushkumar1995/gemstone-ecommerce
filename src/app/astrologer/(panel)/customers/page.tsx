"use client";

/**
 * My customers: everyone who had a paid session with this partner, from real
 * sessions (count, minutes, what they spent, what you earned, last visit,
 * their last rating). Private note and tags are saved on the server and show
 * in the side panel of the next session. Contact details are never shown and
 * customers are addressed by an opaque key, not their account id.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Ban, Crown, IndianRupee, Lock, Repeat2, Users } from "lucide-react";
import { AdminButton, AdminSelect, AdminTextarea, Avatar, Badge, Card, Drawer, Field, PageHeader, SearchInput, StatCard, StatsSkeleton, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type PartnerCustomerDetail, type PartnerCustomerRow } from "@/lib/astrologer-api";
import { usePartner } from "../../_components/partner-context";
import { CHANNEL_LABEL, Stars, fmtDateTime, inr, timeAgo } from "../../_components/demo";

type Sort = "recent" | "spent" | "sessions" | "first";
const rs = (paise: number) => inr(Math.round(paise) / 100);
const PAGE = 50;

export default function MyCustomersPage() {
  const { me, loading } = usePartner();
  const { toast } = useAdminToast();
  const [rows, setRows] = useState<PartnerCustomerRow[] | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [stats, setStats] = useState<{ customers: number; repeatPct: number; avgSpendPaise: number; earnedPaise: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [tag, setTag] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<PartnerCustomerDetail | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const r = await partnerApi.customers.list();
    if (!r.ok) { setErr(r.message); return; }
    setRows(r.data.rows); setTags(r.data.tags); setStats(r.data.stats); setErr(null);
  }, []);
  useEffect(() => {
    if (!me || me.status !== "approved") return;
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [me, load]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = (rows ?? []).filter((c) => (!s || c.name.toLowerCase().includes(s) || c.city.toLowerCase().includes(s)) && (tag === "all" || (tag === "_note" ? c.hasNote : tag === "_blocked" ? c.blocked : c.tags.includes(tag))));
    const by: Record<Sort, (a: PartnerCustomerRow, b: PartnerCustomerRow) => number> = {
      recent: (a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt),
      spent: (a, b) => b.spentPaise - a.spentPaise,
      sessions: (a, b) => b.sessions - a.sessions,
      first: (a, b) => Date.parse(b.firstAt) - Date.parse(a.firstAt),
    };
    return [...list].sort(by[sort]);
  }, [rows, q, sort, tag]);

  if (loading || !me) return <StatsSkeleton count={4} />;
  if (me.status !== "approved") return (<div className="space-y-6"><PageHeader title="My customers" subtitle="Know your regulars. Notes are private to you." /><Card className="p-5 text-sm" style={{ color: "var(--a-muted)" }}>Your customers show here once your profile is approved and you finish sessions.</Card></div>);
  if (!rows || !stats) return err ? <Card className="p-5 text-sm text-rose-700">{err}</Card> : <StatsSkeleton count={4} />;

  const openRow = async (key: string) => {
    setOpening(key);
    const r = await partnerApi.customers.get(key);
    setOpening(null);
    if (!r.ok) return toast(r.message, "error");
    setOpen(r.data); setNote(r.data.note);
  };
  const patchRow = (key: string, patch: Partial<PartnerCustomerRow>) => setRows((l) => l?.map((c) => (c.key === key ? { ...c, ...patch } : c)) ?? null);
  const save = async (data: { note?: string; tags?: string[] }) => {
    if (!open) return;
    setSaving(true);
    const r = await partnerApi.customers.save(open.key, data);
    setSaving(false);
    if (!r.ok) return toast(r.message, "error");
    setOpen({ ...open, note: r.data.note, tags: r.data.tags, hasNote: Boolean(r.data.note) });
    patchRow(open.key, { tags: r.data.tags, hasNote: Boolean(r.data.note) });
    if (data.note !== undefined) toast("Note saved", "success");
  };
  const block = async () => {
    if (!open) return;
    if (!window.confirm(`Block ${open.name}? They will not be able to request you, join your waitlist or take part in your lives.`)) return;
    const r = await partnerApi.customers.block(open.key);
    if (!r.ok) return toast(r.message, "error");
    toast(`${open.name} is blocked.`, "info");
    const d = await partnerApi.customers.get(open.key);
    if (d.ok) setOpen(d.data);
    patchRow(open.key, { blocked: true });
  };
  const unblock = async () => {
    if (!open?.blockId) return;
    const r = await partnerApi.blocks.unblock(open.blockId);
    if (!r.ok) return toast(r.message, "error");
    toast("Unblocked. They can reach you again.", "success");
    setOpen({ ...open, blocked: false, blockId: null });
    patchRow(open.key, { blocked: false });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="My customers" subtitle="Know your regulars. Notes are private to you." />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={Users} value={stats.customers} label="Customers" tone="royal" />
        <StatCard icon={Repeat2} value={`${stats.repeatPct}%`} label="Came back" tone="green" />
        <StatCard icon={IndianRupee} value={rs(stats.avgSpendPaise)} label="Avg spend per customer" tone="blue" />
        <StatCard icon={Crown} value={rs(stats.earnedPaise)} label="You earned from them" tone="gold" />
      </div>

      <Card className="p-4">
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_11rem_11rem]">
          <SearchInput value={q} onChange={(v) => { setQ(v); setLimit(PAGE); }} placeholder="Search name or birth city" />
          <AdminSelect value={tag} onChange={(e) => { setTag(e.target.value); setLimit(PAGE); }} aria-label="Filter">
            <option value="all">Everyone</option>
            {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            <option value="_note">With a note</option>
            <option value="_blocked">Blocked</option>
          </AdminSelect>
          <AdminSelect value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="recent">Most recent</option><option value="spent">Top spend</option><option value="sessions">Most sessions</option><option value="first">Newest customers</option>
          </AdminSelect>
        </div>
        {rows.length === 0 ? (
          <p className="py-10 text-center text-sm" style={{ color: "var(--a-faint)" }}>No customers yet. Everyone you finish a session with shows here.</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: "var(--a-border)" }}>
            {shown.slice(0, limit).map((c) => (
              <li key={c.key}>
                <button type="button" disabled={opening === c.key} onClick={() => openRow(c.key)} className="flex w-full items-center gap-3 py-3 text-left hover:bg-black/[0.02] disabled:opacity-60">
                  <Avatar name={c.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium" style={{ color: "var(--a-fg)" }}>
                      {c.name}
                      {c.tags.map((t) => <Badge key={t} tone={t === "VIP" ? "gold" : "muted"}>{t}</Badge>)}
                      {c.blocked && <Badge tone="rose">Blocked</Badge>}
                    </p>
                    <p className="text-xs" style={{ color: "var(--a-muted)" }}>{[c.city, `last ${timeAgo(c.lastAt)}`, c.lastRating ? `rated ${c.lastRating}★` : ""].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="text-right text-xs" style={{ color: "var(--a-muted)" }}>
                    <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{rs(c.spentPaise)}</p>
                    <p>{c.sessions} {c.sessions === 1 ? "session" : "sessions"} · {c.minutes} min</p>
                  </div>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="py-10 text-center text-sm" style={{ color: "var(--a-faint)" }}>No customers match.</li>}
          </ul>
        )}
        {shown.length > limit && <div className="pt-3 text-center"><AdminButton variant="outline" onClick={() => setLimit((l) => l + PAGE)}>Show more ({shown.length - limit})</AdminButton></div>}
        <p className="mt-3 text-xs" style={{ color: "var(--a-muted)" }}>Blocked people are also on the <Link href="/astrologer/blocked" className="underline">Blocked people</Link> page.</p>
      </Card>

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ""} subtitle={open ? [open.city ? `Born in ${open.city}` : "", `customer since ${new Date(open.firstAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`].filter(Boolean).join(" · ") : undefined}>
        {open && (
          <div className="space-y-5 text-sm">
            <p className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: "var(--a-surface-2)", color: "var(--a-muted)" }}><Lock size={13} /> Phone and email stay hidden. Customers reach you only through AstroUnkle.</p>
            <dl className="grid grid-cols-2 gap-y-2">
              <dt style={{ color: "var(--a-muted)" }}>Sessions</dt><dd className="text-right">{open.sessions}</dd>
              <dt style={{ color: "var(--a-muted)" }}>Minutes</dt><dd className="text-right">{open.minutes}</dd>
              <dt style={{ color: "var(--a-muted)" }}>They spent</dt><dd className="text-right">{rs(open.spentPaise)}</dd>
              <dt style={{ color: "var(--a-muted)" }}>You earned</dt><dd className="text-right">{rs(open.earnedPaise)}</dd>
              <dt style={{ color: "var(--a-muted)" }}>Their last rating</dt><dd className="text-right">{open.lastRating ? <Stars value={open.lastRating} size={12} /> : "Not rated"}</dd>
            </dl>
            {tags.length > 0 && (
              <Field label="Tags">
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((t) => {
                    const on = open.tags.includes(t);
                    return <button key={t} type="button" disabled={saving} aria-pressed={on} onClick={() => save({ tags: on ? open.tags.filter((x) => x !== t) : [...open.tags, t] })} className="rounded-full border px-2.5 py-1 text-xs" style={{ borderColor: on ? "var(--a-gold)" : "var(--a-border)", color: on ? "var(--a-gold)" : "var(--a-muted)" }}>{t}</button>;
                  })}
                </div>
              </Field>
            )}
            <Field label="Private note">
              <AdminTextarea rows={3} value={note} onChange={(e) => setNote(e.target.value.slice(0, 1000))} placeholder="Shows in the side panel during your next session with them" />
              <AdminButton className="mt-2" variant="outline" loading={saving} disabled={note.trim() === open.note.trim()} onClick={() => save({ note })}>Save note</AdminButton>
            </Field>
            <div>
              <p className="mb-2 font-semibold">Past sessions</p>
              <ul className="space-y-2">
                {open.history.map((s) => (
                  <li key={s.id} className="text-xs" style={{ color: "var(--a-muted)" }}>
                    <p className="flex justify-between gap-2"><span>{fmtDateTime(s.at)} · {CHANNEL_LABEL[s.channel as keyof typeof CHANNEL_LABEL] ?? s.channel} · {s.number}</span><span>{s.minutes} min · {rs(s.earnedPaise)}</span></p>
                    {s.question ? <p className="line-clamp-1" style={{ color: "var(--a-faint)" }}>{s.question}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
            {open.blocked ? (
              <AdminButton className="w-full" variant="outline" onClick={unblock}>Unblock</AdminButton>
            ) : (
              <AdminButton className="w-full" variant="ghost" onClick={block}><Ban size={15} /> Block this customer</AdminButton>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
