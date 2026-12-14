/**
 * Search and sharing metadata for the public site.
 *
 * index.html carries the static tags that social crawlers read (they do not
 * run JavaScript). This module keeps the canonical URL, og:url and the meta
 * description in step with the current route, which Google does read after
 * rendering the page.
 */

const DEFAULT_SITE_URL = 'https://bharatsales-ai-web.vercel.app';

/** Public origin of the deployed web client, without a trailing slash. */
export const SITE_URL = (
  import.meta.env.VITE_SITE_URL || DEFAULT_SITE_URL
).replace(/\/+$/, '');

export const DEFAULT_DESCRIPTION =
  'Field sales and distributor management for Indian FMCG and pharma: beats, offline order booking, GPS check-ins, live map, collections and GST, with a web dashboard and an Android app.';

/** Descriptions for the marketing pages; other routes use DEFAULT_DESCRIPTION. */
export const PAGE_DESCRIPTIONS: Record<string, string> = {
  '/features':
    'Beat planning, offline order booking, GPS check-ins, a live team map, collections, returns, targets and incentives in one field sales app for Indian distributors.',
  '/industries':
    'BharatSales AI for FMCG, pharma, agri-inputs and consumer durables distribution teams across India.',
  '/pricing':
    'Simple monthly plans per organisation in rupees, with GST-ready invoicing. Compare BharatSales AI plans and start free.',
  '/contact': 'Talk to the BharatSales AI team about a demo, pricing or moving your field sales team over.',
  '/signup': 'Create a BharatSales AI account for your distribution business.',
  '/tools/beat-planner':
    'Free beat planning calculator: find outlets per rep per day, the number of beats and the reps your territory needs. No sign-up.',
  '/guides':
    'Practical field sales guides for Indian distributors: beat planning, daily sales reports, collections, targets and incentives, and field attendance.',
  '/guides/beat-planning':
    'A step-by-step way to group outlets into daily beats, set visit frequency and work out how many reps a territory needs, with a free calculator.',
  '/guides/daily-sales-report-format':
    'What a daily sales report should contain, a simple DSR format you can copy, and how to get reps to fill it in every day without chasing them.',
  '/guides/distributor-collections':
    'Practical steps for distributors and field teams to reduce outlet dues: credit limits, visible outstanding at each visit, receipts on the spot and a weekly review.',
  '/guides/sales-targets-and-incentives':
    'How to pick target metrics, split a monthly target across reps, track the daily run rate and design incentive slabs that reward collections, not just sales.',
  '/guides/field-staff-attendance':
    'A practical way to track when field reps start and end their day, using GPS location, phone time checks and an optional selfie, and what to do about fake GPS apps.',
};

/** Routes that should stay out of search results (sign-in flows and the app itself). */
const NOINDEX_PREFIXES = [
  '/dashboard',
  '/login',
  '/onboarding',
  '/invite',
  '/device-verify',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  '/force-password-reset',
];

export function isNoIndex(path: string): boolean {
  return NOINDEX_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

/** Absolute URL on SITE_URL for a path such as "/pricing". */
export function absoluteUrl(path: string): string {
  return new URL(path, `${SITE_URL}/`).toString();
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href: string) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/** Applies canonical, og:url, description and robots for a route path. */
export function applyRouteMeta(path: string) {
  const url = absoluteUrl(path);
  const description = PAGE_DESCRIPTIONS[path] ?? DEFAULT_DESCRIPTION;
  setCanonical(url);
  setMeta('property', 'og:url', url);
  setMeta('name', 'description', description);
  setMeta('property', 'og:description', description);
  setMeta('name', 'twitter:description', description);
  setMeta('name', 'robots', isNoIndex(path) ? 'noindex, nofollow' : 'index, follow');
}

/**
 * Loads Google Analytics 4 when VITE_GA_MEASUREMENT_ID is set at build time.
 * GA4's enhanced measurement records route changes in this single-page app on
 * its own, so no per-route call is needed. Does nothing when the id is unset.
 */
export function loadAnalytics() {
  const id = import.meta.env.VITE_GA_MEASUREMENT_ID;
  if (!id || !/^G-[A-Z0-9]+$/.test(id) || typeof document === 'undefined') return;
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.appendChild(s);
  const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
  w.dataLayer = w.dataLayer || [];
  w.gtag = function gtag() {
    // gtag.js expects the arguments object itself, not an array copy.
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer.push(arguments);
  };
  w.gtag('js', new Date());
  w.gtag('config', id);
}
