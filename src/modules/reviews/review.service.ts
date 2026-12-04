import "server-only";
/**
 * Product reviews (Mongo, `product_reviews`). See review.types.ts for the rules.
 *
 *   customer   eligibility, write / edit (upsert), delete own
 *   public     approved list (newest first, star filter, cursor) + summary
 *   admin      list / moderate / reply / delete (audited)
 * Every change to an approved review recomputes the product's rating.
 */
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { productService } from "@/modules/products";
import { auditService } from "@/modules/audit";
import { astroSettingsService } from "@/modules/astro-settings";
import type { PublicReview, Review, ReviewSummary } from "./review.types";
import type { ReviewDoc } from "./review.model";
import type { UpdateReviewDto } from "./review.schema";
import { checkReviewText, publicName } from "./review.text";

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./review.model");
}
const isId = (id: string) => /^[a-f0-9]{24}$/i.test(id);

function toReview(d: ReviewDoc): Review {
  return {
    id: String(d._id), productId: d.productId, productName: d.productName, productImage: d.productImage ?? undefined,
    customerId: d.customerId, orderId: d.orderId, authorName: d.authorName, rating: d.rating, title: d.title ?? undefined, body: d.body,
    verified: d.verified, status: d.status, reply: d.reply ?? undefined, replyAt: d.replyAt ?? undefined, replyBy: d.replyBy ?? undefined,
    edited: Boolean(d.edited), createdAt: new Date(d.createdAt).toISOString(), updatedAt: new Date(d.updatedAt).toISOString(),
  };
}
const toPublic = (r: Review): PublicReview => ({ id: r.id, authorName: r.authorName, rating: r.rating, title: r.title, body: r.body, verified: r.verified, reply: r.reply, replyAt: r.replyAt, edited: r.edited, createdAt: r.createdAt });

/** Recompute and persist a product's rating + count from approved reviews. */
async function recompute(productId: string): Promise<void> {
  const { ReviewModel } = await M();
  const r = await ReviewModel.aggregate<{ avg: number; n: number }>([{ $match: { productId, status: "approved" } }, { $group: { _id: null, avg: { $avg: "$rating" }, n: { $sum: 1 } } }]);
  await productService.setRating(productId, Math.round((r[0]?.avg ?? 0) * 10) / 10, r[0]?.n ?? 0).catch(() => undefined);
}

/** A delivered order of this customer that has this product (and was not refunded). */
async function deliveredOrder(customerId: string, productId: string): Promise<string | null> {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const { OrderModel } = await import("@/modules/orders/order.model");
  const o = await OrderModel.findOne({ customerId, isDeleted: { $ne: true }, status: "delivered", paymentStatus: { $ne: "refunded" }, "items.productId": productId }).select("_id").sort({ placedAt: -1 }).lean<{ _id: unknown }>();
  return o ? String(o._id) : null;
}

export interface ReviewEligibility {
  canReview: boolean;
  /** Why not (shown to the customer). */
  reason: "ok" | "not_bought" | "not_delivered" | null;
  mine: Review | null;
}

