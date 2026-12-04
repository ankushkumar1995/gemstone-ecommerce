"use client";
/**
 * Product reviews (real). Summary with star bars (tap a bar to filter),
 * verified-buyer reviews newest first with the store's replies, "Load more".
 * Writing is for signed-in customers whose order with this product was
 * delivered: one review per product, editable and removable. Others see why
 * they cannot review yet.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { Star, BadgeCheck, X, Pencil, Trash2, Store } from "lucide-react";
import type { Product } from "@/types";
import { useCommerce } from "@/lib/store";
import { useToast } from "@/lib/toast";
import { customerApi, type ProductReviewsView, type PublicReviewView } from "@/lib/customer-api";
import { Rating } from "@/components/ui/rating";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function ProductReviews({ product }: { product: Product }) {
  const { user } = useCommerce();
  const { toast } = useToast();
  const [data, setData] = useState<ProductReviewsView | null>(null);
  const [list, setList] = useState<PublicReviewView[]>([]);
  const [stars, setStars] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    const r = await customerApi.reviews.product(product.id, { before, stars: stars ?? undefined, me: Boolean(user) && !before });
    setLoading(false);
    if (!r.ok) { setError(r.message); return; }
    setError("");
    setData((cur) => (before && cur ? { ...cur, nextBefore: r.data.nextBefore } : r.data));
    setList((cur) => (before ? [...cur, ...r.data.reviews] : r.data.reviews));
  }, [product.id, stars, user]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const s = data?.summary;
  const me = data?.me ?? null;
  const total = s?.count ?? 0;

  async function remove() {
    if (!confirm("Remove your review?")) return;
    const r = await customerApi.reviews.remove(product.id);
    if (!r.ok) return toast(r.message, "error");
    toast("Your review was removed.", "success");
    void load();
  }

  return (
    <section className="mt-10 border-t border-foreground/10 pt-12">
      <h2 className="text-2xl font-semibold text-foreground">Customer Reviews</h2>
      <div className="mt-8 grid gap-10 lg:grid-cols-[18rem_1fr]">
        {/* summary */}
        <div className="lg:sticky lg:top-28 lg:self-start">
          <div className="rounded-3xl border border-foreground/10 bg-nebula p-6 text-center">
            <p className="text-5xl font-bold text-foreground">{total ? s!.avg.toFixed(1) : "-"}</p>
            <div className="mt-2 flex justify-center"><Rating value={s?.avg ?? 0} size={18} /></div>
            <p className="mt-1 text-sm text-muted">{total ? `Based on ${total} verified review${total === 1 ? "" : "s"}` : "No reviews yet"}</p>
            <div className="mt-5 space-y-2">
              {[5, 4, 3, 2, 1].map((n) => {
                const count = s?.dist[n - 1] ?? 0;
                const pct = total ? (count / total) * 100 : 0;
                const on = stars === n;
                return (
                  <button key={n} type="button" onClick={() => setStars(on ? null : n)} disabled={!count && !on}
                    className={cn("flex w-full items-center gap-2 rounded-md px-1 text-xs", on && "bg-gold-400/15")} aria-pressed={on} aria-label={`Show ${n} star reviews`}>
                    <span className="flex w-8 items-center gap-0.5 text-muted">{n}<Star size={11} className="fill-gold-400 text-gold-400" /></span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/10">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6 }} className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-500" />
                    </div>
                    <span className="w-8 text-right text-muted">{count}</span>
                  </button>
                );
              })}
            </div>
            {stars && <button type="button" onClick={() => setStars(null)} className="mt-3 text-xs font-medium text-gold-600 underline">Show all reviews</button>}

            <div className="mt-6 text-left">
              {!user ? (
                <p className="text-center text-sm text-muted">Bought this? <Link href="/account" className="font-medium text-gold-600 underline">Sign in</Link> to review it.</p>
              ) : me?.mine ? (
                <div className="space-y-2">
                  <p className="text-center text-sm text-muted">{me.mine.status === "pending" ? "Your review is being checked and will show soon." : me.mine.status === "rejected" ? "Your review was not published. You can edit it." : "Thank you for your review."}</p>
                  <div className="flex gap-2">
                    <Button variant="outline" size="md" className="flex-1" onClick={() => setOpen(true)}><Pencil size={14} /> Edit</Button>
                    <Button variant="outline" size="md" onClick={() => void remove()} aria-label="Remove my review"><Trash2 size={14} /></Button>
                  </div>
                </div>
              ) : me?.canReview ? (
                <Button variant="outline" size="md" className="w-full" onClick={() => setOpen(true)}>Write a Review</Button>
              ) : me ? (
                <p className="text-center text-sm text-muted">{me.reason === "not_delivered" ? "You can review this once your order is delivered." : "Only customers who bought this can review it."}</p>
              ) : null}
            </div>
          </div>
        </div>

        {/* list */}
        <div className="space-y-5">
          {error && <p className="text-sm text-rose-600">{error}</p>}
          {!data && !error ? [0, 1, 2].map((i) => <div key={i} className="h-36 animate-pulse rounded-3xl bg-foreground/5" />) : null}
          {data && list.length === 0 && (
            <div className="rounded-3xl border border-dashed border-foreground/15 p-10 text-center text-sm text-muted">
              {stars ? `No ${stars} star reviews yet.` : "No reviews yet. Reviews come only from customers who received this product."}
            </div>
          )}
          {list.map((r, i) => (
            <motion.div key={r.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: Math.min(i, 6) * 0.04 }}>
              <ReviewCard review={r} />
            </motion.div>
          ))}
          {data?.nextBefore && <div className="text-center"><Button variant="outline" size="md" onClick={() => void load(data.nextBefore!)} disabled={loading}>{loading ? "Loading…" : "Load more reviews"}</Button></div>}
        </div>
      </div>

      <ReviewModal open={open} onClose={() => setOpen(false)} product={product} initial={me?.mine ?? null}
        onSaved={(pending) => { setOpen(false); toast(pending ? "Thank you. Your review shows after a quick check." : "Thank you for your review.", "success"); void load(); }} />
    </section>
  );
}

