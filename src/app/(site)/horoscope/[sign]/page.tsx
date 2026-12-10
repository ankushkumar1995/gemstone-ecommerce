import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SignReading } from "@/components/horoscope/sign-reading";
import { readingFor } from "@/components/horoscope/data";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbSchema, faqSchema } from "@/lib/seo";
import { BRAND } from "@/lib/brand";
import { ZODIAC, istLongDate, signBySlug } from "@/lib/zodiac";

/** Today's horoscope changes daily; re-render at most every 30 minutes. */
export const revalidate = 1800;
export const dynamicParams = false;
export function generateStaticParams() {
  return ZODIAC.map((z) => ({ sign: z.slug }));
}

type Props = { params: Promise<{ sign: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = signBySlug((await params).sign);
  if (!s) return {};
  const date = istLongDate("en");
  const title = `${s.en} Horoscope Today, ${date}`;
  const description = `${s.en} (${s.hinglish} Rashi) daily horoscope for ${date}: love, career, money and health, lucky colour and number, and today's remedy. Free Vedic prediction.`;
  return {
    title,
    description,
    keywords: [`${s.en.toLowerCase()} horoscope today`, `${s.en.toLowerCase()} daily horoscope`, `${s.hinglish.toLowerCase()} rashifal`, `today ${s.en.toLowerCase()} horoscope`, `${s.en.toLowerCase()} horoscope ${new Date().getFullYear()}`],
    alternates: { canonical: `/horoscope/${s.slug}`, languages: { "en-IN": `/horoscope/${s.slug}`, "hi-IN": `/rashifal/${s.hiSlug}`, "x-default": `/horoscope/${s.slug}` } },
    openGraph: { type: "article", title, description, url: `/horoscope/${s.slug}` },
  };
}

export default async function HoroscopeSignPage({ params }: Props) {
  const s = signBySlug((await params).sign);
  if (!s) notFound();
  const r = await readingFor(s.i, "en");
  const date = istLongDate("en");
  const base = BRAND.url;
  return (
    <>
      <JsonLd data={[
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Horoscope Today", path: "/horoscope" }, { name: `${s.en} Horoscope`, path: `/horoscope/${s.slug}` }]),
        {
          "@context": "https://schema.org", "@type": "Article", headline: `${s.en} Horoscope Today, ${date}`, inLanguage: "en-IN",
          datePublished: r?.date ?? undefined, dateModified: r?.date ?? undefined, mainEntityOfPage: `${base}/horoscope/${s.slug}`,
          author: { "@type": "Organization", name: BRAND.name, url: base }, publisher: { "@id": `${base}/#organization` },
          about: { "@type": "Thing", name: `${s.en} zodiac sign` }, description: r?.headline,
        },
        faqSchema([
          { q: `What is the ${s.en} horoscope for today?`, a: r ? `${r.headline}. ${r.summary}` : `Today's ${s.en} horoscope is updated every morning.` },
          { q: `Which planet rules ${s.en}?`, a: `${s.en} (${s.hinglish} Rashi) is ruled by ${s.planet}. Its element is ${s.element}.` },
          { q: `What is the lucky gemstone for ${s.en}?`, a: `The traditional gemstone for ${s.en} is ${s.gem}. Wear a gemstone only after an astrologer checks your full birth chart.` },
        ]),
      ]} />
      <SignReading sign={s} r={r} lang="en" date={date} />
    </>
  );
}
