/**
 * /api/v1/account/delete  (customer, guarded; app + website)
 *   GET  → { walletPaise, blockers[] } what stops the deletion, money that is lost
 *   POST { confirm: "DELETE", acceptWalletLoss?, reason? } → deletes the account,
 *        signs out every device, clears the cookies.
 */

import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { parse } from "@/core/validation";
import { requireCustomer } from "@/modules/customer-auth";
import { accountDeletionService } from "@/modules/customer-auth/account-deletion.service";
import { clearCustomerCookies } from "@/modules/customer-auth/cookies";

export const dynamic = "force-dynamic";

const schema = z.object({
  confirm: z.string().max(20),
  acceptWalletLoss: z.boolean().optional(),
  reason: z.string().max(300).optional(),
});

export async function GET() {
  const guard = await requireCustomer();
  if (!guard.ok) return jsonError(guard.error);
  const res = await accountDeletionService.preview(guard.value.customerId);
  if (!res.ok) return jsonError(res.error);
  return jsonOk(res.value);
}

export async function POST(request: Request) {
  const guard = await requireCustomer();
  if (!guard.ok) return jsonError(guard.error);
  const parsed = parse(schema, await request.json().catch(() => null));
  if (!parsed.ok) return jsonError(parsed.error);
  const res = await accountDeletionService.remove(guard.value.customerId, parsed.value);
  if (!res.ok) return jsonError(res.error);
  const out = jsonOk(res.value);
  clearCustomerCookies(out);
  return out;
}
