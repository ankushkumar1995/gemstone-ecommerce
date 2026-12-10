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
  const date = istLongDate("en");
  return {
    title: `Horoscope Today, ${date}: Daily Horoscope for All 12 Signs`,
    description: `Today's horoscope for Aries to Pisces (${date}): love, career, money, health, lucky colour, lucky number and a simple remedy. Free daily Vedic horoscope by Moon sign.`,
    keywords: ["horoscope today", "today horoscope", "daily horoscope", "aaj ka rashifal", "horoscope today in english", "zodiac signs horoscope", `horoscope ${new Date().getFullYear()}`],
    alternates: { canonical: "/horoscope", languages: { "en-IN": "/horoscope", "hi-IN": "/rashifal", "x-default": "/horoscope" } },
  };
}

const FAQS = [
  { q: "Which horoscope should I read: Sun sign or Moon sign?", a: "Vedic astrology uses the Moon sign (Rashi), the sign the Moon was in when you were born. If you do not know it, find it free with our Moon sign calculator. Western sites use the Sun sign by birth date." },
  { q: "When is the daily horoscope updated?", a: "Every morning (IST), using the Moon's position and the main planetary transits of the day." },
  { q: "Is the daily horoscope true for everyone of a sign?", a: "It shows the general trend for a Moon sign. Your own birth chart (kundli), dasha and transits decide the details, so a personal reading is more exact." },
];

export default async function HoroscopeHubPage() {
  const rows = await allReadings("en");
  const date = istLongDate("en");
  return (
    <>
      <JsonLd data={[
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Horoscope Today", path: "/horoscope" }]),
        { "@context": "https://schema.org", "@type": "ItemList", name: `Horoscope today, ${date}`, itemListElement: rows.map((x, k) => ({ "@type": "ListItem", position: k + 1, name: `${x.sign.en} Horoscope Today`, url: `${BRAND.url}/horoscope/${x.sign.slug}` })) },
        faqSchema(FAQS),
      ]} />
      <Container className="py-10 sm:py-14">
        <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Horoscope Today" }]} className="mb-6" />
        <div className="mx-auto max-w-5xl">
          <h1 className="text-3xl font-semibold text-foreground sm:text-4xl">Horoscope Today</h1>
          <p className="mt-2 text-muted">{date} · Daily Vedic horoscope for all 12 Moon signs. <Link href="/rashifal" hrefLang="hi" className="underline">आज का राशिफल हिंदी में</Link></p>
          <div className="mt-8"><SignGrid rows={rows} lang="en" /></div>
          <p className="mt-6 text-sm text-muted">Not sure of your Moon sign? <Link href="/moon-sign-calculator" className="underline">Find it free by date of birth</Link>, or <Link href="/free-kundli" className="underline">make your free kundli</Link>.</p>
          <section className="mt-12">
            <h2 className="text-xl font-semibold text-foreground">Questions about the daily horoscope</h2>
            <div className="mt-4 space-y-4">{FAQS.map((f) => <div key={f.q}><h3 className="font-semibold text-foreground">{f.q}</h3><p className="mt-1 text-sm text-muted">{f.a}</p></div>)}</div>
          </section>
        </div>
      </Container>
    </>
  );
}
