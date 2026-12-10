import type { Metadata } from "next";
import { ContactView } from "@/components/contact/contact-view";

export const metadata: Metadata = {
  title: "Contact Us — Talk to an Astrologer or Gemstone Expert",
  description:
    "Contact AstroUnkle for astrology consultation, gemstone guidance or order help. Call, WhatsApp, email or send a message. We reply within 24 hours.",
  keywords: [
    "contact astrologer",
    "talk to astrologer",
    "gemstone expert contact",
    "astrology consultation contact",
    "free astrology consultation",
  ],
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return <ContactView />;
}
