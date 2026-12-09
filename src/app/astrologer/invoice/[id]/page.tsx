"use client";
/**
 * Monthly partner document (A4, print to PDF), from the earnings ledger.
 *   mode tax_invoice  (company GSTIN set + GST on fee turned on in Program
 *                     settings): page 1 tax invoice for the platform fee,
 *                     page 2 earnings statement
 *   mode statement    earnings statement only, marked "not a tax invoice"
 * `id` is the month, YYYY-MM (IST). The current month is marked as running.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Download, Loader2 } from "lucide-react";
import { partnerApi, type Statement } from "@/lib/astrologer-api";
import { GST_STATES } from "@/modules/partner-statements/gstin";
import { inWords } from "../../_components/legal";

const money = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const INK = "#16122b";
const GOLD = "#b8892a";

export default function StatementPage() {
  const params = useParams<{ id: string }>();
  const [st, setSt] = useState<Statement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void partnerApi.statements.get(params.id).then((r) => { if (!alive) return; if (r.ok) { setSt(r.data); document.title = `${r.data.number} · AstroUnkle`; } else setErr(r.message); });
    return () => { alive = false; };
  }, [params.id]);

  if (err) return <Centered>{err} <Link className="underline" href="/astrologer/tax">Back to Tax & invoices</Link></Centered>;
  if (!st) return <Centered><Loader2 className="animate-spin" /> Preparing…</Centered>;

  const c = st.company;
  const company = [c.legalName || "AstroUnkle", c.address, c.gstin ? `GSTIN ${c.gstin}` : "", [c.pan ? `PAN ${c.pan}` : "", c.cin ? `CIN ${c.cin}` : ""].filter(Boolean).join(" · ")].filter(Boolean);
  const pp = st.partner.profile;
  const partnerState = pp.stateCode ? `${GST_STATES[pp.stateCode] ?? ""} (${pp.stateCode})` : "Not given";
  const partner = [st.partner.legalName, `Partner ID ${st.partner.id.slice(-8).toUpperCase()} · ${st.partner.displayName}`, pp.address || st.partner.city, pp.gstRegistered && pp.gstin ? `GSTIN ${pp.gstin}` : "Unregistered (no GSTIN)", st.partner.panMasked ? `PAN ${st.partner.panMasked}` : ""].filter(Boolean);
  const paidOut = st.payouts.reduce((a, p) => a + p.netPaise, 0);
  const tds = st.payouts.reduce((a, p) => a + p.tdsPaise, 0);

  return (
    <div className="min-h-screen bg-[#e9ebf1] py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <Link href="/astrologer/tax" className="flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900"><ArrowLeft size={15} /> Tax & invoices</Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-zinc-500 md:inline">In the print window choose “Save as PDF” and keep “Background graphics” on.</span>
          <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-md" style={{ background: `linear-gradient(135deg, ${GOLD}, #e2b65a)` }}><Download size={16} /> Download PDF</button>
        </div>
      </div>

      {st.mode === "tax_invoice" && st.gst && (
        <Sheet>
          <Header title="Tax Invoice" subtitle="Original for recipient" number={`${st.number}-F`} running={st.running} />
          <MetaRow items={[["Invoice date", date(st.issuedAt)], ["Billing period", st.label], ["Place of supply", partnerState], ["SAC", c.sac]]} />
          <Parties company={company} partner={partner} />
          <div className="px-12">
            <table className="w-full border-collapse text-[12.5px]">
              <thead><tr style={{ background: INK, color: "#f5efe1" }}>{["Description", "Taxable value", st.gst.intra ? `CGST ${st.gst.ratePct / 2}%` : `IGST ${st.gst.ratePct}%`, st.gst.intra ? `SGST ${st.gst.ratePct / 2}%` : "", "Total"].map((h, i) => <th key={i} className={`px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
              <tbody>
                <tr className="border-b" style={{ borderColor: "#efeae0" }}>
                  <td className="px-3 py-4"><p className="font-semibold" style={{ color: INK }}>Platform service fee</p><p className="text-[11.5px] text-zinc-500">Marketplace, payments, support and technology for {st.label}</p></td>
                  <td className="px-3 py-4 text-right tabular-nums">{money(st.gst.taxablePaise)}</td>
                  <td className="px-3 py-4 text-right tabular-nums">{money(st.gst.intra ? st.gst.cgstPaise : st.gst.igstPaise)}</td>
                  <td className="px-3 py-4 text-right tabular-nums">{st.gst.intra ? money(st.gst.sgstPaise) : ""}</td>
                  <td className="px-3 py-4 text-right font-semibold tabular-nums" style={{ color: INK }}>{money(st.totals.feePaise)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-4 text-[12px] text-zinc-600">Amount in words: <span className="font-medium" style={{ color: INK }}>{inWords(st.totals.feePaise / 100)}</span></p>
            <p className="mt-2 text-[11px] text-zinc-500">The fee was already deducted from your earnings; nothing is payable. Tax is shown inside the fee.</p>
          </div>
          <Footer text={c.footer} />
        </Sheet>
      )}

      <Sheet>
        <Header title="Earnings Statement" subtitle={st.mode === "statement" ? "For your records. Not a tax invoice." : "Statement of account"} number={st.number} running={st.running} />
        <MetaRow items={[["Statement date", date(st.issuedAt)], ["Period", st.label], ["Partner", st.partner.displayName], ["Status", st.running ? "Month running" : "Final"]]} />
        <Parties company={company} partner={partner} />
        <div className="px-12">
          <table className="w-full border-collapse text-[12.5px]">
            <thead><tr style={{ background: INK, color: "#f5efe1" }}>{["What", "Entries", "Customers paid", "Platform fee", "You earned"].map((h, i) => <th key={i} className={`px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>
              {st.lines.map((l) => (
                <tr key={l.type} className="border-b" style={{ borderColor: "#efeae0" }}>
                  <td className="px-3 py-3" style={{ color: INK }}>{l.label}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{l.count}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{l.grossPaise ? money(l.grossPaise) : "–"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{l.feePaise ? money(l.feePaise) : "–"}</td>
                  <td className={`px-3 py-3 text-right font-semibold tabular-nums ${l.netPaise < 0 ? "text-rose-700" : ""}`}>{money(l.netPaise)}</td>
                </tr>
              ))}
              <tr><td className="px-3 py-3 font-semibold" style={{ color: INK }}>Total</td><td /><td className="px-3 py-3 text-right font-semibold tabular-nums">{money(st.totals.grossPaise)}</td><td className="px-3 py-3 text-right font-semibold tabular-nums">{money(st.totals.feePaise)}</td><td className="px-3 py-3 text-right text-[14px] font-bold tabular-nums" style={{ color: INK }}>{money(st.totals.netPaise)}</td></tr>
            </tbody>
          </table>

          <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Payouts this month</p>
          {st.payouts.length === 0 ? <p className="mt-2 text-[12px] text-zinc-500">No payouts were paid in this month.</p> : (
            <table className="mt-2 w-full border-collapse text-[12px]">
              <thead><tr className="border-b text-left text-[10px] uppercase tracking-wider text-zinc-500" style={{ borderColor: "#e5dfd2" }}><th className="py-2">Payout</th><th className="py-2">Paid on</th><th className="py-2 text-right">Amount</th><th className="py-2 text-right">TDS</th><th className="py-2 text-right">Sent to bank</th><th className="py-2 text-right">Reference</th></tr></thead>
              <tbody>
                {st.payouts.map((p) => (
                  <tr key={p.number} className="border-b" style={{ borderColor: "#f1ece2" }}>
                    <td className="py-2">{p.number}</td><td className="py-2">{date(p.paidAt)}</td><td className="py-2 text-right tabular-nums">{money(p.amountPaise)}</td>
                    <td className="py-2 text-right tabular-nums">{money(p.tdsPaise)}</td><td className="py-2 text-right font-semibold tabular-nums">{money(p.netPaise)}</td><td className="py-2 text-right font-mono text-[11px]">{p.utr ?? "–"}</td>
                  </tr>
                ))}
                <tr><td className="py-2 font-semibold" colSpan={3}>Total</td><td className="py-2 text-right font-semibold tabular-nums">{money(tds)}</td><td className="py-2 text-right font-semibold tabular-nums">{money(paidOut)}</td><td /></tr>
              </tbody>
            </table>
          )}
          <p className="mt-6 text-[11px] leading-relaxed text-zinc-500">Earnings are counted when the session or gift happened (IST). Money becomes withdrawable after the hold period. TDS, where deducted, is shown in Form 16A for the quarter.</p>
        </div>
        <Footer text={c.footer} />
      </Sheet>

      <style>{`@page { size: A4; margin: 0; } @media print { .inv-sheet { box-shadow: none !important; margin: 0 !important; break-after: page; } }`}</style>
    </div>
  );
}

function Sheet({ children }: { children: React.ReactNode }) {
  return <div className="inv-sheet mx-auto mb-8 min-h-[297mm] w-[210mm] max-w-full bg-white pb-10 shadow-xl print:mb-0" style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>{children}</div>;
}
function Header({ title, subtitle, number, running }: { title: string; subtitle: string; number: string; running: boolean }) {
  return (
    <div className="flex items-start justify-between px-12 pb-6 pt-10" style={{ background: INK, color: "#f5efe1" }}>
      <div><p className="text-[11px] font-semibold uppercase tracking-[0.3em]" style={{ color: "#e2b65a" }}>AstroUnkle</p><p className="mt-2 text-[26px] font-semibold">{title}</p><p className="text-[12px] opacity-70">{subtitle}</p></div>
      <div className="text-right"><p className="text-[10px] uppercase tracking-[0.2em] opacity-60">Number</p><p className="font-mono text-[13px]">{number}</p>{running && <p className="mt-2 rounded px-2 py-0.5 text-[10px] font-semibold uppercase" style={{ background: "#e2b65a", color: INK }}>Month running, not final</p>}</div>
    </div>
  );
}
function MetaRow({ items }: { items: [string, string][] }) {
  return (
    <div className="grid grid-cols-4 border-b" style={{ borderColor: "#ece7dc" }}>
      {items.map(([k, v], i) => <div key={k} className={`px-6 py-4 ${i < items.length - 1 ? "border-r" : ""}`} style={{ borderColor: "#ece7dc" }}><p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">{k}</p><p className="mt-1 text-[12.5px] font-medium" style={{ color: INK }}>{v}</p></div>)}
    </div>
  );
}
function Parties({ company, partner }: { company: string[]; partner: string[] }) {
  return (
    <div className="grid grid-cols-2 gap-6 px-12 py-8">
      {[["Issued by", company], ["Billed to", partner]].map(([t, lines]) => (
        <div key={t as string}><p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: GOLD }}>{t as string}</p>{(lines as string[]).map((l, i) => <p key={i} className={`text-[12.5px] ${i === 0 ? "mt-2 font-semibold" : "text-zinc-600"}`} style={i === 0 ? { color: INK } : undefined}>{l}</p>)}</div>
      ))}
    </div>
  );
}
function Footer({ text }: { text: string }) {
  return <p className="mt-10 px-12 text-[10.5px] leading-relaxed text-zinc-400">{text || "This is a computer generated document and does not need a signature."}</p>;
}
function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-zinc-600">{children}</div>;
}
