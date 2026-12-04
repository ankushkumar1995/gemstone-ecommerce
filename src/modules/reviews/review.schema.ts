/** Reviews domain: validation schemas (zod). */
import { z } from "zod";

/** Customer writes / edits their review (verified buyers only; checked in the service). */
export const createReviewSchema = z.object({
  productId: z.string().trim().min(1, "Product is required").max(64),
  rating: z.coerce.number().int().min(1, "Choose a star rating").max(5),
  title: z.string().trim().max(120).optional().or(z.literal("")),
  body: z.string().trim().min(4, "Please write a few words").max(2000),
});

/** Admin moderates / replies. */
export const updateReviewSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  reply: z.string().trim().max(1000).optional().or(z.literal("")),
});

export type CreateReviewDto = z.infer<typeof createReviewSchema>;
export type UpdateReviewDto = z.infer<typeof updateReviewSchema>;