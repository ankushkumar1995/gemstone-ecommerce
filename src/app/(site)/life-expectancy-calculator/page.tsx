import type { Metadata } from "next";
import { LongevityView } from "@/components/astrology/longevity-view";
import { longevityFaqs } from "@/data/faqs";
import { JsonLd } from "@/components/seo/json-ld";
import { toolSchema, faqSchema, breadcrumbSchema } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Life Expectancy Calculator India: Lifespan, Health Age & Score",
  description:
    "Free life expectancy calculator for India. Answer 12 questions on habits and health to see your estimated lifespan range, health age and the changes that add the most years. Based on SRS life tables.",
  keywords: [
    "life expectancy calculator",
    "life expectancy calculator india",
    "lifespan calculator",
    "how long will I live",
    "health age calculator",
    "death calculator",
    "longevity calculator",
    "ayu calculator",
  ],
  alternates: { canonical: "/life-expectancy-calculator" },
};

export default function LifeExpectancyPage() {
  return (
    <>
      <JsonLd data={[
        toolSchema({ name: "Life Expectancy Calculator", path: "/life-expectancy-calculator", description: "Estimated lifespan range, health age and the habits that add the most years, from India's SRS life table." }),
        faqSchema(longevityFaqs),
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Life Expectancy Calculator", path: "/life-expectancy-calculator" }]),
      ]} />
      <LongevityView />
    </>
  );
}
