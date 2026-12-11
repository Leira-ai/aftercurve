// Styling layer guards: carousel, scroll, page transitions, feedback, a11y.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const idx = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok' : 'FAIL'} ${name}`); if (!ok) fail++; };

check('version 0.8.0', pkg.version === '0.8.0');
check('carousel region with roledescription', app.includes('aria-roledescription="carousel"'));
check('carousel keyboard arrows', app.includes("e.key === 'ArrowRight'") && app.includes("e.key === 'ArrowLeft'"));
check('carousel touch swipe', app.includes('onTouchStart') && app.includes('onTouchEnd'));
check('carousel manual only, no autoplay', !app.includes('setInterval') && !app.includes('carouselPaused'));
check('carousel dots and prev next', app.includes('className="dots"') && app.includes('Previous featured covenant') && app.includes('Next featured covenant'));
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
check('footer grid', app.includes('footerGrid') && app.includes('v0.8.0'));
if (fail) { console.error(`${fail} styling checks failed`); process.exit(1); }
console.log('styling checks passed');
