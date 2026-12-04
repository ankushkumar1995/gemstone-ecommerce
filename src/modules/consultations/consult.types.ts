/**
 * Consultations (chat, voice call, video call) — types.
 *
 * Lifecycle
 *   requested ──accept──▶ active ──end / low balance / idle──▶ ended
 *       │ decline ▶ declined   │ no reply in time ▶ ended (no charge)
 *       │ timeout ▶ missed
 *       │ customer cancels ▶ cancelled
 *
 * Billing (prepaid per minute, like every large consult app)
 *   • Minute k is charged when it STARTS, counted from `billFrom` (the
 *     astrologer's first reply when "bill from first reply" is on).
 *   • A minute is charged only while the customer is still connected; a
 *     customer who vanished is never billed for time they were not there.
 *   • Each minute has its own wallet key `consult:<id>:m<k>`, so a retry, two
 *     servers or two tabs can never charge the same minute twice.
 *   • The first `freeMinutes` are not charged (first-ever session offer).
 *   • The wallet running out at a minute start ends the session at once.
 *
 * Calls (voice / video, LiveKit room `call-<id>`)
 *   • The meter starts when BOTH are connected in the room (seen by the server
 *     in LiveKit, not told by an app), so ringing and joining are free.
 *   • A side that drops opens a gap: no minute starts during it, and the
 *     minute clock moves on by the gap when both are back (`pausedMs`).
 *   • A gap longer than `calls.reconnectSec` ends the call at the gap start.
 *   • Optional sound recording (both sides told), private storage, deleted
 *   after `calls.recordDays` unless the call was reported.
 */

export type ConsultStatus = "requested" | "active" | "ended" | "declined" | "missed" | "cancelled";
export type ConsultRole = "customer" | "astrologer";
export type EndReason =
  | "customer" | "astrologer" | "low_balance" | "customer_left" | "astrologer_left" | "no_reply"
  | "declined" | "missed" | "cancelled" | "admin" | "insufficient" | "not_connected"
  /** A booked session used all its booked minutes (and the customer did not continue). */
  | "slot_over";
export type ConsultChannel = "chat" | "call" | "video";
export const isCall = (c: ConsultChannel | undefined) => c === "call" || c === "video";
/** Who is in the call room, as last seen by the server in LiveKit. */
export interface CallMedia {
  customerIn: boolean;
  astrologerIn: boolean;
  /** When a side dropped while billing (null when both are in). */
  gapStart: string | null;
  /** Last LiveKit check (throttle). */
  checkedAt: string | null;
  connectedAt: string | null;
}
export interface CallRecording {
  egressId: string;
  key: string;
  status: "recording" | "done" | "failed" | "deleted";
  startedAt: string;
  endedAt: string | null;
  /** Deleted after this (cleared while the call is reported and not checked). */
  deleteAfter: string;
}

export interface ConsultIntake { name: string; dob: string; birthTime: string; birthPlace: string; gender: string }

export interface ConsultSession {
  id: string;
  sessionNumber: string;
  requestId?: string;
  channel: ConsultChannel;
  status: ConsultStatus;
  customerId: string;
  customer: { name: string };
  astrologerId: string;
  astrologer: { name: string; photo: string | null; slug: string };
  intake: ConsultIntake | null;
  question: string;
  /** ₹ per minute, locked when the request is made. */
  rate: number;
  commissionPct: number;
  freeMinutes: number;
  /** First-chat offer: % of the normal earning the platform pays the astrologer per free minute. */
  freePayPct?: number;
  openAstro: string | null;
  openCustomer: string | null;
  requestedAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  firstReplyAt: string | null;
  billFrom: string | null;
  endedAt: string | null;
  endReason: EndReason | null;
  lastSeen: { customer?: string; astrologer?: string };
  typing: { customer?: string; astrologer?: string };
  read: { customer?: number; astrologer?: number };
  msgSeq: number;
  /** Minute slots consumed (free + paid). */
  minutesCharged: number;
  freeUsed: number;
  chargedPaise: number;
  refundedPaise: number;
  earningPaise: number;
  platformPaise: number;
  lowBalance: boolean;
  rating: {
    stars: number; text: string; at: string; status: "pending" | "approved" | "rejected";
    /** The astrologer's public answer under the review. */
    reply?: { text: string; at: string } | null;
    /** The astrologer asked support to check this review. */
    report?: { reason: string; at: string } | null;
  } | null;
  /** Tips after the chat (100% to the astrologer). */
  tipPaise?: number;
  tips?: { requestId: string; amountPaise: number; at: string }[];
  reports: { by: ConsultRole; reason: string; at: string }[];
  /** Calls only: total time both were not connected after the meter started. */
  pausedMs?: number;
  media?: CallMedia | null;
  recording?: CallRecording | null;
  /** Booked appointments: the booking, the minutes already paid with it, and whether to go on per minute after them. */
  appointmentId?: string | null;
  prepaidMinutes?: number;
  extend?: boolean;
  /** Unused booked minutes given back when the session ended on the astrologer's side. */
  prepaidUnusedRefundPaise?: number;
  version: number;
}

export interface ConsultMessage { id: string; seq: number; from: ConsultRole | "system"; text: string; masked: boolean; at: string; clientId?: string; card?: ConsultCard }

/**
 * A rich card inside a message. `text` on the message stays a plain fallback
 * ("Suggested: Yellow Sapphire") for older app versions.
 */
export interface ConsultCard {
  type: "remedy";
  /** Suggestion id. */
  id: string;
  kind: "product" | "pooja";
  itemId: string;
  slug: string;
  name: string;
  image: string;
  /** ₹ when it was suggested. */
  price: number;
  mrp: number | null;
  note: string;
}
