/**
 * Partner (astrologer) panel API client. Transparently refreshes the 15-minute
 * access token once on a 401, then retries; concurrent 401s share one refresh.
 * Type-only imports from server modules keep this safe for client bundles.
 */

import type { AppointmentPrefs, AppointmentView } from "@/modules/appointments/appointment.service";
import type { AppointmentSettings, FollowUpSettings, PartnerReferralSettings } from "@/modules/astro-settings/astro-settings";
import type { PartnerReferralView } from "@/modules/partner-referrals/referral.service";
import type { MonthSummary, Statement, TaxProfile } from "@/modules/partner-statements/statement.service";
import type { Consents, DeletionView, PrivacyState } from "@/modules/partner-privacy/privacy.service";
import type { FollowUpPrefs, PartnerFollowUpView } from "@/modules/follow-ups/follow-up.service";
import type { HealthItemView, PartnerHealth } from "@/modules/partner-health/health.service";
import type { ApiResponse } from "@/core/http";
import type { SelfAstrologer, PublicAstrologer, PublicListFilter } from "@/modules/astrologers/astrologer.types";
import type { AstroIdentity } from "@/modules/astrologer-auth/astrologer-auth.service";
import type { OtpSendResult, PartnerAcceptanceView, PartnerAgreementState, SignedCopy } from "@/modules/agreements/agreement.types";
import type { Announcement, PartnerNotification } from "@/modules/partner-notices/notice.types";
import type { AstroReviewView, SessionView } from "@/modules/consultations/consult.service";
import type { ConsultMessage } from "@/modules/consultations/consult.types";

import type { LiveView } from "@/modules/live/live.service";
import type { LiveReport } from "@/modules/live/live.report";
import type { LiveTemplates } from "@/modules/live/live.templates";
import type { EarningsBalance, LedgerEntry, Payout } from "@/modules/earnings/earnings.types";
import type { WaitEntryView } from "@/modules/consultations/consult.waitlist";
import type { LiveEvent, LiveQueueItem } from "@/modules/live/live.types";
import type { RemedyCatalogItem, RemedyKind, RemedyRules, RemedySale, RemedyStats, RemedySuggestion } from "@/modules/remedies/remedy.types";
import type { Kpi, KpiKey, PartnerCustomerDetail, PartnerCustomerRow, PartnerDashboard, PartnerPerformance } from "@/modules/partner-insights/partner-insights.service";

export type { SessionView, ConsultMessage };

export type Res<T> = { ok: true; data: T } | { ok: false; message: string; status: number; details?: unknown };