export const reviewService = {
  /* ---------------- admin ---------------- */

  async list(f: { status?: string } = {}): Promise<Result<Review[]>> {
    const { ReviewModel } = await M();
    const q: Record<string, unknown> = f.status && ["pending", "approved", "rejected"].includes(f.status) ? { status: f.status } : {};
    return ok((await ReviewModel.find(q).sort({ createdAt: -1 }).limit(500).lean<ReviewDoc[]>()).map(toReview));
  },

  async getById(id: string): Promise<Result<Review>> {
    if (!isId(id)) return fail(AppErrors.notFound("Review not found"));
    const { ReviewModel } = await M();
    const d = await ReviewModel.findById(id).lean<ReviewDoc>();
    return d ? ok(toReview(d)) : fail(AppErrors.notFound("Review not found"));
  },

  async update(id: string, dto: UpdateReviewDto, adminName = "Admin"): Promise<Result<Review>> {
    if (!isId(id)) return fail(AppErrors.notFound("Review not found"));
    const { ReviewModel } = await M();
    const set: Record<string, unknown> = {};
    if (dto.status) set.status = dto.status;
    if (dto.reply !== undefined) {
      const c = checkReviewText(dto.reply ?? "");
      if (!c.ok) return fail(AppErrors.validation(c.message));
      set.reply = c.text || null;
      set.replyAt = c.text ? new Date().toISOString() : null;
      set.replyBy = c.text ? adminName : null;
    }
    const d = await ReviewModel.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: "after" }).lean<ReviewDoc>();
    if (!d) return fail(AppErrors.notFound("Review not found"));
    await recompute(d.productId);
    await auditService.record({ action: "update", entity: "review", entityId: id, entityLabel: d.productName, summary: dto.status ? `Review ${dto.status}` : "Replied to a review", actor: adminName }).catch(() => undefined);
    return ok(toReview(d));
  },

  async remove(id: string, adminName = "Admin"): Promise<Result<{ id: string }>> {
    if (!isId(id)) return fail(AppErrors.notFound("Review not found"));
    const { ReviewModel } = await M();
    const d = await ReviewModel.findOneAndDelete({ _id: id }).lean<ReviewDoc>();
    if (!d) return fail(AppErrors.notFound("Review not found"));
    await recompute(d.productId);
    await auditService.record({ action: "delete", entity: "review", entityId: id, entityLabel: d.productName, summary: "Deleted a review", actor: adminName }).catch(() => undefined);
    return ok({ id });
  },

  /* ---------------- public ---------------- */

  async publicList(productId: string, f: { before?: string; stars?: number; limit?: number } = {}): Promise<{ summary: ReviewSummary; reviews: PublicReview[]; nextBefore: string | null }> {
    const { ReviewModel } = await M();
    const limit = Math.min(Math.max(f.limit ?? 10, 1), 30);
    const q: Record<string, unknown> = { productId, status: "approved" };
    if (f.stars && f.stars >= 1 && f.stars <= 5) q.rating = f.stars;
    if (f.before && !Number.isNaN(Date.parse(f.before))) q.createdAt = { $lt: new Date(f.before) };
    const [docs, agg] = await Promise.all([
      ReviewModel.find(q).sort({ createdAt: -1 }).limit(limit + 1).lean<ReviewDoc[]>(),
      ReviewModel.aggregate<{ _id: number; n: number }>([{ $match: { productId, status: "approved" } }, { $group: { _id: "$rating", n: { $sum: 1 } } }]),
    ]);
    const dist: ReviewSummary["dist"] = [0, 0, 0, 0, 0];
    for (const a of agg) if (a._id >= 1 && a._id <= 5) dist[a._id - 1] = a.n;
    const count = dist.reduce((s, n) => s + n, 0);
    const avg = count ? Math.round((dist.reduce((s, n, i) => s + n * (i + 1), 0) / count) * 10) / 10 : 0;
    const rows = docs.slice(0, limit).map(toReview);
    return { summary: { avg, count, dist }, reviews: rows.map(toPublic), nextBefore: docs.length > limit ? rows[rows.length - 1].createdAt : null };
  },

  /* ---------------- customer ---------------- */

  async eligibility(customerId: string, productId: string): Promise<ReviewEligibility> {
    const { ReviewModel } = await M();
    const mine = await ReviewModel.findOne({ customerId, productId }).lean<ReviewDoc>();
    if (mine) return { canReview: true, reason: "ok", mine: toReview(mine) };
    if (await deliveredOrder(customerId, productId)) return { canReview: true, reason: "ok", mine: null };
    const { OrderModel } = await import("@/modules/orders/order.model");
    const any = await OrderModel.exists({ customerId, isDeleted: { $ne: true }, status: { $nin: ["cancelled", "refunded", "delivered"] }, paymentStatus: { $ne: "refunded" }, "items.productId": productId });
    return { canReview: false, reason: any ? "not_delivered" : "not_bought", mine: null };
  },

  /** Write or edit my review. Only after delivery; one per product. */
  async upsertMine(customerId: string, input: { productId: string; rating: number; title?: string; body: string }): Promise<Result<Review>> {
    const { ReviewModel } = await M();
    const existing = await ReviewModel.findOne({ customerId, productId: input.productId }).lean<ReviewDoc>();
    const orderId = existing?.orderId ?? (await deliveredOrder(customerId, input.productId));
    if (!existing && !orderId) return fail(AppErrors.forbidden("You can review this after your order is delivered.", { reason: "NOT_ELIGIBLE" }));
    const st = await astroSettingsService.get();
    const body = checkReviewText(input.body, st.live.blockedWords);
    if (!body.ok) return fail(AppErrors.validation(body.message, { reason: "ABUSIVE" }));
    const title = checkReviewText(input.title ?? "", st.live.blockedWords);
    if (!title.ok) return fail(AppErrors.validation(title.message, { reason: "ABUSIVE" }));
    if (body.text.length < 4) return fail(AppErrors.validation("Please write a few words about the product."));
    const p = await productService.getById(input.productId);
    if (!p.ok) return fail(AppErrors.notFound("Product not found"));
    const { customerService } = await import("@/modules/customers");
    const c = await customerService.getById(customerId);
    const status = st.moderateReviews ? "pending" : "approved";
    const set = {
      productName: p.value.name, productImage: p.value.image ?? null, orderId, authorName: publicName(c.ok ? c.value.name : ""),
      rating: input.rating, title: title.text || null, body: body.text, verified: true, status, edited: Boolean(existing),
    };
    const d = await ReviewModel.findOneAndUpdate({ customerId, productId: input.productId }, { $set: set, $setOnInsert: { customerId, productId: input.productId, reply: null, replyAt: null, replyBy: null } }, { upsert: true, returnDocument: "after" }).lean<ReviewDoc>();
    if (!d) return fail(AppErrors.internal("Could not save the review"));
    await recompute(input.productId);
    return ok(toReview(d));
  },

  async deleteMine(customerId: string, productId: string): Promise<Result<{ ok: true }>> {
    const { ReviewModel } = await M();
    const d = await ReviewModel.findOneAndDelete({ customerId, productId }).lean<ReviewDoc>();
    if (d) await recompute(productId);
    return ok({ ok: true });
  },
};
