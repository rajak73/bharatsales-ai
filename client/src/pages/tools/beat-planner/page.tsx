import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calculator, Clock, Copy, MapPin, MessageCircle, Route, Users } from 'lucide-react';
import { Input, buttonClassName } from '@bharatsales/ui';
import { DEFAULT_BEAT_INPUT, invalidField, planBeats, type BeatPlanInput } from '../../../lib/beatPlanner';
import { absoluteUrl } from '../../../lib/seo';
import { Container, CtaBand, MarketingLayout, SectionHeading } from '../../_public/marketing';
import { JsonLd } from '../../_public/jsonld';

const FIELDS: { key: keyof BeatPlanInput; label: string; helper: string; step?: string }[] = [
  { key: 'outlets', label: 'Outlets in the territory', helper: 'Shops, chemists or dealers your team serves.' },
  { key: 'visitsPerMonth', label: 'Visits per outlet per month', helper: '4 means once a week, 2 means every fortnight.' },
  { key: 'minutesPerVisit', label: 'Minutes inside each outlet', helper: 'Order, stock check and payment together.' },
  { key: 'minutesBetweenOutlets', label: 'Travel minutes between outlets', helper: 'Average, including parking and waiting.' },
  { key: 'hoursPerDay', label: 'Field hours per day', helper: 'Time on the road, not office time.', step: '0.5' },
  { key: 'workingDays', label: 'Working days per month', helper: 'Leave out Sundays and holidays.' },
];

const ERRORS: Record<keyof BeatPlanInput, string> = {
  outlets: 'Enter between 1 and 100,000 outlets.',
  visitsPerMonth: 'Enter between 1 and 31 visits.',
  minutesPerVisit: 'Enter between 1 and 480 minutes.',
  minutesBetweenOutlets: 'Enter between 0 and 480 minutes.',
  hoursPerDay: 'Enter between 1 and 16 hours.',
  workingDays: 'Enter between 1 and 31 days.',
};

/** WhatsApp and copy-link buttons for the result, so a manager can send the plan to their team or boss. */
function SharePlan({ text, url }: { text: string; url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonClassName({ variant: 'outline', size: 'sm', className: 'gap-1.5' })}
      >
        <MessageCircle aria-hidden="true" /> Share on WhatsApp
      </a>
      <button
        type="button"
        className={buttonClassName({ variant: 'ghost', size: 'sm', className: 'gap-1.5' })}
        onClick={() => {
          navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false));
        }}
      >
        <Copy aria-hidden="true" /> {copied ? 'Link copied' : 'Copy link'}
      </button>
    </div>
  );
}

function Result({ icon, label, value, note }: { icon: ReactNode; label: string; value: ReactNode; note: string }) {
  return (
    <div className="rounded-xl border border-border bg-white p-4 shadow-soft">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground-muted">
        <span aria-hidden="true" className="text-primary-600 [&_svg]:h-4 [&_svg]:w-4">
          {icon}
        </span>
        {label}
      </div>
      <p className="mt-1 font-display text-3xl font-bold tracking-tight text-navy-900">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-foreground-subtle">{note}</p>
    </div>
  );
}

