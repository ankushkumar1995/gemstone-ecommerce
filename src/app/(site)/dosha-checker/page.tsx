import type { Metadata } from "next";
import { DoshaView } from "@/components/astrology/dosha-view";
import { doshaFaqs } from "@/data/faqs";
import { JsonLd } from "@/components/seo/json-ld";
import { toolSchema, faqSchema, breadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Free Dosha Checker — Manglik, Kaal Sarp & Sade Sati",
  description:
    "Free dosha checker by date of birth: find Manglik dosha, Kaal Sarp dosha and Sade Sati in your kundli, what each means and the remedies.",
  keywords: [
    "manglik dosha calculator",
    "mangal dosha check",
    "kaal sarp dosha calculator",
    "sade sati calculator",
    "dosha checker",
    "am I manglik",
    "kundli dosha check",
  ],
  alternates: { canonical: "/dosha-checker" },
};

export default function DoshaPage() {
  return (
    <>
      <JsonLd data={[
        toolSchema({ name: "Dosha Checker", path: "/dosha-checker", description: "Free Manglik, Kaal Sarp and Sade Sati dosha checker by date of birth." }),
        faqSchema(doshaFaqs),
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Dosha Checker", path: "/dosha-checker" }]),
      ]} />
      <DoshaView />
    </>
  );
}
