/**
 * Daily horoscope page body for one sign (server component, crawlable HTML).
 * Text comes from the rashifal engine (Moon-sign based, today's transits,
 * written by AstroUnkle's AI or the written fallback). `lang` "hi" is the
 * Hindi /rashifal page, "en" the English /horoscope page.
 */
import Link from "next/link";
import { Container } from "@/components/ui/container";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import type { SignRashifalView } from "@/modules/rashifal";
import { ZODIAC, type ZodiacSign } from "@/lib/zodiac";

const T = {
  en: {
    home: "Home", hub: "Horoscope Today", hubPath: "/horoscope", title: (s: ZodiacSign) => `${s.en} Horoscope Today`,
    score: "Day score", areas: "Your day, area by area", do: "Do today", avoid: "Avoid today", remedy: "Remedy for today", lucky: "Lucky today",
    colour: "Colour", number: "Number", about: (s: ZodiacSign) => `About ${s.en} (${s.hinglish} Rashi)`, dates: "Dates", planet: "Ruling planet", element: "Element", gem: "Lucky gemstone",
    other: "Horoscope for other signs", unavailable: "Today's horoscope is being prepared. Please check again in a few minutes.",
    ctaTitle: "Want a reading for your own chart?", ctaBody: "This horoscope is for the Moon sign. A verified astrologer can read your full kundli for career, marriage, health and money.",
    cta: "Talk to an astrologer", kundli: "Get your free kundli", gemLink: "Gemstone for your sign", other2: "हिंदी में पढ़ें", basis: "Based on your Moon sign (Rashi) and today's planetary transits, by Vedic astrology.",
  },
  hi: {
    home: "होम", hub: "आज का राशिफल", hubPath: "/rashifal", title: (s: ZodiacSign) => `${s.hi} राशिफल आज का`,
    score: "आज का अंक", areas: "आज का दिन, हर क्षेत्र में", do: "आज करें", avoid: "आज न करें", remedy: "आज का उपाय", lucky: "आज के लिए शुभ",
    colour: "रंग", number: "अंक", about: (s: ZodiacSign) => `${s.hi} राशि के बारे में`, dates: "तिथियां", planet: "स्वामी ग्रह", element: "तत्व", gem: "शुभ रत्न",
    other: "दूसरी राशियों का राशिफल", unavailable: "आज का राशिफल तैयार हो रहा है। कृपया कुछ मिनट बाद देखें।",
    ctaTitle: "अपनी कुंडली के हिसाब से जानना चाहते हैं?", ctaBody: "यह राशिफल चंद्र राशि के अनुसार है। हमारे ज्योतिषी आपकी पूरी कुंडली देखकर करियर, विवाह, स्वास्थ्य और धन के बारे में बताएंगे।",
    cta: "ज्योतिषी से बात करें", kundli: "मुफ्त कुंडली बनाएं", gemLink: "आपकी राशि का रत्न", other2: "Read in English", basis: "वैदिक ज्योतिष के अनुसार, आपकी चंद्र राशि और आज के ग्रह गोचर पर आधारित।",
  },
} as const;
const EL_HI: Record<ZodiacSign["element"], string> = { Fire: "अग्नि", Earth: "पृथ्वी", Air: "वायु", Water: "जल" };

