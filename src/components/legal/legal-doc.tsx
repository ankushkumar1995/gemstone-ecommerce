import Link from "next/link";
import { Container } from "@/components/ui/container";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { LEGAL } from "@/lib/legal";

export interface LegalSection {
  id: string;
  title: string;
  /** Paragraphs; a string starting with "• " renders as a list item. */
  body: string[];
}

/** Plain, readable legal page (server component, no JS needed). */
export function LegalDoc({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  return (
    <Container className="py-10 sm:py-14">
      <Breadcrumb items={[{ label: title }]} className="mb-8" />
      <article className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-semibold text-foreground sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-muted">Last updated: {LEGAL.updated}</p>
        <p className="mt-6 leading-relaxed text-muted">{intro}</p>

        <nav aria-label="Contents" className="mt-8 rounded-2xl border border-foreground/10 bg-nebula p-5">
          <p className="text-sm font-semibold text-foreground">Contents</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted">
            {sections.map((s) => (
              <li key={s.id}><a href={`#${s.id}`} className="hover:text-foreground">{s.title}</a></li>
            ))}
          </ol>
        </nav>

        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="mt-10 scroll-mt-24">
            <h2 className="text-xl font-semibold text-foreground">{i + 1}. {s.title}</h2>
            <Body lines={s.body} />
          </section>
        ))}

        <p className="mt-12 border-t border-foreground/10 pt-6 text-sm text-muted">
          See also: <Link href={LEGAL.paths.privacy} className="underline">Privacy Policy</Link> · <Link href={LEGAL.paths.terms} className="underline">Terms of Use</Link> ·{" "}
          <Link href={LEGAL.paths.refunds} className="underline">Refund Policy</Link> · <Link href={LEGAL.paths.deleteAccount} className="underline">Delete your account</Link>
        </p>
      </article>
    </Container>
  );
}

function Body({ lines }: { lines: string[] }) {
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: number) => {
    if (!list.length) return;
    out.push(<ul key={`l${k}`} className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">{list.map((t) => <li key={t}>{t}</li>)}</ul>);
    list = [];
  };
  lines.forEach((t, k) => {
    if (t.startsWith("• ")) { list.push(t.slice(2)); return; }
    flush(k);
    out.push(<p key={k} className="mt-3 text-sm leading-relaxed text-muted">{t}</p>);
  });
  flush(lines.length);
  return <>{out}</>;
}
