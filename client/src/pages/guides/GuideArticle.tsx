import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Lightbulb } from 'lucide-react';
import { absoluteUrl } from '../../lib/seo';
import { Container, CtaBand, MarketingLayout } from '../_public/marketing';
import { JsonLd } from '../_public/jsonld';
import type { Guide, GuideBlock } from './content';

function Block({ block }: { block: GuideBlock }) {
  switch (block.type) {
    case 'p':
      return <p className="text-base leading-relaxed text-gray-700">{block.text}</p>;
    case 'ul':
      return (
        <ul className="list-disc space-y-1.5 pl-5 text-base leading-relaxed text-gray-700">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case 'ol':
      return (
        <ol className="list-decimal space-y-1.5 pl-5 text-base leading-relaxed text-gray-700">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      );
    case 'table':
      return (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <caption className="border-b border-border bg-background px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-foreground-muted">
              {block.caption}
            </caption>
            <thead>
              <tr className="border-b border-border">
                {block.headers.map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-semibold text-navy-900">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.join('|')} className="border-b border-border last:border-0">
                  {row.map((cell, i) => (
                    <td key={i} className="px-3 py-2 align-top text-gray-700">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return (
        <p className="flex gap-3 rounded-xl bg-primary-50 p-4 text-sm leading-relaxed text-navy-900">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" aria-hidden="true" />
          <span>{block.text}</span>
        </p>
      );
  }
}

/** Article layout shared by every page under /guides. */
export function GuideArticle({ guide }: { guide: Guide }) {
  const url = absoluteUrl(`/guides/${guide.slug}`);
  return (
    <MarketingLayout>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: guide.title,
          description: guide.description,
          dateModified: guide.updated,
          mainEntityOfPage: url,
          image: absoluteUrl('/og-image.png'),
          author: { '@type': 'Organization', name: 'BharatSales AI', url: absoluteUrl('/') },
          publisher: { '@type': 'Organization', name: 'BharatSales AI', url: absoluteUrl('/') },
        }}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Guides', item: absoluteUrl('/guides') },
            { '@type': 'ListItem', position: 2, name: guide.title, item: url },
          ],
        }}
      />

      <article>
        <header className="border-b border-border bg-background py-8 sm:py-10">
          <Container className="max-w-3xl">
            <nav aria-label="Breadcrumb" className="text-sm text-foreground-muted">
              <Link to="/guides" className="font-medium text-primary-700 hover:underline">
                Guides
              </Link>
            </nav>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl lg:text-4xl">{guide.title}</h1>
            <p className="mt-3 text-base leading-relaxed text-foreground-muted sm:text-lg">{guide.intro}</p>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-foreground-subtle">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {guide.readMinutes} min read · Updated <time dateTime={guide.updated}>{new Date(`${guide.updated}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</time>
            </p>
          </Container>
        </header>

        <Container className="max-w-3xl py-8 sm:py-10">
          <div className="space-y-8">
            {guide.sections.map((section) => (
              <section key={section.heading} className="space-y-3">
                <h2 className="font-display text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">{section.heading}</h2>
                {section.blocks.map((block, i) => (
                  <Block key={i} block={block} />
                ))}
              </section>
            ))}
          </div>

          <aside aria-labelledby="guide-next" className="mt-10 rounded-xl border border-border bg-background p-4 sm:p-5">
            <h2 id="guide-next" className="font-display text-base font-bold text-navy-900">
              Read next
            </h2>
            <ul className="mt-2 space-y-1.5">
              {guide.next.map((link) => (
                <li key={link.to}>
                  <Link to={link.to} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 hover:underline">
                    {link.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        </Container>
      </article>

      <CtaBand />
    </MarketingLayout>
  );
}
