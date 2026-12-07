const path = require('node:path');

// The design system's components are styled with Tailwind classes, so their
// source has to be scanned too. Resolve it through the workspace package, not
// a relative path: '../../packages/ui' matched nothing after apps/web moved
// to client/, and every class used only in @bharatsales/ui went missing.
const uiSrc = path.join(path.dirname(require.resolve('@bharatsales/ui/package.json')), 'src');

/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('@bharatsales/ui/tailwind.config')],
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
    `${uiSrc}/**/*.{js,ts,jsx,tsx}`,
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
