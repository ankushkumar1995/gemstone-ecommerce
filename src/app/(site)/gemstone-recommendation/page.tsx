import type { Metadata } from "next";
import { GemstoneRecoView } from "@/components/astrology/gemstone-reco-view";
import { gemstoneFaqsTool } from "@/data/faqs";
import { JsonLd } from "@/components/seo/json-ld";
import { toolSchema, faqSchema, breadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Gemstone Recommendation — Which Gemstone Should I Wear?",
  description:
    "Which gemstone should I wear? Free gemstone recommendation by date of birth, based on your Lagna and Moon sign, with certified energised stones to buy.",
  keywords: [
    "which gemstone should I wear",
    "gemstone recommendation",
    "gemstone by date of birth",
    "lucky gemstone calculator",
    "astrological gemstone",
    "lucky stone by birth date",
    "life stone astrology",
  ],
  alternates: { canonical: "/gemstone-recommendation" },
};

export default function GemstoneRecoPage() {
  return (
    <>
      <JsonLd data={[
        toolSchema({ name: "Gemstone Recommendation", path: "/gemstone-recommendation", description: "Free astrological gemstone recommendation by date of birth." }),
        faqSchema(gemstoneFaqsTool),
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Gemstone Recommendation", path: "/gemstone-recommendation" }]),
      ]} />
      <GemstoneRecoView />
    </>
  );
}
