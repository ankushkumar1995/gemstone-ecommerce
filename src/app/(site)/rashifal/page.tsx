import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/ui/container";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { SignGrid } from "@/components/horoscope/sign-reading";
import { allReadings } from "@/components/horoscope/data";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbSchema, faqSchema } from "@/lib/seo";
import { BRAND } from "@/lib/brand";
import { istLongDate } from "@/lib/zodiac";

export const revalidate = 1800;

export async function generateMetadata(): Promise<Metadata> {
  const date = istLongDate("hi");
  return {
    title: `आज का राशिफल (${date}) | Aaj Ka Rashifal सभी 12 राशियों का`,
    description: `आज का राशिफल ${date}: मेष से मीन तक सभी राशियों का दैनिक राशिफल। प्रेम, करियर, धन, स्वास्थ्य, शुभ रंग, शुभ अंक और आज का उपाय। वैदिक ज्योतिष, चंद्र राशि के अनुसार।`,
    keywords: ["आज का राशिफल", "aaj ka rashifal", "दैनिक राशिफल", "rashifal today", "today rashifal in hindi", "राशिफल", "dainik rashifal"],
    alternates: { canonical: "/rashifal", languages: { "hi-IN": "/rashifal", "en-IN": "/horoscope", "x-default": "/horoscope" } },
    openGraph: { locale: "hi_IN" },
  };
}

const FAQS = [
  { q: "राशिफल चंद्र राशि से देखें या सूर्य राशि से?", a: "वैदिक ज्योतिष में चंद्र राशि (जन्म के समय चंद्रमा जिस राशि में था) से राशिफल देखा जाता है। अपनी राशि नहीं पता तो जन्म तिथि से मुफ्त में जानें।" },
  { q: "आज का राशिफल कब अपडेट होता है?", a: "हर सुबह (भारतीय समय), उस दिन चंद्रमा की स्थिति और मुख्य ग्रह गोचर के आधार पर।" },
  { q: "क्या राशिफल हर व्यक्ति पर एक जैसा लागू होता है?", a: "यह राशि का सामान्य फल बताता है। आपकी कुंडली, दशा और गोचर से सटीक फल पता चलता है, इसलिए व्यक्तिगत परामर्श ज़्यादा सटीक होता है।" },
];

export default async function RashifalHubPage() {
  const rows = await allReadings("hi");
  const date = istLongDate("hi");
  return (
    <div lang="hi">
      <JsonLd data={[
        breadcrumbSchema([{ name: "होम", path: "/" }, { name: "आज का राशिफल", path: "/rashifal" }]),
        { "@context": "https://schema.org", "@type": "ItemList", name: `आज का राशिफल ${date}`, itemListElement: rows.map((x, k) => ({ "@type": "ListItem", position: k + 1, name: `${x.sign.hi} राशिफल`, url: `${BRAND.url}/rashifal/${x.sign.hiSlug}` })) },
        faqSchema(FAQS),
      ]} />
      <Container className="py-10 sm:py-14">
        <Breadcrumb items={[{ label: "होम", href: "/" }, { label: "आज का राशिफल" }]} className="mb-6" />
        <div className="mx-auto max-w-5xl">
          <h1 className="text-3xl font-semibold text-foreground sm:text-4xl">आज का राशिफल</h1>
          <p className="mt-2 text-muted">{date} · सभी 12 राशियों का दैनिक राशिफल, चंद्र राशि के अनुसार। <Link href="/horoscope" hrefLang="en" className="underline">Horoscope today in English</Link></p>
          <div className="mt-8"><SignGrid rows={rows} lang="hi" /></div>
          <p className="mt-6 text-sm text-muted">अपनी राशि नहीं पता? <Link href="/moon-sign-calculator" className="underline">जन्म तिथि से मुफ्त में जानें</Link> या <Link href="/free-kundli" className="underline">मुफ्त कुंडली बनाएं</Link>।</p>
          <section className="mt-12">
            <h2 className="text-xl font-semibold text-foreground">राशिफल से जुड़े सवाल</h2>
            <div className="mt-4 space-y-4">{FAQS.map((f) => <div key={f.q}><h3 className="font-semibold text-foreground">{f.q}</h3><p className="mt-1 text-sm text-muted">{f.a}</p></div>)}</div>
          </section>
        </div>
      </Container>
    </div>
  );
}
