import { afterEach, describe, expect, it } from 'vitest';
import { absoluteUrl, applyRouteMeta, DEFAULT_DESCRIPTION, isNoIndex, PAGE_DESCRIPTIONS } from './seo';

describe('seo', () => {
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('builds absolute URLs on the site origin', () => {
    expect(absoluteUrl('/pricing')).toBe('https://bharatsales-ai-web.vercel.app/pricing');
    expect(absoluteUrl('/')).toBe('https://bharatsales-ai-web.vercel.app/');
  });

  it('keeps the app and sign-in flows out of search', () => {
    expect(isNoIndex('/dashboard')).toBe(true);
    expect(isNoIndex('/dashboard/orders')).toBe(true);
    expect(isNoIndex('/login')).toBe(true);
    expect(isNoIndex('/pricing')).toBe(false);
    expect(isNoIndex('/')).toBe(false);
  });

  it('sets canonical, og:url, description and robots for a route', () => {
    applyRouteMeta('/pricing');
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://bharatsales-ai-web.vercel.app/pricing',
    );
    expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(
      'https://bharatsales-ai-web.vercel.app/pricing',
    );
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      PAGE_DESCRIPTIONS['/pricing'],
    );
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');

    applyRouteMeta('/dashboard/orders');
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(DEFAULT_DESCRIPTION);
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
  });
});
