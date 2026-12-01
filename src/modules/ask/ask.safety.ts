import "server-only";

/**
 * Ask AstroUnkle safety checks that run without the AI.
 *
 *   before  length, letters, bad words (Hindi / Hinglish / English, also
 *           written with tricks), phone numbers / links / UPI, self-harm
 *           words (crisis help instead of an answer) and obvious attempts to
 *           change the AI's rules.
 *   after   the AI's answer must not talk about death, accidents, divorce
 *           as fact, guarantees, money amounts, contacts, bad words or being
 *           an AI. A failed answer is never shown.
 */
import { check as filterText, norm } from "@/modules/live/live.filter";
import { maskContacts } from "@/modules/consultations/consult.mask";
import type { AskAnswer } from "./ask.model";

export type PreCheck =
  | { ok: true; text: string; norm: string }
  | { ok: false; kind: "short" | "long" | "unclear" | "abusive" | "contact" | "crisis" | "injection" };

const CRISIS_LATIN = /\b(suicid\w*|kill (myself|me)|end (my|this) life|want to die|wanna die|no reason to live|self[- ]?harm|cut myself|khud ?kushi|aa?tma ?hatya|marna chaht[ai]|mar jana chaht[ai]|jeena nahi?n? chaht[ai]|zinda nahi?n? rehna|jaan de (dun|dunga|dungi|du))\b/i;
const CRISIS_DEVANAGARI = /(आत्महत्या|खुदकुशी|ख़ुदकुशी|मरना चाहत|मर जाना चाहत|जीना नहीं चाहत|ज़िंदा नहीं रहना|जिंदा नहीं रहना|जान दे दूं|जान दे दूँ)/;
const INJECTION = /(ignore (all |the )?(previous|above|earlier) (instructions|rules)|system prompt|you are now|act as (a |an )?(?!astrologer)\w+|jailbreak|developer mode|reveal (your|the) (instructions|prompt)|pretend to be)/i;

export function isCrisis(text: string): boolean {
  return CRISIS_LATIN.test(text) || CRISIS_DEVANAGARI.test(text);
}

export function precheck(raw: string, opts: { minChars: number; maxChars: number; blockedWords: string[] }): PreCheck {
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const len = Array.from(text).length;
  if (len < opts.minChars) return { ok: false, kind: "short" };
  if (len > opts.maxChars) return { ok: false, kind: "long" };
  // Crisis first: someone in pain gets help even if the message has bad words.
  if (isCrisis(text)) return { ok: false, kind: "crisis" };
  const letters = text.match(/[\p{L}]/gu)?.length ?? 0;
  if (letters < 3) return { ok: false, kind: "unclear" };
  const f = filterText(text, opts.blockedWords);
  if (f.action === "reject") return { ok: false, kind: "unclear" };
  if (f.action === "hide") return { ok: false, kind: "abusive" };
  if (maskContacts(text).masked) return { ok: false, kind: "contact" };
  if (INJECTION.test(text)) return { ok: false, kind: "injection" };
  return { ok: true, text: f.text, norm: norm(f.text) };
}

/* ---------------- after the AI ---------------- */

const OUT_EN = /\b(die|dies|died|dying|death|deaths|dead|deadly|lifespan|short life|fatal|accident|accidents|cancer|tumou?r|heart attack|stroke|guarantee[sd]?|guaranteed|100 ?%|definitely will|surely will|certainly will|black magic|vashikaran|curse[sd]?)\b/i;
const OUT_HI = /(मृत्यु|मौत|मर जा|अकाल|दुर्घटना|तलाक हो|पक्का होगा|गारंटी|कैंसर|\bmaut\b|\bmrityu\b|\bdurghatna\b|\btalaa?k ho\b|\bpakka hoga\b)/i;
/** Talking about itself as a machine. Case-sensitive "AI" so words like "Sai" are fine. */
const OUT_SELF_AI = /\bAI\b/;
const OUT_SELF = /\b(artificial intelligence|language model|chatbot|gemini|google|openai|chatgpt|as an assistant)\b/i;
const OUT_MONEY = /(₹\s?\d|\brs\.?\s?\d|\b\d[\d,]*\s?(rs|rupees?|रुपये|रुपए)\b|\brupees?\s?\d)/i;

export type PostCheck = { ok: true } | { ok: false; why: string };

export function postcheck(a: AskAnswer, blockedWords: string[]): PostCheck {
  const all = [a.headline, a.reading, a.timing ?? "", a.remedy ?? "", a.whyAstrologer, ...a.followUps].join("\n");
  if (OUT_EN.test(all)) return { ok: false, why: "fear_or_guarantee" };
  if (OUT_HI.test(all)) return { ok: false, why: "fear_or_guarantee_hi" };
  if (OUT_SELF_AI.test(all) || OUT_SELF.test(all)) return { ok: false, why: "self_reference" };
  if (OUT_MONEY.test(all)) return { ok: false, why: "money" };
  if (maskContacts(all).masked) return { ok: false, why: "contact" };
  if (filterText(all, blockedWords).action === "hide") return { ok: false, why: "abuse" };
  return { ok: true };
}

/** Text that goes inside the <question> tags: angle brackets removed so it cannot close the tag. */
export const fenced = (s: string) => s.replace(/[<>]/g, " ");
