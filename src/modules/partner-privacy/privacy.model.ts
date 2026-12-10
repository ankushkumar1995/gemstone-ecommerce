import "server-only";

/**
 * astro_consents            optional consents (marketing, WhatsApp, research) with a change log
 * astro_data_exports        each download (quick / full), to rate-limit full archives
 * astro_deletion_requests   one open request per astrologer (partial unique index)
 */
import { Schema, model, models, type Model } from "mongoose";

export interface ConsentDoc { astrologerId: string; marketing: boolean; whatsapp: boolean; research: boolean; updatedAt: string | null; log: { at: string; change: string }[] }
const C = new Schema(
  { astrologerId: { type: String, required: true, unique: true }, marketing: { type: Boolean, default: false }, whatsapp: { type: Boolean, default: false }, research: { type: Boolean, default: false }, updatedAt: { type: String, default: null }, log: { type: [Schema.Types.Mixed], default: [] } },
  { collection: "astro_consents", versionKey: false },
);
export const ConsentModel: Model<ConsentDoc> = (models.AstroConsent as Model<ConsentDoc>) ?? model<ConsentDoc>("AstroConsent", C);

export interface ExportDoc { astrologerId: string; kind: "quick" | "full"; at: Date; bytes: number }
const E = new Schema(
  { astrologerId: { type: String, required: true }, kind: { type: String, required: true }, at: { type: Date, required: true }, bytes: { type: Number, default: 0 } },
  { collection: "astro_data_exports", versionKey: false },
);
E.index({ astrologerId: 1, at: -1 });
export const ExportModel: Model<ExportDoc> = (models.AstroDataExport as Model<ExportDoc>) ?? model<ExportDoc>("AstroDataExport", E);

export type DeletionStatus = "scheduled" | "cancelled" | "completed";
export interface DeletionDoc {
  _id: unknown;
  astrologerId: string;
  name: string;
  email: string;
  reason: string;
  note: string;
  requestedAt: Date;
  scheduledFor: Date;
  status: DeletionStatus;
  previousStatus: string;
  closedAt: Date | null;
  closedBy: string;
  adminNote: string;
}
const D = new Schema(
  {
    astrologerId: { type: String, required: true },
    name: { type: String, default: "" },
    email: { type: String, default: "" },
    reason: { type: String, default: "" },
    note: { type: String, default: "" },
    requestedAt: { type: Date, required: true },
    scheduledFor: { type: Date, required: true },
    status: { type: String, required: true },
    previousStatus: { type: String, default: "" },
    closedAt: { type: Date, default: null },
    closedBy: { type: String, default: "" },
    adminNote: { type: String, default: "" },
  },
  { collection: "astro_deletion_requests", versionKey: false },
);
D.index({ astrologerId: 1 }, { unique: true, partialFilterExpression: { status: "scheduled" }, name: "one_open_per_astrologer" });
D.index({ status: 1, scheduledFor: 1 });
export const DeletionModel: Model<DeletionDoc> = (models.AstroDeletionRequest as Model<DeletionDoc>) ?? model<DeletionDoc>("AstroDeletionRequest", D);