let refreshing: Promise<boolean> | null = null;
function refreshOnce(): Promise<boolean> {
  refreshing ??= fetch("/api/v1/astrologer-auth/refresh", { method: "POST" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  return refreshing;
}

async function request<T>(url: string, init?: RequestInit, retried = false): Promise<Res<T>> {
  try {
    const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
    const res = await fetch(url, { ...init, headers: isForm ? init?.headers : { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    if (res.status === 401 && !retried && !url.includes("/astrologer-auth/")) {
      if (await refreshOnce()) return request<T>(url, init, true);
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/astrologer/login")) {
        window.location.href = `/astrologer/login?from=${encodeURIComponent(window.location.pathname)}`;
      }
    }
    const body = (await res.json().catch(() => null)) as ApiResponse<T> | null;
    if (body?.success) return { ok: true, data: body.data };
    return { ok: false, status: res.status, message: body && !body.success ? body.error.message : "Something went wrong", details: body && !body.success ? body.error.details : undefined };
  } catch {
    return { ok: false, status: 0, message: "Network error. Check your connection." };
  }
}

const json = (method: string, data?: unknown): RequestInit => ({ method, body: data === undefined ? undefined : JSON.stringify(data) });

export type { AstroReviewView };
export const partnerApi = {
  appointments: {
    list: (scope: "upcoming" | "past", before?: string) =>
      request<{ items: AppointmentView[]; nextBefore: string | null; summary: { upcoming: number; completed: number; noShow: number; cancelled: number; earned: number } }>(`/api/v1/astrologer/appointments?scope=${scope}${before ? `&before=${encodeURIComponent(before)}` : ""}`),
    get: (id: string) => request<{ appointment: AppointmentView }>(`/api/v1/astrologer/appointments/${encodeURIComponent(id)}`),
    join: (id: string) => request<{ appointment: AppointmentView }>(`/api/v1/astrologer/appointments/${encodeURIComponent(id)}`, json("POST", { action: "join" })),
    cancel: (id: string, reason: string) => request<{ appointment: AppointmentView }>(`/api/v1/astrologer/appointments/${encodeURIComponent(id)}`, json("POST", { action: "cancel", reason })),
    note: (id: string, note: string) => request<{ ok: true }>(`/api/v1/astrologer/appointments/${encodeURIComponent(id)}`, json("POST", { action: "note", note })),
    prefs: () => request<{ prefs: AppointmentPrefs; platform: AppointmentSettings; callsOn: { call: boolean; video: boolean } }>("/api/v1/astrologer/appointments/prefs"),
    savePrefs: (p: Partial<Omit<AppointmentPrefs, "channels">> & { channels?: Partial<AppointmentPrefs["channels"]> }) => request<{ prefs: AppointmentPrefs }>("/api/v1/astrologer/appointments/prefs", json("PUT", p)),
  },
  reviews: {
    list: (filter: "all" | "unanswered" | "low", before?: string) =>
      request<{ reviews: AstroReviewView[]; nextBefore: string | null; summary: { avg: number; count: number; unanswered: number } }>(`/api/v1/astrologer/reviews?filter=${filter}${before ? `&before=${encodeURIComponent(before)}` : ""}`),
    reply: (id: string, text: string) => request<{ review: AstroReviewView }>(`/api/v1/astrologer/reviews/${encodeURIComponent(id)}`, json("POST", { action: "reply", text })),
    report: (id: string, reason: string) => request<{ review: AstroReviewView }>(`/api/v1/astrologer/reviews/${encodeURIComponent(id)}`, json("POST", { action: "report", reason })),
  },
  auth: {
    apply: (data: unknown) => request<{ id: string; status: string }>("/api/v1/astrologer-auth/apply", json("POST", data)),
    login: (email: string, password: string) => request<{ astrologer: AstroIdentity }>("/api/v1/astrologer-auth/login", json("POST", { email, password })),
    logout: (all = false) => request<{ ok: true }>(`/api/v1/astrologer-auth/logout${all ? "?all=1" : ""}`, json("POST")),
    changePassword: (currentPassword: string, newPassword: string) => request<{ ok: true }>("/api/v1/astrologer-auth/change-password", json("POST", { currentPassword, newPassword })),
    forgot: (email: string) => request<{ sent: true; devToken?: string }>("/api/v1/astrologer-auth/forgot-password", json("POST", { email })),
    reset: (token: string, newPassword: string) => request<{ id: string }>("/api/v1/astrologer-auth/reset-password", json("POST", { token, newPassword })),
  },
  me: () => request<SelfAstrologer>("/api/v1/astrologer/me"),
  updateProfile: (data: unknown) => request<SelfAstrologer>("/api/v1/astrologer/profile", json("PATCH", data)),
  presence: (action: "online" | "offline" | "heartbeat", channels?: Partial<Record<"chat" | "call" | "video", boolean>>) =>
    request<SelfAstrologer>("/api/v1/astrologer/presence", json("POST", { action, channels })),
  setStatus: (status: "under_review" | "deactivated", reason?: string) => request<SelfAstrologer>("/api/v1/astrologer/status", json("POST", { status, reason })),
  submitKyc: (data: { type: string; number?: string; fileKey?: string; fileName?: string }) => request<SelfAstrologer>("/api/v1/astrologer/kyc", json("POST", data)),
  uploadKyc: (type: string, file: File) => {
    const fd = new FormData();
    fd.set("type", type);
    fd.set("file", file);
    return request<{ fileKey: string; fileName: string }>("/api/v1/astrologer/kyc/upload", { method: "POST", body: fd });
  },
  uploadPhoto: (file: File) => {
    const fd = new FormData();
    fd.set("file", file);
    return request<{ url: string }>("/api/v1/astrologer/photo", { method: "POST", body: fd });
  },
  setPayoutAccount: (data: unknown) => request<SelfAstrologer>("/api/v1/astrologer/payout-account", json("PUT", data)),
  notices: {
    list: (before?: string, unreadOnly = false) => {
      const p = new URLSearchParams();
      if (before) p.set("before", before);
      if (unreadOnly) p.set("unread", "1");
      return request<{ items: PartnerNotification[]; unread: number; nextBefore: string | null }>(`/api/v1/astrologer/notifications?${p.toString()}`);
    },
    count: () => request<{ unread: number }>("/api/v1/astrologer/notifications/count"),
    markRead: (ids: string[] | "all") => request<{ updated: number; unread: number }>("/api/v1/astrologer/notifications", json("POST", ids === "all" ? { all: true } : { ids })),
    announcements: () => request<Announcement[]>("/api/v1/astrologer/announcements"),
  },
  agreement: {
    state: () => request<PartnerAgreementState>("/api/v1/astrologer/agreement"),
    sendOtp: (data: SignInput) => request<OtpSendResult>("/api/v1/astrologer/agreement/otp", json("POST", data)),
    sign: (data: SignInput & { challengeId: string; code: string; secondsOnPage: number }) =>
      request<PartnerAcceptanceView>("/api/v1/astrologer/agreement/sign", json("POST", data)),
    copy: (id: string) => request<SignedCopy>(`/api/v1/astrologer/agreement/acceptances/${encodeURIComponent(id)}`),
  },
  consult: {
    /** Long-poll: answers at once when `sig` differs, else after ~20 s. */
    inbox: (sig: string, wait: boolean, signal?: AbortSignal) =>
      request<ConsultInbox>(`/api/v1/astrologer/consult/inbox?sig=${encodeURIComponent(sig)}${wait ? "&wait=1" : ""}`, { signal }),
    history: () => request<{ sessions: SessionView[] }>("/api/v1/astrologer/consult/history"),
    events: (id: string, after: number, v: number, wait: boolean, signal?: AbortSignal) =>
      request<{ session: SessionView; messages: ConsultMessage[] }>(`/api/v1/consult/sessions/${encodeURIComponent(id)}?after=${after}&v=${v}${wait ? "&wait=1" : ""}`, { signal }),
    act: <T = { session: SessionView }>(id: string, action: "accept" | "decline" | "end" | "typing" | "read" | "messages" | "report" | "block" | "call", body?: unknown) =>
      request<T>(`/api/v1/consult/sessions/${encodeURIComponent(id)}/${action}`, json("POST", body ?? {})),
  },
  earnings: {
    get: (cursor?: string, type?: string) => {
      const p = new URLSearchParams();
      if (cursor) p.set("cursor", cursor);
      if (type) p.set("type", type);
      return request<{ balance: EarningsBalance; entries: LedgerEntry[]; nextCursor: string | null; rules: EarningsRules; tds: TdsYear[] }>(`/api/v1/astrologer/earnings?${p.toString()}`);
    },
    payouts: () => request<{ payouts: Payout[]; balance: EarningsBalance; rules: EarningsRules }>("/api/v1/astrologer/payouts"),
    requestPayout: (requestId: string, amountPaise?: number) => request<{ payout: Payout }>("/api/v1/astrologer/payouts", json("POST", { requestId, amountPaise })),
    cancelPayout: (id: string) => request<{ payout: Payout }>(`/api/v1/astrologer/payouts/${encodeURIComponent(id)}/cancel`, json("POST")),
  },
  waitlist: {
    get: () => request<WaitlistState>("/api/v1/astrologer/consult/waitlist"),
    act: (body: { action: "open" | "close" } | { action: "remove"; id: string }) => request<WaitlistState>("/api/v1/astrologer/consult/waitlist", json("POST", body)),
  },
  live: {
    mine: () => request<{ current: LiveView | null; scheduled: LiveView[]; past: LiveView[] }>("/api/v1/astrologer/live"),
    create: (data: { title: string; topic?: string; tags?: string[]; scheduledAt?: string | null }) => request<{ live: LiveView }>("/api/v1/astrologer/live", json("POST", data)),
    events: (id: string, after: number, v: number, wait: boolean, signal?: AbortSignal) =>
      request<{ live: LiveView; events: LiveEvent[]; queue: LiveQueueItem[] | null }>(`/api/v1/live/${encodeURIComponent(id)}?after=${after}&v=${v}${wait ? "&wait=1" : ""}`, { signal }),
    act: <T = { live: LiveView }>(id: string, action: "start" | "cancel" | "end" | "pin" | "hide" | "mute" | "block" | "settings" | "answer" | "done" | "skip" | "comment" | "video-token" | "video-on" | "video-off" | "coach", body?: unknown) =>
      request<T>(`/api/v1/live/${encodeURIComponent(id)}/${action}`, json("POST", body ?? {})),
  },
  liveTools: {
    report: (id: string) => request<{ report: LiveReport }>(`/api/v1/astrologer/live/${encodeURIComponent(id)}/report`),
    templates: () => request<{ templates: LiveTemplates }>("/api/v1/astrologer/live/templates"),
    saveTemplates: (data: { quickReplies?: string[] | null; askTemplates?: string[] | null }) => request<{ templates: LiveTemplates }>("/api/v1/astrologer/live/templates", json("PUT", data)),
  },
  remedies: {
    summary: (status?: string, before?: string) => {
      const p = new URLSearchParams();
      if (status) p.set("status", status);
      if (before) p.set("before", before);
      return request<RemedyPartnerView>(`/api/v1/astrologer/remedies?${p.toString()}`);
    },
    forSession: (sessionId: string) => request<{ rules: RemedyRules; suggestions: RemedySuggestion[] }>(`/api/v1/astrologer/remedies?sessionId=${encodeURIComponent(sessionId)}`),
    catalog: (q: string, kind?: RemedyKind) => request<{ rules: RemedyRules; items: RemedyCatalogItem[] }>(`/api/v1/astrologer/remedies/catalog?q=${encodeURIComponent(q)}${kind ? `&kind=${kind}` : ""}`),
    suggest: (sessionId: string, body: { kind: RemedyKind; itemId: string; note?: string; clientId: string }) =>
      request<{ suggestion: RemedySuggestion; message: ConsultMessage }>(`/api/v1/consult/sessions/${encodeURIComponent(sessionId)}/suggest`, json("POST", body)),
  },
  blocks: {
    list: (cursor?: string) => request<{ total: number; items: BlockRow[]; nextCursor: string | null }>(`/api/v1/astrologer/blocks${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`),
    unblock: (id: string) => request<{ ok: true }>(`/api/v1/astrologer/blocks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  insights: {
    dashboard: () => request<PartnerDashboard>("/api/v1/astrologer/insights/dashboard"),
    performance: () => request<PartnerPerformance>("/api/v1/astrologer/insights/performance"),
  },
  statements: {
    list: () => request<{ months: MonthSummary[]; mode: "tax_invoice" | "statement"; profile: TaxProfile }>("/api/v1/astrologer/statements"),
    get: (month: string) => request<Statement>(`/api/v1/astrologer/statements/${encodeURIComponent(month)}`),
    saveProfile: (p: Omit<TaxProfile, "updatedAt">) => request<TaxProfile>("/api/v1/astrologer/tax-profile", json("PUT", p)),
  },
  privacy: {
    state: () => request<PrivacyState>("/api/v1/astrologer/privacy"),
    setConsents: (p: { marketing?: boolean; whatsapp?: boolean; research?: boolean }) => request<Consents>("/api/v1/astrologer/privacy", json("PATCH", p)),
    deletion: () => request<{ deletion: DeletionView | null }>("/api/v1/astrologer/privacy/deletion"),
    requestDeletion: (b: { password: string; confirm: string; reason: string; note?: string }) => request<DeletionView>("/api/v1/astrologer/privacy/deletion", json("POST", b)),
    cancelDeletion: () => request<{ ok: true; reviewNeeded: boolean }>("/api/v1/astrologer/privacy/deletion", { method: "DELETE" }),
    exportUrl: (kind: "quick" | "full") => `/api/v1/astrologer/privacy/export?kind=${kind}`,
  },
  referral: {
    get: () => request<{ enabled: boolean; code: string | null; rules: PartnerReferralSettings; items: PartnerReferralView[]; stats: { invited: number; inProgress: number; earnedPaise: number; possiblePaise: number } }>("/api/v1/astrologer/referral"),
  },
  health: {
    get: () => request<PartnerHealth>("/api/v1/astrologer/health"),
    appeal: (id: string, text: string) => request<{ item: HealthItemView }>(`/api/v1/astrologer/health/${encodeURIComponent(id)}`, json("POST", { text })),
  },
  followUps: {
    list: (tab: "pending" | "done" | "expired", before?: string) =>
      request<{ items: PartnerFollowUpView[]; nextBefore: string | null; counts: { pending: number; answered: number; expired: number; needsSession: number }; ratePct: number | null }>(`/api/v1/astrologer/follow-ups?tab=${tab}${before ? `&before=${encodeURIComponent(before)}` : ""}`),
    reply: (id: string, text: string) => request<{ followUp: PartnerFollowUpView }>(`/api/v1/astrologer/follow-ups/${encodeURIComponent(id)}`, json("POST", { text })),
    needsSession: (id: string) => request<{ followUp: PartnerFollowUpView }>(`/api/v1/astrologer/follow-ups/${encodeURIComponent(id)}`, json("POST", { needsSession: true })),
    prefs: () => request<{ prefs: FollowUpPrefs; rules: FollowUpSettings }>("/api/v1/astrologer/follow-ups/prefs"),
    savePrefs: (p: Partial<FollowUpPrefs>) => request<{ prefs: FollowUpPrefs; rules: FollowUpSettings }>("/api/v1/astrologer/follow-ups/prefs", json("PATCH", p)),
  },
  customers: {
    list: () => request<{ rows: PartnerCustomerRow[]; tags: string[]; stats: { customers: number; repeatPct: number; avgSpendPaise: number; earnedPaise: number } }>("/api/v1/astrologer/customers"),
    get: (key: string) => request<PartnerCustomerDetail>(`/api/v1/astrologer/customers/${encodeURIComponent(key)}`),
    save: (key: string, data: { note?: string; tags?: string[] }) => request<{ note: string; tags: string[] }>(`/api/v1/astrologer/customers/${encodeURIComponent(key)}`, json("PATCH", data)),
    block: (key: string, reason = "") => request<{ ok: true }>(`/api/v1/astrologer/customers/${encodeURIComponent(key)}`, json("POST", { action: "block", reason })),
    forSession: (sessionId: string) => request<{ key: string; name: string; note: string; tags: string[]; sessionsBefore: number }>(`/api/v1/astrologer/customers?session=${encodeURIComponent(sessionId)}`),
  },
  request,
};
export type { PartnerDashboard, PartnerPerformance, PartnerCustomerRow, PartnerCustomerDetail, Kpi, KpiKey, PartnerFollowUpView, FollowUpPrefs, FollowUpSettings, HealthItemView, PartnerHealth, PartnerReferralView, PartnerReferralSettings, MonthSummary, Statement, TaxProfile, Consents, DeletionView, PrivacyState };

export type ConsultInbox = { requests: SessionView[]; active: SessionView | null; live: { id: string; title: string; startedAt: string | null } | null; waiting: number; sig: string };
export type EarningsRules = { holdDays: number; minPayoutPaise: number; cycle: string; cycleWeekday: number; autoCreate: boolean; maxPerRequestPaise: number; tds: { enabled: boolean; ratePct: number; noPanRatePct: number }; requireVerifiedAccount: boolean; commissionPct: number };
export type TdsYear = { fy: string; payouts: number; grossPaise: number; tdsPaise: number };
export type WaitlistState = { open: boolean; entries: WaitEntryView[]; enabled: boolean; maxSize: number };
export type { EarningsBalance, LedgerEntry, Payout, WaitEntryView };

export type { LiveView, LiveEvent, LiveQueueItem };
export type { LiveReport, LiveTemplates };
export type BlockRow = { id: string; name: string; via: string; reason: string; at: string };
export type RemedyPartnerView = { rules: RemedyRules; stats: RemedyStats; items: RemedySale[]; nextBefore: string | null; recent: RemedySuggestion[] };
export type { RemedyCatalogItem, RemedyKind, RemedyRules, RemedySale, RemedyStats, RemedySuggestion };

type SignInput = { agreementId: string; contentHash: string; typedName: string; keyPoints: string[]; scrolledToEnd: true };

/** Public directory client (storefront + reused by the mobile app contract). */
export const directoryApi = {
  list: (f: PublicListFilter = {}) => {
    const p = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v !== undefined && v !== "" && v !== false) p.set(k, v === true ? "1" : String(v)); });
    return request<{ items: PublicAstrologer[]; total: number; page: number; pageSize: number; onlineCount: number }>(`/api/v1/astrologers?${p.toString()}`);
  },
  get: (slug: string) => request<PublicAstrologer>(`/api/v1/astrologers/${encodeURIComponent(slug)}`),
};
