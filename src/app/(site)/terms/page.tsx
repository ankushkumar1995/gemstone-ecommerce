import type { Metadata } from "next";
import { LegalDoc, type LegalSection } from "@/components/legal/legal-doc";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of Use | AstroUnkle",
  description: "The rules for using AstroUnkle: eligibility, consultations, wallet, AI features, community guidelines and liability.",
  alternates: { canonical: LEGAL.paths.terms },
};

const sections: LegalSection[] = [
  {
    id: "accept",
    title: "Agreement",
    body: [`By using the AstroUnkle app or ${LEGAL.website} you agree to these terms and to our Privacy Policy. If you do not agree, please do not use the service.`],
  },
  {
    id: "eligibility",
    title: "Who can use AstroUnkle",
    body: ["You must be 18 or older and able to make a binding contract under Indian law. One person, one account. You are responsible for activity on your account."],
  },
  {
    id: "nature",
    title: "What astrology on AstroUnkle is",
    body: [
      "Astrology, palmistry, face reading, dream meaning and related services are traditional belief systems. Readings and remedies are for guidance and personal reflection. We do not promise any result.",
      "Nothing on AstroUnkle is medical, legal, financial or psychological advice. Do not stop treatment, take a financial decision or a legal step only because of a reading. If you are in distress, call Tele MANAS on 14416 or your local emergency number.",
    ],
  },
  {
    id: "astrologers",
    title: "Astrologers",
    body: ["Astrologers are independent professionals who agree to our partner agreement. We check their identity and review their work, but their opinions are their own. Never share bank details or pay an astrologer outside AstroUnkle."],
  },
  {
    id: "wallet",
    title: "Wallet and paid consultations",
    body: [
      "• Consultations are charged per minute at the rate shown before you start. The meter runs only while both of you are connected.",
      "• Wallet money can be used only on AstroUnkle. It cannot be transferred or withdrawn as cash, except where the Refund Policy or the law says otherwise.",
      "• Bonus or promotional credit has no cash value and may expire.",
      "• Prices include applicable taxes unless shown otherwise.",
    ],
  },
  {
    id: "ai",
    title: "AI features",
    body: ["AI answers are made by a computer model from your chart and what you type. They can be wrong or incomplete. Use the Report button on any answer that is harmful or incorrect."],
  },
  {
    id: "community",
    title: "Community guidelines",
    body: [
      "These apply to chats, calls, live comments, questions, reviews and profiles. Do not:",
      "• abuse, threaten, harass or bully anyone, including astrologers;",
      "• post sexual content, nudity, or anything involving minors;",
      "• post hate speech or attack people for religion, caste, gender, or any other identity;",
      "• share phone numbers, social handles, payment links or try to take a conversation off AstroUnkle;",
      "• spam, impersonate others, or post false or misleading claims;",
      "• encourage self-harm, violence, or illegal activity.",
      "Every live, comment, user and AI answer can be reported. Our team reviews reports, usually within 24 hours, and may remove content, mute, block or close accounts. Astrologers can block a customer who breaks these rules.",
    ],
  },
  {
    id: "conduct",
    title: "Your content",
    body: ["You keep ownership of what you post. You allow us to show it inside AstroUnkle as needed to run the service (for example, a live comment shown to other viewers). We may remove content that breaks these terms."],
  },
  {
    id: "termination",
    title: "Suspension and closing your account",
    body: [`We may suspend an account that breaks these terms or the law. You may delete your account at any time from Settings in the app or at ${LEGAL.website}${LEGAL.paths.deleteAccount}.`],
  },
  {
    id: "liability",
    title: "Liability",
    body: ["The service is provided as is. To the extent the law allows, our total liability for any claim is limited to the amount you paid us in the 3 months before the claim. We are not liable for decisions you take based on a reading."],
  },
  {
    id: "law",
    title: "Law and disputes",
    body: ["These terms are governed by the laws of India. Please write to us first so we can try to resolve any problem. Courts in India have jurisdiction."],
  },
  {
    id: "contact",
    title: "Contact",
    body: [`Support: ${LEGAL.supportEmail}. ${LEGAL.grievanceOfficer}: ${LEGAL.grievanceEmail}.`],
  },
];

export default function TermsPage() {
  return <LegalDoc title="Terms of Use" intro="Please read these terms. They explain your rights and ours when you use AstroUnkle." sections={sections} />;
}
