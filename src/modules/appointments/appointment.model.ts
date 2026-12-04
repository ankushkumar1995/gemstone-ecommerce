import "server-only";
/**
 * Booked appointments (a fixed time with an astrologer, paid in advance).
 *
 *  consult_appointments  one row per booking. Its money was taken from the
 *                        wallet when booked (`walletKey`); the talk itself is a
 *                        normal consult session with `prepaidMinutes`.
 *  appointment_locks     one row per 15-minute block a booking holds, for the
 *                        astrologer ("a:<id>") and for the customer ("c:<id>").
 *                        The unique index makes a double booking impossible,
 *                        even when two people tap the same slot on two servers.
 *  appointment_prefs     the astrologer's booking choices (on / off, channels,
 *                        lengths, daily limit, own notice time).
 */
import { Schema, deleteModel, model, models, type Model } from "mongoose";
import type { ConsultChannel, ConsultIntake } from "@/modules/consultations/consult.types";

export type AppointmentStatus =
  | "confirmed" // paid, waiting for its time
  | "live" // the talk is on (a consult session is open)
  | "completed" // talked
  | "cancelled" // by the customer, the astrologer, an admin or the system
  | "no_show_customer" // the astrologer came, the customer did not
  | "no_show_astrologer" // the customer came (or nobody did): full refund
  | "failed"; // payment could not be taken
export type CancelBy = "customer" | "astrologer" | "admin" | "system";

export interface AppointmentDoc {
  _id: unknown;
  number: string;
  requestId: string;
  customerId: string;
  customer: { name: string };
  astrologerId: string;
  astrologer: { name: string; photo: string | null; slug: string };
  channel: ConsultChannel;
  minutes: number;
  startAt: Date;
  endAt: Date;
  /** ₹ per minute in paise, locked when booked. */
  ratePaise: number;
  pricePaise: number;
  commissionPct: number;
  question: string;
  intake: ConsultIntake | null;
  paid: { cashPaise: number; promoPaise: number };
  walletKey: string;
  status: AppointmentStatus;
  cancel: { by: CancelBy; reason: string; at: string; late: boolean } | null;
  /** Money returned to the customer's wallet so far. */
  refundPaise: number;
  /** Each refund once (key), so a retry never pays twice. */
  refunds: { key: string; paise: number; at: string }[];
  /** Astrologer's earning when there was no talk (late cancel, customer no-show). */
  earningPaise: number;
  /** When each side last tapped "Join" (the waiting room). */
  joined: { customer: string | null; astrologer: string | null };
  sessionId: string | null;
  sessionIds: string[];
  reschedules: { from: string; to: string; at: string; by: CancelBy }[];
  /** Astrologer's private note about this customer for this booking. */
  note: string;
  settledAt: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const A = new Schema<AppointmentDoc>(
  {
    number: { type: String, required: true, unique: true },
    requestId: { type: String, required: true },
    customerId: { type: String, required: true },
    customer: { type: Schema.Types.Mixed, default: {} },
    astrologerId: { type: String, required: true },
    astrologer: { type: Schema.Types.Mixed, default: {} },
    channel: { type: String, required: true },
    minutes: { type: Number, required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    ratePaise: { type: Number, required: true },
    pricePaise: { type: Number, required: true },
    commissionPct: { type: Number, required: true },
    question: { type: String, default: "" },
    intake: { type: Schema.Types.Mixed, default: null },
    paid: { type: Schema.Types.Mixed, default: { cashPaise: 0, promoPaise: 0 } },
    walletKey: { type: String, required: true },
    status: { type: String, required: true },
    cancel: { type: Schema.Types.Mixed, default: null },
    refundPaise: { type: Number, default: 0 },
    refunds: { type: Schema.Types.Mixed, default: [] },
    earningPaise: { type: Number, default: 0 },
    joined: { type: Schema.Types.Mixed, default: { customer: null, astrologer: null } },
    sessionId: { type: String, default: null },
    sessionIds: { type: [String], default: [] },
    reschedules: { type: Schema.Types.Mixed, default: [] },
    note: { type: String, default: "" },
    settledAt: { type: String, default: null },
  },
  { collection: "consult_appointments", versionKey: false, timestamps: true, minimize: false },
);
A.index({ customerId: 1, requestId: 1 }, { unique: true });
A.index({ customerId: 1, startAt: -1 });
A.index({ astrologerId: 1, startAt: 1 });
A.index({ status: 1, startAt: 1 });
A.index({ sessionId: 1 }, { sparse: true });

export interface LockDoc { owner: string; block: number; appointmentId: string; expiresAt: Date }
const L = new Schema<LockDoc>(
  { owner: { type: String, required: true }, block: { type: Number, required: true }, appointmentId: { type: String, required: true }, expiresAt: { type: Date, required: true } },
  { collection: "appointment_locks", versionKey: false },
);
L.index({ owner: 1, block: 1 }, { unique: true });
L.index({ appointmentId: 1 });
L.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface PrefsDoc {
  astrologerId: string;
  enabled: boolean;
  channels: { chat: boolean; call: boolean; video: boolean };
  durations: number[];
  /** Bookings per IST day. 0 = no limit. */
  maxPerDay: number;
  /** The astrologer's own notice time (at least the platform's). */
  minNoticeHours: number;
  updatedAt: string;
}
const P = new Schema<PrefsDoc>(
  {
    astrologerId: { type: String, required: true, unique: true },
    enabled: { type: Boolean, default: false },
    channels: { type: Schema.Types.Mixed, default: { chat: true, call: true, video: false } },
    durations: { type: [Number], default: [15, 30] },
    maxPerDay: { type: Number, default: 8 },
    minNoticeHours: { type: Number, default: 2 },
    updatedAt: { type: String, required: true },
  },
  { collection: "appointment_prefs", versionKey: false },
);

if (process.env.NODE_ENV !== "production") {
  for (const m of ["Appointment", "AppointmentLock", "AppointmentPrefs"]) if (models[m]) deleteModel(m);
}
export const AppointmentModel: Model<AppointmentDoc> = (models.Appointment as Model<AppointmentDoc>) ?? model<AppointmentDoc>("Appointment", A);
export const AppointmentLockModel: Model<LockDoc> = (models.AppointmentLock as Model<LockDoc>) ?? model<LockDoc>("AppointmentLock", L);
export const AppointmentPrefsModel: Model<PrefsDoc> = (models.AppointmentPrefs as Model<PrefsDoc>) ?? model<PrefsDoc>("AppointmentPrefs", P);
