import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SignReading } from "@/components/horoscope/sign-reading";
import { readingFor } from "@/components/horoscope/data";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbSchema, faqSchema } from "@/lib/seo";
import { BRAND } from "@/lib/brand";
import { ZODIAC, istLongDate, signByHiSlug } from "@/lib/zodiac";

/** आज का राशिफल रोज़ बदलता है; हर 30 मिनट में नया बनता है। */
export const revalidate = 1800;
export const dynamicParams = false;
export function generateStaticParams() {
  return ZODIAC.map((z) => ({ sign: z.hiSlug }));
}

type Props = { params: Promise<{ sign: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = signByHiSlug((await params).sign);
  if (!s) return {};
  const date = istLongDate("hi");
  const title = `${s.hi} राशिफल आज का (${date}) | ${s.hinglish} Rashifal Today`;
  const description = `आज का ${s.hi} राशिफल ${date}: प्रेम, करियर, धन और स्वास्थ्य, शुभ रंग, शुभ अंक और आज का उपाय। वैदिक ज्योतिष पर आधारित मुफ्त दैनिक राशिफल।`;
  return {
    title,
    description,
    keywords: [`${s.hi} राशिफल`, `आज का ${s.hi} राशिफल`, `${s.hinglish.toLowerCase()} rashifal`, `${s.hinglish.toLowerCase()} rashifal today`, `aaj ka ${s.hinglish.toLowerCase()} rashifal`, `${s.hi} राशि`],
    alternates: { canonical: `/rashifal/${s.hiSlug}`, languages: { "hi-IN": `/rashifal/${s.hiSlug}`, "en-IN": `/horoscope/${s.slug}`, "x-default": `/horoscope/${s.slug}` } },
    openGraph: { type: "article", locale: "hi_IN", title, description, url: `/rashifal/${s.hiSlug}` },
  };
}

export default async function RashifalSignPage({ params }: Props) {
  const s = signByHiSlug((await params).sign);
  if (!s) notFound();
  const r = await readingFor(s.i, "hi");
  const date = istLongDate("hi");
  const base = BRAND.url;
  return (
    <div lang="hi">
      <JsonLd data={[
        breadcrumbSchema([{ name: "होम", path: "/" }, { name: "आज का राशिफल", path: "/rashifal" }, { name: `${s.hi} राशिफल`, path: `/rashifal/${s.hiSlug}` }]),
        {
          "@context": "https://schema.org", "@type": "Article", headline: `${s.hi} राशिफल आज का (${date})`, inLanguage: "hi-IN",
          datePublished: r?.date ?? undefined, dateModified: r?.date ?? undefined, mainEntityOfPage: `${base}/rashifal/${s.hiSlug}`,
          author: { "@type": "Organization", name: BRAND.name, url: base }, publisher: { "@id": `${base}/#organization` }, description: r?.headline,
        },
        faqSchema([
          { q: `आज का ${s.hi} राशिफल क्या है?`, a: r ? `${r.headline}। ${r.summary}` : `${s.hi} राशि का राशिफल हर सुबह अपडेट होता है।` },
          { q: `${s.hi} राशि का स्वामी ग्रह कौन है?`, a: `${s.hi} राशि का स्वामी ग्रह ${s.planetHi} है।` },
          { q: `${s.hi} राशि का शुभ रत्न कौन सा है?`, a: `${s.hi} राशि के लिए पारंपरिक रत्न ${s.gem} है। रत्न पहनने से पहले ज्योतिषी से अपनी पूरी कुंडली ज़रूर दिखाएं।` },
        ]),
      ]} />
      <SignReading sign={s} r={r} lang="hi" date={date} />
    </div>
  );
}
