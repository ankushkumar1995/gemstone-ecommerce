/**
 * Reviews domain: product reviews by verified buyers.
 *
 * Only a signed-in customer with a DELIVERED order for the product can write
 * one (one per product, editable). Abuse and contact details are checked;
 * with "Moderate customer reviews" on, a review waits for an admin, else it
 * shows at once (an admin can still hide it). The store can reply.
 * Approved reviews drive the product's rating and review count.
 *
 * Lifecycle: pending → approved | rejected
 */
export type ReviewStatus = "pending" | "approved" | "rejected";
export interface Review {
  id: string;
  productId: string;
  productName: string;
  productImage?: string;
  customerId: string | null;
  orderId: string | null;
  /** Shown publicly: first name + initial ("Rahul S."). */
  authorName: string;
  rating: number; // 1–5
  title?: string;
  body: string;
  /** Verified purchase (always true for reviews made in the app or website). */
  verified: boolean;
  status: ReviewStatus;
  /** Store reply, shown under the review. */
  reply?: string;
  replyAt?: string;
  replyBy?: string;
  edited: boolean;
  createdAt: string;
  updatedAt: string;
}

/** What anyone may see (no customer or order id). */
export interface PublicReview {
  id: string;
  authorName: string;
  rating: number;
  title?: string;
  body: string;
  verified: boolean;
  reply?: string;
  replyAt?: string;
  edited: boolean;
  createdAt: string;
}

export interface ReviewSummary {
  avg: number;
  count: number;
  /** Count of 1★ … 5★ (index 0 = 1★). */
  dist: [number, number, number, number, number];
}
