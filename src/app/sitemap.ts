import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";
import { ZODIAC } from "@/lib/zodiac";
import { articleService } from "@/modules/blog";
import { serviceService } from "@/modules/services";
import { pageService } from "@/modules/pages";
import { productService } from "@/modules/products";
import { poojaService } from "@/modules/poojas";
import { astrologerService } from "@/modules/astrologers";

/**
 * XML sitemap from live data: every indexable storefront page, the 24 daily
 * horoscope pages (English + Hindi), live products, services, blog posts,
 * CMS pages, poojas and havans, and approved astrologer profiles.
 * Each source is optional: if one fails, the rest still ship (a broken
 * sitemap is worse than a partial one). Rendered at request time.
 */
export const dynamic = "force-dynamic";

const BASE = BRAND.url.replace(/\/$/, "");
type Freq = MetadataRoute.Sitemap[number]["changeFrequency"];

const STATIC_ROUTES: Array<{ path: string; changeFrequency: Freq; priority: number }> = [
  { path: "", changeFrequency: "daily", priority: 1 },
  { path: "/horoscope", changeFrequency: "daily", priority: 0.95 },
  { path: "/rashifal", changeFrequency: "daily", priority: 0.95 },
  { path: "/astrologers", changeFrequency: "daily", priority: 0.95 },
  { path: "/consultation", changeFrequency: "weekly", priority: 0.9 },
  { path: "/services", changeFrequency: "weekly", priority: 0.85 },
  { path: "/free-kundli", changeFrequency: "weekly", priority: 0.9 },
  { path: "/kundli-matching", changeFrequency: "weekly", priority: 0.9 },
  { path: "/moon-sign-calculator", changeFrequency: "monthly", priority: 0.8 },
  { path: "/nakshatra-finder", changeFrequency: "monthly", priority: 0.75 },
  { path: "/dosha-checker", changeFrequency: "monthly", priority: 0.8 },
  { path: "/pitra-dosh-calculator", changeFrequency: "monthly", priority: 0.7 },
  { path: "/gemstone-recommendation", changeFrequency: "monthly", priority: 0.8 },
  { path: "/gemstone-by-zodiac", changeFrequency: "monthly", priority: 0.8 },
  { path: "/rudraksha-recommendation", changeFrequency: "monthly", priority: 0.7 },
  { path: "/lucky-dates-calculator", changeFrequency: "monthly", priority: 0.7 },
  { path: "/love-calculator", changeFrequency: "monthly", priority: 0.7 },
  { path: "/life-expectancy-calculator", changeFrequency: "monthly", priority: 0.6 },
  { path: "/ask-astrologer", changeFrequency: "weekly", priority: 0.8 },
  { path: "/pooja", changeFrequency: "weekly", priority: 0.85 },
  { path: "/havan", changeFrequency: "weekly", priority: 0.8 },
  { path: "/shop", changeFrequency: "daily", priority: 0.8 },
  { path: "/blog", changeFrequency: "weekly", priority: 0.7 },
  { path: "/contact", changeFrequency: "yearly", priority: 0.4 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.5 },
  { path: "/policies", changeFrequency: "yearly", priority: 0.3 },
  { path: "/privacy-policy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
  { path: "/refund-policy", changeFrequency: "yearly", priority: 0.3 },
];

const toDate = (v: unknown, fallback: Date) => {
  const d = v ? new Date(v as string) : null;
  return d && !Number.isNaN(d.getTime()) ? d : fallback;
};
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try { return await fn(); } catch { return fallback; }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const entry = (path: string, changeFrequency: Freq, priority: number, lastModified: Date = now) => ({ url: `${BASE}${path}`, lastModified, changeFrequency, priority });

  const [products, articles, services, pages, poojas, havans, astrologers] = await Promise.all([
    safe(async () => { const r = await productService.listActive(); return r.ok ? r.value : []; }, []),
    safe(async () => { const r = await articleService.listPublished(); return r.ok ? r.value : []; }, []),
    safe(async () => { const r = await serviceService.listActive(); return r.ok ? r.value : []; }, []),
    safe(async () => { const r = await pageService.footerPages(); return r.ok ? r.value : []; }, []),
    safe(() => poojaService.listStorefront("pooja"), []),
    safe(() => poojaService.listStorefront("havan"), []),
    safe(async () => {
      const out: { slug: string }[] = [];
      for (let page = 1; page <= 20; page++) {
        const r = await astrologerService.listPublic({ page, pageSize: 60 } as never);
        if (!r.ok) break;
        out.push(...r.value.items);
        if (page * r.value.pageSize >= r.value.total) break;
      }
      return out;
    }, [] as { slug: string }[]),
  ]);

  return [
    ...STATIC_ROUTES.map((r) => entry(r.path, r.changeFrequency, r.priority)),
    ...ZODIAC.map((z) => entry(`/horoscope/${z.slug}`, "daily", 0.9)),
    ...ZODIAC.map((z) => entry(`/rashifal/${z.hiSlug}`, "daily", 0.9)),
    ...astrologers.map((a) => entry(`/astrologers/${a.slug}`, "weekly", 0.75)),
    ...poojas.map((p) => entry(`/pooja/${p.slug}`, "weekly", 0.7)),
    ...havans.map((p) => entry(`/havan/${p.slug}`, "weekly", 0.65)),
    ...products.map((p) => entry(`/product/${p.slug}`, "weekly", 0.7, toDate((p as { updatedAt?: string }).updatedAt, now))),
    ...services.map((s) => entry(`/services/${s.slug}`, "monthly", 0.65, toDate(s.updatedAt, now))),
    ...articles.map((a) => entry(`/blog/${a.slug}`, "monthly", 0.6, toDate(a.updatedAt, now))),
    ...pages.map((pg) => entry(`/pages/${pg.slug}`, "yearly", 0.3, toDate(pg.updatedAt, now))),
  ];
}
