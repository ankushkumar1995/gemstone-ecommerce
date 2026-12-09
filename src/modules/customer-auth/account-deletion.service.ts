import "server-only";

/**
 * Customer deletes their own account (Play Store rule: in-app + web).
 *
 * preview(): what will happen, what stops it, wallet balance that is lost.
 * remove():  checks again, then in this order
 *   1. personal data that has no legal use is deleted (birth profiles, push
 *      devices and prefs, AI readings, dream diary, follows, reminders, jaap,
 *      waitlists, offer prefs, OTP rows)
 *   2. names on records that must stay (orders, payments, consultations,
 *      appointments, live comments, reviews) become "Deleted user"
 *   3. the customer row is anonymised and soft deleted (email, phone,
 *      addresses, wishlist, avatar removed), every device is signed out.
 * The same phone or email can make a fresh account later.
 *
 * Blockers (the customer fixes them first, nothing is lost silently):
 *   an open consultation, a booked appointment, a pooja booking in progress,
 *   an order that is not delivered / cancelled yet.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { logger } from "@/core/logger";
import { sessionService } from "./session.service";

export const DELETED_NAME = "Deleted user";

export interface DeletionBlocker { code: "CONSULT_OPEN" | "APPOINTMENT_BOOKED" | "POOJA_OPEN" | "ORDER_OPEN"; message: string; count: number }
export interface DeletionPreview { walletPaise: number; blockers: DeletionBlocker[] }

/** Deleted completely. */
const DELETE_BY_CUSTOMER = [
  "astro_profiles", "push_devices", "push_prefs", "rashifal_prefs", "rashifal_days", "dreams", "palm_jobs", "face_jobs",
  "ask_questions", "consult_waitlist", "consult_waitlist_prefs", "consult_offer_prefs", "live_reminders", "astro_follows", "devotional_jaap",
] as const;

async function db() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  const m = await connectMongoose();
  const d = m.connection.db;
  if (!d) throw new Error("db not connected");
  return d;
}

async function blockers(customerId: string): Promise<DeletionBlocker[]> {
  const d = await db();
  const [consult, appts, poojas, orders] = await Promise.all([
    d.collection("consult_sessions").countDocuments({ customerId, status: { $in: ["requested", "active"] } }),
    d.collection("consult_appointments").countDocuments({ customerId, status: { $in: ["confirmed", "live"] } }),
    d.collection("pooja_bookings").countDocuments({ "customer.customerId": customerId, status: { $in: ["confirmed", "assigned", "in_progress", "performed"] } }),
    d.collection("orders").countDocuments({ customerId, isDeleted: { $ne: true }, status: { $in: ["pending", "confirmed", "packed", "shipped"] }, paymentStatus: "paid" }),
  ]);
  const out: DeletionBlocker[] = [];
  if (consult) out.push({ code: "CONSULT_OPEN", count: consult, message: "End your ongoing consultation first." });
  if (appts) out.push({ code: "APPOINTMENT_BOOKED", count: appts, message: "Cancel your booked appointments first (refund goes by the cancel rules)." });
  if (poojas) out.push({ code: "POOJA_OPEN", count: poojas, message: "A pooja booking is still in progress. Wait for it to finish or contact support." });
  if (orders) out.push({ code: "ORDER_OPEN", count: orders, message: "An order is not delivered yet. Wait for delivery or cancel it first." });
  return out;
}

async function walletPaise(customerId: string): Promise<number> {
  const d = await db();
  const w = await d.collection("wallets").findOne<{ cashPaise?: number }>({ customerId }, { projection: { cashPaise: 1 } });
  return Math.max(0, w?.cashPaise ?? 0);
}

export const accountDeletionService = {
  async preview(customerId: string): Promise<Result<DeletionPreview>> {
    const [b, w] = await Promise.all([blockers(customerId), walletPaise(customerId)]);
    return ok({ walletPaise: w, blockers: b });
  },

  async remove(customerId: string, input: { confirm: string; acceptWalletLoss?: boolean; reason?: string }): Promise<Result<{ deleted: true }>> {
    if (input.confirm.trim().toUpperCase() !== "DELETE") return fail(AppErrors.validation('Type DELETE to confirm', { reason: "CONFIRM_TEXT" }));
    const d = await db();
    const customers = d.collection("customers");
    const oid = await toObjectId(customerId);
    if (!oid) return fail(AppErrors.unauthorized("Not signed in"));
    const cur = await customers.findOne<{ _id: unknown; phone?: string | null }>({ _id: oid, isDeleted: { $ne: true } }, { projection: { phone: 1 } });
    if (!cur) return fail(AppErrors.unauthorized("Not signed in"));

    const b = await blockers(customerId);
    if (b.length) return fail(AppErrors.conflict(b[0].message, { reason: b[0].code, blockers: b }));
    const w = await walletPaise(customerId);
    if (w > 0 && !input.acceptWalletLoss) {
      return fail(AppErrors.conflict(`Your wallet has ₹${(w / 100).toFixed(2)}. It will be lost when the account is deleted.`, { reason: "WALLET_BALANCE", walletPaise: w }));
    }

    const now = new Date();
    // 1. Sign out first, so nothing new is written while we clean up.
    await customers.updateOne({ _id: oid }, { $inc: { tokenVersion: 1 }, $set: { refreshTokenHash: null } });
    await sessionService.revokeAll(customerId, "account_deleted");

    // 2. Personal data with no legal use.
    await Promise.all(DELETE_BY_CUSTOMER.map((c) => d.collection(c).deleteMany({ customerId })));
    if (cur.phone) await d.collection("customer_otps").deleteMany({ phone: cur.phone });
    await d.collection("push_outbox").deleteMany({ customerId, status: "queued" });

    // 3. Records kept for tax, payments and disputes: name removed.
    await Promise.all([
      d.collection("consult_sessions").updateMany({ customerId }, { $set: { "customer.name": DELETED_NAME } }),
      d.collection("consult_appointments").updateMany({ customerId }, { $set: { "customer.name": DELETED_NAME } }),
      d.collection("consult_blocks").updateMany({ customerId }, { $set: { name: DELETED_NAME } }),
      d.collection("live_events").updateMany({ customerId }, { $set: { name: DELETED_NAME } }),
      d.collection("live_viewers").updateMany({ customerId }, { $set: { name: DELETED_NAME } }),
      d.collection("live_queue").updateMany({ customerId }, { $set: { name: DELETED_NAME } }),
      d.collection("product_reviews").updateMany({ customerId }, { $set: { authorName: DELETED_NAME } }),
    ]);

    // 4. The account itself.
    await customers.updateOne(
      { _id: oid },
      {
        $set: {
          isDeleted: true, deletedAt: now, name: DELETED_NAME, phoneVerified: false, emailVerified: false,
          addresses: [], wishlist: [], tags: [], notes: "", deletionReason: (input.reason ?? "").slice(0, 300),
        },
        $unset: { email: "", phone: "", avatar: "", passwordHash: "", googleId: "" },
        $push: { activity: { id: `cact_${now.getTime()}`, at: now.toISOString(), type: "status", message: "Account deleted by the customer", actor: "Customer" } },
      } as Record<string, unknown>,
    );
    logger.info("customer account deleted", { customerId });
    return ok({ deleted: true });
  },
};

async function toObjectId(id: string) {
  const { Types } = await import("mongoose");
  return /^[a-f\d]{24}$/i.test(id) ? new Types.ObjectId(id) : null;
}
