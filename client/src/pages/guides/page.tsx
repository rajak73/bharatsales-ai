import { Link } from 'react-router-dom';
import { ArrowRight, Calculator, Clock } from 'lucide-react';
import { Container, CtaBand, MarketingLayout, SectionHeading } from '../_public/marketing';
import { GUIDES } from './content';

export default function GuidesPage() {
  return (
    <MarketingLayout>
      <section className="border-b border-border bg-background py-8 sm:py-10">
        <Container>
          <SectionHeading
            as="h1"
            eyebrow="Guides"
            title="Field sales guides for Indian distributors"
            description="Practical how-tos on beats, daily sales reports, collections, targets and attendance, written for FMCG, pharma and agri-input distribution teams."
          />
        </Container>
      </section>

      <section className="bg-white py-8 sm:py-10">
        <Container>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {GUIDES.map((g) => (
              <article key={g.slug} className="flex flex-col rounded-xl border border-border bg-white p-4 shadow-soft sm:p-5">
                <h2 className="font-display text-lg font-bold tracking-tight text-navy-900">
                  <Link to={`/guides/${g.slug}`} className="hover:text-primary-700">
                    {g.title}
                  </Link>
                </h2>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-foreground-muted">{g.description}</p>
                <p className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-foreground-subtle">
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {g.readMinutes} min read
                  </span>
                  <Link to={`/guides/${g.slug}`} className="inline-flex items-center gap-1 font-medium text-primary-700 hover:underline" aria-label={`Read: ${g.title}`}>
                    Read <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </p>
              </article>
            ))}
          </div>

          <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-strong bg-background px-4 py-5 text-center sm:flex-row sm:justify-between sm:text-left">
            <div className="flex items-start gap-3">
              <Calculator className="mt-0.5 hidden h-5 w-5 shrink-0 text-primary-600 sm:block" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-bold text-navy-900">Free beat planning calculator</h2>
                <p className="mt-1 text-sm text-foreground-muted">Work out outlets per day, beats and reps for your territory in a minute.</p>
              </div>
            </div>
            <Link to="/tools/beat-planner" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary-700 hover:underline">
              Open the calculator <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Container>
      </section>

      <CtaBand />
    </MarketingLayout>
  );
}
