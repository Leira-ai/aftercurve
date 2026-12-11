// Styling layer guards: carousel, scroll, page transitions, feedback, a11y.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/chart.tsx', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/icons.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const idx = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok' : 'FAIL'} ${name}`); if (!ok) fail++; };

check('version 0.14.0', pkg.version === '0.14.0');
check('carousel region with roledescription', app.includes('aria-roledescription="carousel"'));
check('carousel keyboard arrows', app.includes("e.key === 'ArrowRight'") && app.includes("e.key === 'ArrowLeft'"));
check('carousel scroll snap rail', css.includes('scroll-snap-type:x mandatory'));
check('carousel manual only, no autoplay', !app.includes('setInterval') && !app.includes('carouselPaused'));
check('carousel dots and prev next', app.includes('className="dots"') && app.includes('Previous featured launch') && app.includes('Next featured launch'));
check('reduced motion respected in css', css.includes('prefers-reduced-motion'));
check('scroll progress bar', app.includes('scrollProgress') && css.includes('.scrollProgress'));
check('themed scrollbar', css.includes('::-webkit-scrollbar-thumb') && css.includes('scrollbar-color'));
check('reveal on scroll observer', app.includes('IntersectionObserver') && css.includes('.reveal.inView'));
check('back to top', app.includes('backTop') && app.includes('Back to top'));
check('view transitions page change', app.includes('startViewTransition') && css.includes('::view-transition-new(root)'));
check('nav direction aware', app.includes('data-nav-dir') || app.includes('dataset.navDir'));
check('toast feedback', app.includes('className="toast"') && app.includes('aria-live="polite"'));
check('score modal dialog', app.includes('<dialog') && css.includes('.modal::backdrop'));
check('tooltip data-tip', app.includes('data-tip=') && css.includes('[data-tip]:hover:after'));
check('faq accordion', app.includes('className="faq"') && css.includes('.faq summary'));
check('lp sliders', app.includes('type="range"') && css.includes('sliderRow'));
check('breadcrumb', app.includes('breadcrumb'));
check('skip link', app.includes('skipLink') && app.includes('Skip to content'));
check('selection themed', css.includes('::selection'));
check('focus visible', css.includes(':focus-visible'));
check('print styles', css.includes('@media print'));
check('reduced motion block', css.includes('@media(prefers-reduced-motion:reduce)'));
check('favicon and manifest', idx.includes('favicon.svg') && idx.includes('site.webmanifest'));
check('og image large card', idx.includes('og.png') && idx.includes('summary_large_image'));
check('theme color both modes', (idx.match(/theme-color/g) || []).length >= 2);
check('footer grid', app.includes('footerGrid') && app.includes('v0.14.0'));
check('plain hero launchpad', app.includes('Token launchpad') && app.includes('no real money'));
check('score label attached', app.includes('higher means more is locked'));
check('human status labels', app.includes('Selling on launch curve') && app.includes('Pool open'));
check('no raw symbol fallback', app.includes('Token name still reading'));
check('toast live region permanent', app.includes('toastLive'));
check('accounts changed listener', app.includes('accountsChanged') && app.includes('chainChanged'));
check('theme toggle icon only', app.includes('themeToggle') && !app.includes("{theme === 'dark' ? 'Light' : 'Dark'}") && app.includes('aria-label={`Switch to'));
check('chart purpose plain', app.includes('One road: people buy'));
check('milestone rail no text table', app.includes('milestoneRail') && !app.includes('Chart numbers as text'));
check('theme icon lucide vendored', app.includes('Lucide') && app.includes('cx="12" cy="12" r="4"'));
check('log scale declared', app.includes('log scale'));
check('alloc donut cards', app.includes('allocDonut') && app.includes('Locked for good'));
check('theme icon square locked', css.includes('.themeIcon{width:24px;height:24px;aspect-ratio:1/1'));
check('wallet panel', app.includes('walletPanel') && app.includes('Disconnect in this app'));
check('create name empty', app.includes("useState('')") && !app.includes("useState('Aftercurve')"));
if (fail) { console.error(`${fail} styling checks failed`); process.exit(1); }
console.log('styling checks passed');
