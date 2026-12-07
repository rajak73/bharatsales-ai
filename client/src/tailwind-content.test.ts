// @vitest-environment node
import { createRequire } from 'node:module';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const config = createRequire(import.meta.url)('../tailwind.config.cjs');

// Classes used in packages/ui/src and nowhere in client/src. Tailwind scans
// this file too, so the names are joined at runtime: written out whole, they
// would be generated from here and the test could never fail.
const UI_ONLY = [['animate', 'spin'], ['z', 'overlay']].map((parts) => parts.join('-'));

describe('tailwind content globs', () => {
  it('generate the classes that only @bharatsales/ui components use', async () => {
    const { css } = await postcss([tailwindcss(config)]).process('@tailwind utilities;', { from: undefined });
    for (const cls of UI_ONLY) expect(css).toContain(`.${cls} {`);
    // Scanning every source file takes about 1.5 s alone, and longer than
    // vitest's 5 s default while turbo runs the other workspaces' tasks.
  }, 30_000);
});
