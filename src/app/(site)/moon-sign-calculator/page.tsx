import type { Metadata } from "next";
import { MoonSignView } from "@/components/astrology/moon-sign-view";
import { moonSignFaqs } from "@/data/faqs";
import { JsonLd } from "@/components/seo/json-ld";
import { toolSchema, faqSchema, breadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Moon Sign Calculator — Find Your Rashi by Date of Birth",
  description:
    "Free Moon sign calculator: find your Vedic Rashi and Nakshatra by date, time and place of birth. Your Moon sign decides your rashifal and gemstone.",
  keywords: [
    "moon sign calculator",
    "what is my moon sign",
    "rashi calculator",
    "moon sign by date of birth",
    "find my rashi",
    "chandra rashi",
    "vedic moon sign",
  ],
  alternates: { canonical: "/moon-sign-calculator" },
};

export default function MoonSignPage() {
  return (
    <>
      <JsonLd data={[
        toolSchema({ name: "Moon Sign Calculator", path: "/moon-sign-calculator", description: "Free Vedic Moon sign (Rashi) calculator by date of birth." }),
        faqSchema(moonSignFaqs),
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Moon Sign Calculator", path: "/moon-sign-calculator" }]),
      ]} />
      <MoonSignView />
    </>
  );
}
