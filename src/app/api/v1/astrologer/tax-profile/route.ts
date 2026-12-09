/** /api/v1/astrologer/tax-profile  (partner) GET → profile; PUT { gstRegistered, gstin, legalName, stateCode, address } */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { statementService } from "@/modules/partner-statements";

export const dynamic = "force-dynamic";
const schema = z.object({
  gstRegistered: z.boolean(),
  gstin: z.string().max(20).default(""),
  legalName: z.string().max(160).default(""),
  stateCode: z.string().max(2).default(""),
  address: z.string().max(400).default(""),
});

export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  return jsonOk(await statementService.profile(g.value.astrologer.id));
}

export async function PUT(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await statementService.saveProfile(g.value.astrologer.id, p.value));
}