export default function BeatPlannerPage() {
  const [values, setValues] = useState<Record<keyof BeatPlanInput, string>>(
    () => Object.fromEntries(Object.entries(DEFAULT_BEAT_INPUT).map(([k, v]) => [k, String(v)])) as Record<keyof BeatPlanInput, string>,
  );

  const input = useMemo(
    () => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim() === '' ? Number.NaN : Number(v)])) as unknown as BeatPlanInput,
    [values],
  );
  const bad = invalidField(input);
  const plan = planBeats(input);

  return (
    <MarketingLayout>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: 'Beat planning calculator',
          url: absoluteUrl('/tools/beat-planner'),
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Any',
          description: 'Free calculator for field sales managers: outlets per day, number of beats and reps needed for a territory.',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
        }}
      />

      <section className="border-b border-border bg-background py-8 sm:py-10">
        <Container>
          <SectionHeading
            as="h1"
            eyebrow="Free tool"
            title="Beat planning calculator"
            description="Find out how many outlets a rep can cover in a day, how many beats your territory needs, and how many reps keep every outlet on schedule. No sign-up needed."
          />
        </Container>
      </section>

      <section className="bg-white py-8 sm:py-10">
        <Container className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <form aria-label="Territory details" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()}>
            {FIELDS.map((f) => (
              <Input
                key={f.key}
                id={`beat-${f.key}`}
                type="number"
                inputMode="decimal"
                min={0}
                step={f.step ?? '1'}
                label={f.label}
                helperText={bad === f.key ? undefined : f.helper}
                error={bad === f.key ? ERRORS[f.key] : undefined}
                value={values[f.key]}
                onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
              />
            ))}
          </form>

          <div aria-live="polite">
            {plan ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Result icon={<MapPin />} label="Outlets per rep per day" value={plan.outletsPerDay} note="Field minutes divided by visit plus travel time." />
                <Result icon={<Route />} label="Beats needed" value={plan.beats} note={`Each beat is one day's route of about ${plan.outletsPerBeat} outlets.`} />
                <Result icon={<Users />} label="Reps needed" value={plan.repsNeeded} note={`${plan.repDaysPerMonth} rep-days a month across ${Math.floor(input.workingDays)} working days.`} />
                <Result icon={<Calculator />} label="Outlet visits per month" value={plan.visitsPerMonthTotal.toLocaleString('en-IN')} note="The whole team, at the visit frequency above." />
                <div className="sm:col-span-2">
                  <SharePlan
                    text={`Beat plan for ${Math.ceil(input.outlets)} outlets: ${plan.outletsPerDay} outlets per rep per day, ${plan.beats} beats, ${plan.repsNeeded} reps needed. Free calculator:`}
                    url={absoluteUrl('/tools/beat-planner')}
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-dashed border-border-strong bg-background p-4 text-sm text-foreground-muted">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" aria-hidden="true" />
                {bad ? 'Fix the highlighted field to see your plan.' : 'One visit plus travel takes longer than the working day. Lower the minutes or raise the field hours.'}
              </div>
            )}
            <p className="mt-4 text-xs leading-relaxed text-foreground-subtle">
              This is a starting point. Real beats also depend on outlet size, road conditions and which outlets need more time, so check the first week&apos;s actual visits and adjust.
            </p>
          </div>
        </Container>
      </section>

      <section className="border-t border-border bg-background py-8 sm:py-10">
        <Container className="max-w-3xl">
          <h2 className="font-display text-xl font-bold tracking-tight text-navy-900">How the calculator works</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-gray-700 sm:text-base">
            <li>Field hours times 60, divided by minutes per visit plus travel minutes, gives the outlets one rep can cover in a day.</li>
            <li>Total outlets divided by outlets per day, rounded up, gives the number of beats. Each beat is one day&apos;s route.</li>
            <li>Beats times visits per outlet per month gives the rep-days needed. Divided by working days and rounded up, that is the number of reps.</li>
          </ol>
          <p className="mt-4 text-sm leading-relaxed text-gray-700 sm:text-base">
            Want the reasoning behind each number and how to group outlets into beats?{' '}
            <Link to="/guides/beat-planning" className="font-medium text-primary-700 hover:underline">
              Read the beat planning guide
            </Link>
            .
          </p>
          <div className="mt-5">
            <Link to="/features" className={buttonClassName({ variant: 'outline', className: 'gap-2' })}>
              See how BharatSales AI runs beats <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        </Container>
      </section>

      <CtaBand
        title="Turn this plan into real beats"
        description="Create beats from your outlet list, assign them to reps, and see check-ins on a live map. Reps book orders offline on the Android app."
      />
    </MarketingLayout>
  );
}