export function SignReading({ sign, r, lang, date }: { sign: ZodiacSign; r: SignRashifalView | null; lang: "en" | "hi"; date: string }) {
  const t = T[lang];
  const signPath = (z: ZodiacSign) => (lang === "hi" ? `/rashifal/${z.hiSlug}` : `/horoscope/${z.slug}`);
  const otherLang = lang === "hi" ? `/horoscope/${sign.slug}` : `/rashifal/${sign.hiSlug}`;
  return (
    <Container className="py-10 sm:py-14">
      <Breadcrumb items={[{ label: t.home, href: "/" }, { label: t.hub, href: t.hubPath }, { label: lang === "hi" ? sign.hi : sign.en }]} className="mb-6" />
      <article className="mx-auto max-w-3xl">
        <header className="flex items-center gap-4">
          <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-royal-500/15 to-gold-400/25 text-4xl text-gold-600">{sign.symbol}</span>
          <div>
            <h1 className="text-3xl font-semibold text-foreground sm:text-4xl">{t.title(sign)}</h1>
            <p className="mt-1 text-sm text-muted"><time dateTime={r?.date ?? undefined}>{date}</time> · {lang === "hi" ? `${sign.en} (${sign.dates})` : `${sign.hi} · ${sign.dates}`}</p>
          </div>
        </header>
        <p className="mt-3 text-xs text-muted">{t.basis} <Link href={otherLang} className="underline" hrefLang={lang === "hi" ? "en" : "hi"}>{t.other2}</Link></p>

        {!r ? (
          <p className="mt-8 rounded-2xl border border-foreground/10 bg-nebula p-6 text-muted">{t.unavailable}</p>
        ) : (
          <>
            <section className="mt-8 rounded-3xl border border-foreground/10 bg-nebula p-6 sm:p-8">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-xl font-semibold text-foreground">{r.headline}</h2>
                <span className="shrink-0 rounded-full bg-gold-400/15 px-3 py-1 text-sm font-semibold text-gold-600">{t.score} {r.score}/10</span>
              </div>
              <p className="mt-4 leading-relaxed text-muted">{r.summary}</p>
            </section>

            {r.areas.length > 0 && (
              <section className="mt-8">
                <h2 className="text-xl font-semibold text-foreground">{t.areas}</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {r.areas.map((a) => (
                    <div key={a.key} className="rounded-2xl border border-foreground/10 p-5">
                      <div className="flex items-center justify-between"><h3 className="font-semibold text-foreground">{a.label}</h3><span className="text-sm text-gold-600">{a.score}/10</span></div>
                      <p className="mt-2 text-sm leading-relaxed text-muted">{a.text}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-5"><h2 className="font-semibold text-foreground">{t.do}</h2><p className="mt-2 text-sm text-muted">{r.do}</p></div>
              <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-5"><h2 className="font-semibold text-foreground">{t.avoid}</h2><p className="mt-2 text-sm text-muted">{r.avoid}</p></div>
            </section>
            <section className="mt-4 grid gap-4 sm:grid-cols-[1fr_14rem]">
              <div className="rounded-2xl border border-foreground/10 p-5"><h2 className="font-semibold text-foreground">{t.remedy}</h2><p className="mt-2 text-sm text-muted">{r.remedy}</p></div>
              <div className="rounded-2xl border border-foreground/10 p-5"><h2 className="font-semibold text-foreground">{t.lucky}</h2><p className="mt-2 text-sm text-muted">{t.colour}: {r.lucky.colour}<br />{t.number}: {r.lucky.number}</p></div>
            </section>
            {r.disclaimer && <p className="mt-4 text-xs text-muted">{r.disclaimer}</p>}
          </>
        )}

        <section className="mt-10 rounded-3xl bg-gradient-to-br from-royal-500/10 to-gold-400/15 p-6 sm:p-8">
          <h2 className="text-xl font-semibold text-foreground">{t.ctaTitle}</h2>
          <p className="mt-2 text-sm text-muted">{t.ctaBody}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/astrologers" className="rounded-full bg-gold-500 px-5 py-2.5 text-sm font-semibold text-white">{t.cta}</Link>
            <Link href="/free-kundli" className="rounded-full border border-foreground/15 px-5 py-2.5 text-sm font-semibold text-foreground">{t.kundli}</Link>
            <Link href="/gemstone-by-zodiac" className="rounded-full border border-foreground/15 px-5 py-2.5 text-sm font-semibold text-foreground">{t.gemLink}</Link>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-xl font-semibold text-foreground">{t.about(sign)}</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div><dt className="text-muted">{t.dates}</dt><dd className="font-medium text-foreground">{sign.dates}</dd></div>
            <div><dt className="text-muted">{t.planet}</dt><dd className="font-medium text-foreground">{lang === "hi" ? sign.planetHi : sign.planet}</dd></div>
            <div><dt className="text-muted">{t.element}</dt><dd className="font-medium text-foreground">{lang === "hi" ? EL_HI[sign.element] : sign.element}</dd></div>
            <div><dt className="text-muted">{t.gem}</dt><dd className="font-medium text-foreground">{sign.gem}</dd></div>
          </dl>
        </section>

        <nav aria-label={t.other} className="mt-10">
          <h2 className="text-xl font-semibold text-foreground">{t.other}</h2>
          <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {ZODIAC.filter((z) => z.i !== sign.i).map((z) => (
              <li key={z.slug}><Link href={signPath(z)} className="flex items-center gap-2 rounded-xl border border-foreground/10 px-3 py-2 text-sm text-foreground hover:border-gold-400/50"><span aria-hidden>{z.symbol}</span>{lang === "hi" ? z.hi : z.en}</Link></li>
            ))}
          </ul>
        </nav>
      </article>
    </Container>
  );
}

/** Hub grid: all 12 signs with today's score and headline. */
export function SignGrid({ rows, lang }: { rows: { sign: ZodiacSign; r: SignRashifalView | null }[]; lang: "en" | "hi" }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(({ sign, r }) => (
        <li key={sign.slug}>
          <Link href={lang === "hi" ? `/rashifal/${sign.hiSlug}` : `/horoscope/${sign.slug}`} className="block h-full rounded-2xl border border-foreground/10 bg-nebula p-5 transition-colors hover:border-gold-400/50">
            <div className="flex items-center gap-3">
              <span aria-hidden className="text-3xl text-gold-600">{sign.symbol}</span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold text-foreground">{lang === "hi" ? `${sign.hi} राशिफल` : `${sign.en} Horoscope`}</h2>
                <p className="text-xs text-muted">{lang === "hi" ? sign.en : sign.hi} · {sign.dates}</p>
              </div>
              {r && <span className="text-sm font-semibold text-gold-600">{r.score}/10</span>}
            </div>
            {r && <p className="mt-3 line-clamp-2 text-sm text-muted">{r.headline}</p>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