function ReviewCard({ review }: { review: PublicReviewView }) {
  const initials = review.authorName.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="rounded-3xl border border-foreground/10 bg-nebula p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-royal-500/20 to-gold-400/25 text-sm font-bold text-royal-700">{initials}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-foreground">{review.authorName}</p>
            {review.verified && <span className="flex items-center gap-0.5 text-xs text-emerald-600"><BadgeCheck size={13} /> Verified buyer</span>}
          </div>
          <p className="text-xs text-muted">{shortDate(review.createdAt)}{review.edited ? " · edited" : ""}</p>
        </div>
        <Rating value={review.rating} size={14} />
      </div>
      {review.title && <h3 className="mt-4 font-semibold text-foreground">{review.title}</h3>}
      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-muted">{review.body}</p>
      {review.reply && (
        <div className="mt-4 rounded-2xl border-l-4 border-gold-400 bg-gold-400/10 px-4 py-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-gold-700"><Store size={13} /> AstroUnkle replied{review.replyAt ? ` · ${shortDate(review.replyAt)}` : ""}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{review.reply}</p>
        </div>
      )}
    </div>
  );
}

function ReviewModal({ open, onClose, product, initial, onSaved }: { open: boolean; onClose: () => void; product: Product; initial: { rating: number; title?: string; body: string } | null; onSaved: (pending: boolean) => void }) {
  const { toast } = useToast();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [hover, setHover] = useState(0);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => { setRating(initial?.rating ?? 0); setTitle(initial?.title ?? ""); setBody(initial?.body ?? ""); }, 0);
    return () => clearTimeout(t);
  }, [open, initial]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!rating) return toast("Choose a star rating.", "error");
    if (body.trim().length < 4) return toast("Please write a few words.", "error");
    setBusy(true);
    const r = await customerApi.reviews.save({ productId: product.id, rating, title: title.trim() || undefined, body: body.trim() });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    onSaved(r.data.status === "pending");
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-sm" />
          <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} transition={{ type: "spring", stiffness: 300, damping: 26 }}
            role="dialog" aria-modal="true" aria-label="Write a review"
            className="fixed left-1/2 top-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-[2rem] border border-foreground/10 bg-cosmos p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-xl font-semibold text-foreground">{initial ? "Edit your review" : "Write a Review"}</h3>
                <p className="mt-1 text-sm text-muted">{product.name}</p>
              </div>
              <button onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-foreground/10 hover:text-foreground"><X size={18} /></button>
            </div>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <div>
                <span className="mb-1.5 block text-sm font-medium text-foreground">Your rating</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((val) => (
                    <button key={val} type="button" onClick={() => setRating(val)} onMouseEnter={() => setHover(val)} onMouseLeave={() => setHover(0)} aria-label={`${val} star`} className="p-0.5">
                      <Star size={28} className={cn("transition-colors", (hover || rating) >= val ? "fill-gold-400 text-gold-400" : "text-foreground/20")} />
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-foreground">Title (optional)</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Sum up your experience" className={input} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-foreground">Review</span>
                <textarea value={body} onChange={(e) => setBody(e.target.value)} required rows={4} maxLength={2000} placeholder="Quality, certificate, packing, how it felt to wear…" className={cn(input, "resize-none")} />
              </label>
              <p className="text-xs text-muted">Shown with your first name and initial. Phone numbers and links are hidden.</p>
              <Button variant="gold" size="lg" type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Submit review"}</Button>
            </form>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

const input = "w-full rounded-xl border border-foreground/15 bg-nebula px-4 py-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted/70 focus:border-gold-400/70 focus:ring-2 focus:ring-gold-400/20";
