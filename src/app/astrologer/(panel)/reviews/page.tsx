"use client";
/**
 * Reviews (real). Every review comes from a paid consultation with this
 * astrologer. Rating summary, filters (all, waiting for a reply, 3★ or
 * less), one public reply per review (editable, removable), and "Ask support
 * to check" for a review that breaks the guidelines (support decides;
 * partners can never delete a review). Reviews waiting for the admin's check
 * are shown here first, not yet to customers.
 */
import { useCallback, useEffect, useState } from "react";
import { Flag, MessageSquareReply, Star } from "lucide-react";
import { AdminButton, AdminSelect, AdminTextarea, Badge, Card, Field, Modal, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type AstroReviewView } from "@/lib/astrologer-api";
import { CHANNEL_LABEL, Stars, timeAgo } from "../../_components/demo";

type Filter = "all" | "unanswered" | "low";
const REPORT_REASONS = ["Abusive or hateful language", "Contains personal information", "Not about my consultation", "Spam or fake", "Other"];

export default function ReviewsPage() {
  const { toast } = useAdminToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [rows, setRows] = useState<AstroReviewView[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [summary, setSummary] = useState({ avg: 0, count: 0, unanswered: 0 });
  const [busy, setBusy] = useState(false);
  const [replyFor, setReplyFor] = useState<AstroReviewView | null>(null);
  const [reply, setReply] = useState("");
  const [reportFor, setReportFor] = useState<AstroReviewView | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportNote, setReportNote] = useState("");

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await partnerApi.reviews.list(filter, before);
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setSummary(r.data.summary);
    setRows((cur) => (before && cur ? [...cur, ...r.data.reviews] : r.data.reviews));
    setNext(r.data.nextBefore);
  }, [filter, toast]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const replace = (v: AstroReviewView) => setRows((cur) => cur?.map((x) => (x.id === v.id ? v : x)) ?? null);
  async function saveReply(text: string) {
    if (!replyFor) return;
    const r = await partnerApi.reviews.reply(replyFor.id, text);
    if (!r.ok) return toast(r.message, "error");
    replace(r.data.review);
    setReplyFor(null);
    setReply("");
    toast(text.trim() ? "Reply posted. Customers see it under the review." : "Reply removed.", "success");
    if (filter === "unanswered" && text.trim()) setRows((cur) => cur?.filter((x) => x.id !== r.data.review.id) ?? null);
  }
  async function sendReport() {
    if (!reportFor) return;
    const reason = `${reportReason}${reportNote.trim() ? `: ${reportNote.trim()}` : ""}`;
    const r = await partnerApi.reviews.report(reportFor.id, reason);
    if (!r.ok) return toast(r.message, "error");
    replace(r.data.review);
    setReportFor(null);
    setReportNote("");
    toast("Sent to support. They check it within 48 hours.", "info");
  }

  if (!rows) return <StatsSkeleton count={3} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Reviews" subtitle="From customers who had a paid consultation with you. Reply kindly: other customers read your answers." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs" style={{ color: "var(--a-muted)" }}>Your rating</p>
          <div className="mt-1 flex items-center gap-2"><p className="text-3xl font-bold" style={{ color: "var(--a-fg)" }}>{summary.count ? summary.avg.toFixed(1) : "-"}</p><Stars value={summary.avg} size={16} /></div>
        </Card>
        <Card className="p-4"><p className="text-xs" style={{ color: "var(--a-muted)" }}>Ratings</p><p className="mt-1 text-3xl font-bold" style={{ color: "var(--a-fg)" }}>{summary.count}</p></Card>
        <Card className="p-4"><p className="text-xs" style={{ color: "var(--a-muted)" }}>Waiting for your reply</p><p className="mt-1 text-3xl font-bold" style={{ color: summary.unanswered ? "#c9942a" : "var(--a-fg)" }}>{summary.unanswered}</p></Card>
      </div>

      <Tabs<Filter> variant="pills" value={filter} onChange={setFilter} tabs={[{ value: "all", label: "All" }, { value: "unanswered", label: "Not replied", count: summary.unanswered || undefined }, { value: "low", label: "3★ or less" }]} />

      {rows.length === 0 ? (
        <Card className="py-12 text-center">
          <Star size={26} className="mx-auto" style={{ color: "var(--a-faint)" }} />
          <p className="mt-3 font-medium" style={{ color: "var(--a-fg)" }}>{filter === "unanswered" ? "You have replied to every review" : "No reviews yet"}</p>
          <p className="mt-1 text-sm" style={{ color: "var(--a-muted)" }}>Customers can rate you after a paid consultation.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Stars value={r.stars} />
                <span className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{r.author}</span>
                <Badge tone="muted">{CHANNEL_LABEL[r.channel]} · {r.minutes} min</Badge>
                {r.status === "pending" && <Badge tone="gold">Waiting for check, not public yet</Badge>}
                {r.reported && <Badge tone="rose">Sent to support</Badge>}
                <span className="ml-auto text-xs" style={{ color: "var(--a-faint)" }}>{timeAgo(r.at)}</span>
              </div>
              {r.text ? <p className="whitespace-pre-wrap text-sm" style={{ color: "var(--a-fg)" }}>{r.text}</p> : <p className="text-sm" style={{ color: "var(--a-faint)" }}>Rated without a comment.</p>}
              {r.reply && (
                <div className="rounded-lg border-l-4 px-3 py-2 text-sm" style={{ borderColor: "#c9942a", background: "var(--a-gold-soft)", color: "var(--a-fg)" }}>
                  <p className="text-xs font-semibold" style={{ color: "var(--a-muted)" }}>Your reply · {timeAgo(r.reply.at)}</p>
                  <p className="mt-0.5 whitespace-pre-wrap">{r.reply.text}</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {r.text && <AdminButton variant="outline" onClick={() => { setReplyFor(r); setReply(r.reply?.text ?? ""); }}><MessageSquareReply size={15} /> {r.reply ? "Edit reply" : "Reply"}</AdminButton>}
                {!r.reported && <AdminButton variant="ghost" onClick={() => { setReportFor(r); setReportReason(REPORT_REASONS[0]); }}><Flag size={15} /> Ask support to check</AdminButton>}
              </div>
            </Card>
          ))}
          {next && <div className="text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </div>
      )}

      <Modal open={!!replyFor} onClose={() => setReplyFor(null)} title="Reply to this review" subtitle="Shown publicly under the review. Keep it short and kind; phone numbers and links are hidden." size="sm">
        <AdminTextarea rows={4} maxLength={600} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Thank you for your kind words…" aria-label="Reply" />
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {replyFor?.reply && <AdminButton variant="ghost" onClick={() => void saveReply("")}>Remove reply</AdminButton>}
          <AdminButton variant="outline" onClick={() => setReplyFor(null)}>Cancel</AdminButton>
          <AdminButton onClick={() => void saveReply(reply)} disabled={reply.trim().length < 2}>Post reply</AdminButton>
        </div>
      </Modal>

      <Modal open={!!reportFor} onClose={() => setReportFor(null)} title="Ask support to check" subtitle="The review stays visible until support decides. You cannot delete reviews yourself." size="sm">
        <div className="space-y-3">
          <Field label="Reason"><AdminSelect value={reportReason} onChange={(e) => setReportReason(e.target.value)}>{REPORT_REASONS.map((x) => <option key={x}>{x}</option>)}</AdminSelect></Field>
          <Field label="Details (optional)"><AdminTextarea rows={3} maxLength={200} value={reportNote} onChange={(e) => setReportNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <AdminButton variant="outline" onClick={() => setReportFor(null)}>Cancel</AdminButton>
            <AdminButton onClick={() => void sendReport()}>Send</AdminButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
