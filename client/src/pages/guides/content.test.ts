// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAGE_DESCRIPTIONS } from '../../lib/seo';
import { GUIDES, guideBySlug } from './content';

const sitemap = readFileSync(fileURLToPath(new URL('../../../public/sitemap.xml', import.meta.url)), 'utf8');

describe('guides', () => {
  it('each guide has a meta description and a sitemap entry', () => {
    for (const g of GUIDES) {
      const path = `/guides/${g.slug}`;
      expect(PAGE_DESCRIPTIONS[path], path).toBe(g.description);
      expect(sitemap, path).toContain(`${path}</loc>`);
    }
    expect(sitemap).toContain('/guides</loc>');
    expect(sitemap).toContain('/tools/beat-planner</loc>');
  });

  it('keeps descriptions within what search results show', () => {
    for (const g of GUIDES) expect(g.description.length, g.slug).toBeLessThanOrEqual(170);
  });

  it('links only to internal routes', () => {
    for (const g of GUIDES) for (const l of g.next) expect(l.to.startsWith('/'), l.to).toBe(true);
  });

  it('throws for an unknown slug', () => {
    expect(() => guideBySlug('nope')).toThrow('Unknown guide');
  });
});
