import "server-only";
/** product_reviews: one review per customer per product (verified buyers only). */
import { Schema, deleteModel, model, models, type Model } from "mongoose";

export interface ReviewDoc {
  _id: unknown;
  productId: string;
  productName: string;
  productImage: string | null;
  customerId: string | null;
  orderId: string | null;
  authorName: string;
  rating: number;
  title: string | null;
  body: string;
  verified: boolean;
  status: "pending" | "approved" | "rejected";
  reply: string | null;
  replyAt: string | null;
  replyBy: string | null;
  edited: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const S = new Schema<ReviewDoc>(
  {
    productId: { type: String, required: true },
    productName: { type: String, default: "" },
    productImage: { type: String, default: null },
    customerId: { type: String, default: null },
    orderId: { type: String, default: null },
    authorName: { type: String, required: true, maxlength: 80 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: null, maxlength: 120 },
    body: { type: String, required: true, maxlength: 2000 },
    verified: { type: Boolean, default: true },
    status: { type: String, required: true, default: "pending" },
    reply: { type: String, default: null, maxlength: 1000 },
    replyAt: { type: String, default: null },
    replyBy: { type: String, default: null },
    edited: { type: Boolean, default: false },
  },
  { collection: "product_reviews", timestamps: true, versionKey: false },
);
S.index({ customerId: 1, productId: 1 }, { unique: true, partialFilterExpression: { customerId: { $type: "string" } } });
S.index({ productId: 1, status: 1, createdAt: -1 });
S.index({ status: 1, createdAt: -1 });

if (process.env.NODE_ENV !== "production" && models.ProductReview) deleteModel("ProductReview");
export const ReviewModel: Model<ReviewDoc> = (models.ProductReview as Model<ReviewDoc>) ?? model<ReviewDoc>("ProductReview", S);
