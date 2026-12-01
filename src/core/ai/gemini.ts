import "server-only";

/**
 * Google Gemini (REST, no SDK). Server-only: the key never reaches a browser or app.
 *   GEMINI_API_KEY  required to enable AI features
 *   GEMINI_MODEL    optional, default below (cheap, multimodal)
 * Use a paid-tier key in production: on the free tier Google may use the data
 * to improve its products.
 */
import { env } from "@/core/config/env";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const URL_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export const geminiConfigured = () => Boolean(env.GEMINI_API_KEY);

export class GeminiError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) { super(message); }
}

export interface GeminiImage { mimeType: string; base64: string }

/**
 * One request with an optional image; returns the model's text (JSON when
 * `json` is true). Times out after `timeoutMs`; 429 and 5xx are retryable.
 */
export async function geminiGenerate(opts: { system: string; prompt: string; image?: GeminiImage; json?: boolean; temperature?: number; timeoutMs?: number; maxOutputTokens?: number; /** Override GEMINI_MODEL for this call. */ model?: string; /** Thinking tokens (models that think). 0 = off. */ thinkingBudget?: number }): Promise<string> {
  if (!env.GEMINI_API_KEY) throw new GeminiError("AI is not set up", 503, false);
  const model = opts.model || env.GEMINI_MODEL || DEFAULT_MODEL;
  const parts: Record<string, unknown>[] = [];
  if (opts.image) parts.push({ inline_data: { mime_type: opts.image.mimeType, data: opts.image.base64 } });
  parts.push({ text: opts.prompt });
  const body = {
    system_instruction: { parts: [{ text: opts.system }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: opts.temperature ?? 0.4,
      maxOutputTokens: opts.maxOutputTokens ?? 2048,
      ...(opts.json ? { responseMimeType: "application/json" } : {}),
      ...(opts.thinkingBudget !== undefined ? { thinkingConfig: { thinkingBudget: opts.thinkingBudget } } : {}),
    },
  };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 45_000);
  let res: Response;
  try {
    res = await fetch(`${URL_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new GeminiError(e instanceof Error && e.name === "AbortError" ? "AI took too long" : "AI is not reachable", 504, true);
  } finally {
    clearTimeout(t);
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new GeminiError(`AI error ${res.status} (${model}): ${txt.slice(0, 200)}`, res.status, res.status === 429 || res.status >= 500);
  }
  const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
  if (j.promptFeedback?.blockReason) throw new GeminiError(`AI refused: ${j.promptFeedback.blockReason}`, 422, false);
  const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text.trim()) throw new GeminiError(`AI gave no answer (${j.candidates?.[0]?.finishReason ?? "unknown"})`, 502, true);
  return text;
}
