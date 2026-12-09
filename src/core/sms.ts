import "server-only";

/**
 * Transactional SMS (OTPs). Provider-agnostic: callers use `sendSms` and never
 * know which gateway is behind it. Never throws.
 *
 * Provider: SMS_PROVIDER=msg91 (Flow API). With no provider set:
 *  • `sendSms` returns { delivered: false, reason: "not_configured" } and logs
 *    a masked line (never the message body, it may hold an OTP)
 *  • callers decide the fallback (agreement OTP: dev shows the code on screen,
 *    production falls back to email)
 *
 * To go live: set SMS_PROVIDER (+ SMS_API_KEY, SMS_SENDER_ID and the DLT
 * approved SMS_OTP_TEMPLATE_ID) and add the provider's HTTP call below.
 */

import { env } from "@/core/config/env";
import { logger } from "@/core/logger";

export interface SmsMessage {
  /** 10-digit Indian mobile (with or without +91). */
  to: string;
  text: string;
  /** DLT template id (required by Indian operators for OTP SMS). */
  templateId?: string;
  /** Values for the template variables (MSG91 Flow: ##OTP## → { OTP: "123456" }). */
  vars?: Record<string, string>;
}

/**
 * MSG91 Flow API with a DLT approved template made in MSG91 → SMS → Templates.
 * The template's variable name (default OTP) comes from SMS_OTP_VAR.
 * Docs: https://msg91.com/help/template/how-to-create-flow-id-to-send-sms-via-api
 */
async function sendViaMsg91(to: string, msg: SmsMessage): Promise<SmsResult> {
  const templateId = msg.templateId || env.SMS_OTP_TEMPLATE_ID;
  if (!templateId) {
    logger.error("msg91: no template id set");
    return { delivered: false, provider: "msg91", reason: "not_configured" };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch("https://control.msg91.com/api/v5/flow", {
      method: "POST",
      headers: { authkey: String(env.SMS_API_KEY), "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        template_id: templateId,
        short_url: "0",
        ...(env.SMS_SENDER_ID ? { sender: env.SMS_SENDER_ID } : {}),
        recipients: [{ mobiles: `91${to}`, ...(msg.vars ?? {}) }],
      }),
      signal: ctrl.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
    if (!res.ok || body.type !== "success") {
      // body.message never holds the OTP (it is a request id or an error text).
      logger.error("msg91 send failed", { status: res.status, to: maskPhone(to), message: String(body.message ?? "").slice(0, 200) });
      return { delivered: false, provider: "msg91", reason: "provider_error" };
    }
    return { delivered: true, provider: "msg91" };
  } finally {
    clearTimeout(timer);
  }
}

export interface SmsResult {
  delivered: boolean;
  provider: string | null;
  reason?: "not_configured" | "unsupported_provider" | "invalid_number" | "provider_error";
}

const normalize = (p: string) => p.replace(/[\s-]/g, "").replace(/^\+?91/, "").slice(-10);
export const maskPhone = (p: string) => {
  const n = normalize(p);
  return n.length >= 4 ? `••••••${n.slice(-4)}` : "your mobile";
};

/** True once a provider is configured (used to tell the UI which channel to expect). */
export function smsConfigured(): boolean {
  return Boolean(env.SMS_PROVIDER && env.SMS_API_KEY);
}

export async function sendSms(msg: SmsMessage): Promise<SmsResult> {
  const to = normalize(msg.to);
  if (!/^[6-9]\d{9}$/.test(to)) return { delivered: false, provider: null, reason: "invalid_number" };

  if (!smsConfigured()) {
    logger.info("sms not sent: no provider configured", { to: maskPhone(to) });
    return { delivered: false, provider: null, reason: "not_configured" };
  }

  const provider = String(env.SMS_PROVIDER).toLowerCase();
  try {
    switch (provider) {
      case "msg91": return await sendViaMsg91(to, msg);
      default:
        logger.error("sms provider not supported yet", { provider });
        return { delivered: false, provider, reason: "unsupported_provider" };
    }
  } catch (e) {
    logger.error("sms send failed", { provider, to: maskPhone(to), error: e instanceof Error ? e.message : String(e) });
    return { delivered: false, provider, reason: "provider_error" };
  }
}
