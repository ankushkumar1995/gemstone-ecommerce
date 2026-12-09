import type { Metadata } from "next";
import { LegalDoc, type LegalSection } from "@/components/legal/legal-doc";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Refund and Cancellation Policy | AstroUnkle",
  description: "Refunds for wallet recharges, consultations, booked appointments, poojas and products on AstroUnkle.",
  alternates: { canonical: LEGAL.paths.refunds },
};

const sections: LegalSection[] = [
  {
    id: "wallet",
    title: "Wallet recharges",
    body: [
      "• If money left your account but the wallet was not credited, it is credited automatically once the payment is confirmed, or refunded to the original method by Razorpay within 5 to 7 working days.",
      "• Wallet balance is not refunded as cash once credited, except for a duplicate payment or where the law requires it.",
    ],
  },
  {
    id: "consult",
    title: "Chat, call and video consultations",
    body: [
      "• You pay only for connected minutes. Time lost to a dropped connection is not billed.",
      "• If a consultation fails because of a technical fault on our side, or the astrologer does not respond, the charge goes back to your wallet.",
      "• If you are unhappy with a consultation, write to support within 7 days with the session number. Our team reviews the chat or call and may refund part or all of it to your wallet.",
    ],
  },
  {
    id: "appointments",
    title: "Booked appointments",
    body: [
      "• Free cancellation, or one move to another time, until 12 hours before the start.",
      "• Later cancellation refunds 50%.",
      "• If the astrologer does not join, you get 100% back. If you do not join within 10 minutes, 50% is refunded.",
      "• Refunds go to your wallet straight away. The exact rules are also shown on the booking screen.",
    ],
  },
  {
    id: "pooja",
    title: "Pooja bookings",
    body: ["To cancel a pooja booking, contact support before the pooja date. The refund depends on how much of the preparation is already done. A pooja that we cannot perform is refunded in full to the original payment method."],
  },
  {
    id: "products",
    title: "Gemstones and products",
    body: [
      "• Unused certified stones in original condition with the certificate can be returned within 7 days of delivery.",
      "• Approved refunds go to the original payment method within 5 to 7 working days.",
      "• Damaged or wrong items: report within 48 hours of delivery with photos.",
    ],
  },
  {
    id: "contact",
    title: "How to ask for a refund",
    body: [`Use Help in the app or write to ${LEGAL.supportEmail} with your order, booking or session number.`],
  },
];

export default function RefundPolicyPage() {
  return <LegalDoc title="Refund and Cancellation Policy" intro="How and when money comes back to you on AstroUnkle." sections={sections} />;
}
