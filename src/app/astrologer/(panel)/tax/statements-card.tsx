"use client";

/** Tax page: your GST details (for the invoice) and monthly statements. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { FileText, Receipt } from "lucide-react";
import { AdminButton, AdminInput, AdminSelect, Badge, Card, Field, Toggle, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type MonthSummary, type TaxProfile } from "@/lib/astrologer-api";
import { GST_STATES, validateGstin } from "@/modules/partner-statements/gstin";

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function StatementsCard() {
  const { toast } = useAdminToast();
  const [months, setMonths] = useState<MonthSummary[] | null>(null);
  const [mode, setMode] = useState<"tax_invoice" | "statement">("statement");
  const [p, setP] = useState<TaxProfile | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void partnerApi.statements.list().then((r) => { if (!alive) return; if (r.ok) { setMonths(r.data.months); setMode(r.data.mode); setP(r.data.profile); } else toast(r.message, "error"); });
    return () => { alive = false; };
  }, [toast]);

  const gstErr = p?.gstRegistered && p.gstin ? (() => { const v = validateGstin(p.gstin); return v.ok ? null : v.error; })() : null;
  const save = async () => {
    if (!p) return;
    setBusy(true);
    const r = await partnerApi.statements.saveProfile({ gstRegistered: p.gstRegistered, gstin: p.gstin, legalName: p.legalName, stateCode: p.stateCode, address: p.address });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setP(r.data);
    toast("Tax details saved", "success");
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-3 p-5">
        <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--a-fg)" }}><Receipt size={15} /> Your GST details</p>
        {!p ? <p className="text-sm" style={{ color: "var(--a-muted)" }}>Loading…</p> : (
          <>
            <Toggle checked={p.gstRegistered} onChange={(v) => setP({ ...p, gstRegistered: v })} label="I am registered for GST" />
            {p.gstRegistered && <Field label="GSTIN"><AdminInput value={p.gstin} maxLength={15} onChange={(e) => setP({ ...p, gstin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "") })} placeholder="08ABCDE1234F1Z5" />{gstErr && <p className="mt-1 text-xs text-rose-600">{gstErr}</p>}</Field>}
            <Field label="Legal name on the invoice"><AdminInput value={p.legalName} maxLength={160} onChange={(e) => setP({ ...p, legalName: e.target.value })} /></Field>
            {!p.gstRegistered && (
              <Field label="State">
                <AdminSelect value={p.stateCode} onChange={(e) => setP({ ...p, stateCode: e.target.value })}>
                  <option value="">Pick your state</option>
                  {Object.entries(GST_STATES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                </AdminSelect>
              </Field>
            )}
            <Field label="Billing address"><AdminInput value={p.address} maxLength={400} onChange={(e) => setP({ ...p, address: e.target.value })} /></Field>
            <AdminButton loading={busy} disabled={Boolean(gstErr) || (p.gstRegistered && !p.gstin)} onClick={save}>Save</AdminButton>
          </>
        )}
      </Card>
      <Card className="p-0">
        <p className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}><FileText size={15} /> Monthly {mode === "tax_invoice" ? "invoices and statements" : "statements"}</p>
        {!months ? <p className="p-4 text-sm" style={{ color: "var(--a-muted)" }}>Loading…</p> : months.length === 0 ? <p className="py-10 text-center text-sm" style={{ color: "var(--a-muted)" }}>No earnings yet.</p> : (
          <ul className="divide-y" style={{ borderColor: "var(--a-border)" }}>
            {months.map((m) => (
              <li key={m.month} className="flex items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium" style={{ color: "var(--a-fg)" }}>{m.label} {m.running && <Badge tone="gold">this month</Badge>}</p>
                  <p className="text-xs" style={{ color: "var(--a-muted)" }}>Earned {inr(m.netPaise)} · fee {inr(m.feePaise)}{m.paidOutPaise ? ` · paid out ${inr(m.paidOutPaise)}` : ""}</p>
                </div>
                <Link href={`/astrologer/invoice/${m.month}`}><AdminButton variant="outline">Open</AdminButton></Link>
              </li>
            ))}
          </ul>
        )}
        <p className="px-4 pb-3 pt-1 text-xs" style={{ color: "var(--a-faint)" }}>{mode === "tax_invoice" ? "Each month has a tax invoice for the platform fee and your earnings statement." : "Earnings statements for your records. They are not tax invoices."}</p>
      </Card>
    </div>
  );
}
