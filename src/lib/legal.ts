/**
 * Legal details used on the privacy, terms, refund and delete-account pages
 * (and linked from the app). Stable public URLs: the Play Store listing and
 * the app point at these paths, so do not rename them.
 */
import { BRAND } from "@/lib/brand";

export const LEGAL = {
  /** Registered company name as on the Play developer account. */
  company: BRAND.legalName,
  website: "https://www.astrounkle.com",
  supportEmail: BRAND.supportEmail,
  privacyEmail: BRAND.supportEmail,
  /** Grievance Officer (IT Rules 2021 / DPDP Act 2023). */
  grievanceOfficer: "Grievance Officer",
  grievanceEmail: BRAND.supportEmail,
  updated: "6 November 2026",
  paths: {
    privacy: "/privacy-policy",
    terms: "/terms",
    refunds: "/refund-policy",
    community: "/terms#community",
    deleteAccount: "/delete-account",
  },
} as const;
