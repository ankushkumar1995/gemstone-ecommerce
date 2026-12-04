import "server-only";
/**
 * Shared checks for review and reply text (products and astrologers):
 * bad words (Hindi / Hinglish / English, also written with tricks) are
 * refused, phone numbers / emails / links / UPI IDs are hidden.
 */
import { check as filterText } from "@/modules/live/live.filter";
import { maskContacts } from "@/modules/consultations/consult.mask";

export type TextCheck = { ok: true; text: string; masked: boolean } | { ok: false; message: string };

export function checkReviewText(raw: string, extraWords: string[] = []): TextCheck {
  const text = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { ok: true, text: "", masked: false };
  const f = filterText(text, extraWords);
  if (f.action === "hide") return { ok: false, message: "Please write it without bad words." };
  const m = maskContacts(text);
  return { ok: true, text: m.text, masked: m.masked };
}

/** "Rahul Sharma" → "Rahul S." (never the full name, phone or email). */
export function publicName(name: string | null | undefined): string {
  const parts = String(name ?? "").replace(/[^\p{L}\s.'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "AstroUnkle customer";
  const first = parts[0].slice(0, 20);
  const last = parts.length > 1 ? ` ${parts[parts.length - 1][0].toUpperCase()}.` : "";
  return `${first[0].toUpperCase()}${first.slice(1)}${last}`;
}
