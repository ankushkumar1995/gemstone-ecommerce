import type { Metadata } from "next";
import { LegalDoc, type LegalSection } from "@/components/legal/legal-doc";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy | AstroUnkle",
  description: "What AstroUnkle collects, why, who it is shared with, how long it is kept and how to delete your account.",
  alternates: { canonical: LEGAL.paths.privacy },
};

const sections: LegalSection[] = [
  {
    id: "who",
    title: "Who we are",
    body: [
      `${LEGAL.company} ("AstroUnkle", "we") runs the AstroUnkle app and the website ${LEGAL.website}. This policy covers both. We are the data fiduciary for your personal data under the Digital Personal Data Protection Act, 2023.`,
    ],
  },
  {
    id: "collect",
    title: "What we collect",
    body: [
      "• Account: mobile number (to sign in with a one-time code), name, and email if you add one.",
      "• Birth details: date, time and place of birth for you and for any family profiles you add. These are needed for kundli, daily rashifal, matching and readings.",
      "• Consultations: chat messages with astrologers, and for voice and video calls the call itself. Voice and video calls may be recorded as sound only for quality and dispute handling.",
      "• Photos you choose for palm reading or face reading. They are sent for analysis and are not kept after the reading is made.",
      "• Text you type into AI features (questions, dream descriptions) and the answers.",
      "• Live sessions: comments, likes, gifts and questions you send in a live.",
      "• Payments: amount, status and transaction ids. Card, UPI and bank details are entered with our payment partner Razorpay and never reach our servers.",
      "• Orders: shipping address and contact for physical products and pooja prasad.",
      "• Device: a notification token, app version, device model and a random device id, used for sign-in safety, notifications and fixing crashes.",
      "We do not use your precise GPS location, contacts, call log or SMS inbox.",
    ],
  },
  {
    id: "use",
    title: "How we use it",
    body: [
      "• To sign you in and keep your account safe (fraud and abuse checks, rate limits).",
      "• To give the services you ask for: consultations, readings, reports, orders, pooja bookings and appointments.",
      "• To run your wallet, bill consultations per minute and give refunds.",
      "• To send notifications you have allowed (consultation updates, reminders, daily rashifal). You can turn each group off in the app.",
      "• To moderate live sessions and act on reports.",
      "• To meet legal duties such as tax invoices and responding to lawful requests.",
      "We do not sell your personal data and we do not show third-party advertising.",
    ],
  },
  {
    id: "ai",
    title: "AI features",
    body: [
      "Ask AstroUnkle, daily rashifal wording, dream meaning, palm reading and face reading use Google Gemini. The text or photo you submit and the chart details needed for the answer are sent to Google for processing under its API terms, which do not allow Google to use this data to train its models for paid API use.",
      "AI answers are for guidance and entertainment. They can be wrong. They are not medical, legal, financial or psychological advice. Every AI answer has a Report button; reported answers are reviewed by our team.",
    ],
  },
  {
    id: "share",
    title: "Who we share it with",
    body: [
      "• Astrologers you consult see your name, the birth details you share and the conversation. They are bound by our partner agreement to keep it private and not contact you outside AstroUnkle.",
      "• Service providers who process data for us: Razorpay (payments), Google (Gemini AI, Firebase Cloud Messaging), Expo (notification delivery), LiveKit (live video and calls), Amazon Web Services (storage and hosting), Vercel (hosting), MongoDB Atlas (database), MSG91 (SMS codes) and our email provider.",
      "• Authorities, when the law requires it.",
      "Some providers store data outside India. They are bound by contract to protect it.",
    ],
  },
  {
    id: "keep",
    title: "How long we keep it",
    body: [
      "• Account and birth details: until you delete your account.",
      "• Call recordings: deleted automatically after 30 days, unless a complaint about that call is open.",
      "• Sign-in codes: deleted within 2 hours.",
      "• Orders, invoices, payments and wallet records: kept for 8 years as required by Indian tax and company law, without your name once the account is deleted.",
    ],
  },
  {
    id: "delete",
    title: "Deleting your account",
    body: [
      `In the app open Settings, then Delete account. On the website go to ${LEGAL.website}${LEGAL.paths.deleteAccount}. Deletion happens straight away.`,
      "Deleted: your profile, phone number, email, addresses, birth profiles, saved readings, dream diary, follows, reminders and notification settings. Your name is removed from chats, reviews and live comments.",
      "Kept without your name: orders, invoices, payments and wallet history (legal duty, see above). Any wallet balance left is lost, so use it first.",
    ],
  },
  {
    id: "rights",
    title: "Your rights",
    body: [
      "You can ask to see, correct or delete your data, withdraw consent, and nominate a person to act for you. Most of this can be done in the app. For anything else write to us at the address below. We reply within 30 days.",
    ],
  },
  {
    id: "children",
    title: "Age",
    body: ["AstroUnkle is for people aged 18 and over. We do not knowingly collect data from children. If you believe a child has an account, write to us and we will delete it."],
  },
  {
    id: "security",
    title: "Security",
    body: ["Data is encrypted in transit. Codes and passwords are stored only as hashes. Access inside our team is limited to people who need it and is logged."],
  },
  {
    id: "changes",
    title: "Changes",
    body: ["If we change this policy we will update the date above and tell you in the app before an important change applies."],
  },
  {
    id: "contact",
    title: "Contact and Grievance Officer",
    body: [
      `Privacy questions: ${LEGAL.privacyEmail}`,
      `${LEGAL.grievanceOfficer}: ${LEGAL.grievanceEmail}. We acknowledge a complaint within 24 hours and resolve it within 15 days. If you are not satisfied you may approach the Data Protection Board of India.`,
    ],
  },
];

export default function PrivacyPolicyPage() {
  return (
    <LegalDoc
      title="Privacy Policy"
      intro="This policy explains what personal data AstroUnkle collects, why we need it, who sees it, how long we keep it and how you can delete it."
      sections={sections}
    />
  );
}
