// Style preview guards: ?style= opt in, picker only in preview, tokens scoped.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { parsePreviewStyle, previewDefaultTheme, resolveStyle, MAIN_STYLE, PREVIEW_STYLES } from '../src/preview.ts';

assert.equal(parsePreviewStyle('?style=konsol'), 'konsol');
assert.equal(parsePreviewStyle('?style=lembar'), 'lembar');
assert.equal(parsePreviewStyle('?style=prisma'), 'prisma');
assert.equal(parsePreviewStyle(''), null);
assert.equal(parsePreviewStyle('?style=utama'), null);
assert.equal(parsePreviewStyle('?foo=bar'), null);
assert.equal(previewDefaultTheme('konsol'), 'dark');
assert.equal(previewDefaultTheme('lembar'), 'light');
assert.equal(previewDefaultTheme('prisma'), 'dark');
assert.equal(PREVIEW_STYLES.length, 3);
assert.equal(MAIN_STYLE, 'prisma');
assert.equal(resolveStyle(''), 'prisma');
assert.equal(resolveStyle('?style=konsol'), 'konsol');
assert.equal(resolveStyle('?style=utama'), 'prisma');

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/preview.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok' : 'FAIL'} ${name}`); if (!ok) fail++; };

check('preview css imported after main css', main.indexOf("import './style.css'") < main.indexOf("import './preview.css'"));
check('picker rendered only in preview', app.includes('{previewStyle &&') && app.includes('stylePicker'));
check('prisma is the default main look', app.includes('resolveStyle(window.location.search)'));
check('faq speaks to users not judges', app.includes('Before you trade') && !app.includes('Questions judges ask'));
check('picker links to all three plus main', app.includes('?style=${s.id}') && app.includes('Tampilan utama'));
check('dataset style set from resolved style', app.includes('document.documentElement.dataset.style = activeStyle'));
for (const id of ['konsol', 'lembar', 'prisma']) {
  check(`tokens scoped ${id}`, css.includes(`[data-style="${id}"]`));
  check(`light variant ${id}`, css.includes(`[data-style="${id}"][data-theme="light"]`) || css.includes(`[data-style="${id}"][data-theme="dark"]`));
}
// Spec palette anchors (contrast computed in the spec document).
for (const hex of ['#070a0c', '#c8f169', '#fafaf6', '#2438d8', '#ffd02e', '#050816', '#6d4aff', '#22d3ee']) {
  check(`spec color ${hex}`, css.toLowerCase().includes(hex));
}
check('picker touch target 44px', /\.stylePicker a\{[^}]*min-height:44px/.test(css));
check('picker label at least 13px', /\.stylePicker\{[^}]*font-size:13px/.test(css));
check('focus ring 2px offset 2px in preview', css.includes('outline:2px solid var(--focus);outline-offset:2px'));
check('reduced motion stops prisma aurora', css.includes('prefers-reduced-motion') && css.includes('animation:none'));
check('self hosted fonts only', !css.includes('fonts.googleapis.com') && css.includes("url('/fonts/") === false && css.includes('fonts/space-grotesk.woff2'));
if (fail) { console.error(`${fail} preview checks failed`); process.exit(1); }
console.log('test-preview OK');
