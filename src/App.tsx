import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  FACTORY, FEE_POLICY, LOCK_FACTORY, REGISTRY, WETH, ZERO,
  addrUrl, isAddress, short, sleep, txUrl, type Address, type Hex,
} from './constants';
import { formatEther, formatUnits } from './format';
import { PRESETS, covenantFacts, type CovenantInput } from './covenantFacts';
import { covenantScore, covenantSummary } from './score';
import { promiseStatuses } from './status';
import { buildUnlockIcs, unlockBoard, unlockReminderText } from './unlock';
import { buildCovenantUrl, parseCovenantLink } from './link';
import { isNonZeroAddress, sanitizeStoredTreasury } from './address';
import { compareRows, toggleCompare } from './compare';
import { resolveTheme, type ThemeChoice } from './theme';
import { PREVIEW_STYLES, parsePreviewStyle, previewDefaultTheme, resolveStyle } from './preview';

// viem + Ammora SDK + chain clients: lazy chunk, loaded on first chain use.
let heavyCache: Promise<any> | null = null;
const heavy = () => (heavyCache ??= import('./heavy'));

type Launch = { token: Address; curve: Address; configId: string; creator: Address; block: string; name?: string; symbol?: string; decimals?: number; status?: number; progressBps?: number; facts?: any; quoteReserve?: string; threshold?: string; readState?: 'reading' | 'read' | 'failed'; factsState?: 'reading' | 'read' | 'none' | 'failed' };
type LogLine = { text: string; hash?: string; ok?: boolean; at?: number };

// Filled from the verified testnet run in scripts/proof.json. Empty until then.
const DEMO = { token: '0xdFD5CD0ED1C30FD81768863de2dDeB1CccD63AEc', curve: '0x7dDDFD949Bf97DE4f06d92ac363e99b1Fe188e35', configId: '186', creator: '0x1346479278d70C4FBaC34814Aa1011811A5Cd735', treasury: '0x1Db6CbD44eb1b5fC429df122Fd2f7bD40BA283b7', lock: '0x4f61B4c08caf37B69B11db9522Afca632823f09d', symbol: 'ACURVE', name: 'Aftercurve' };

function load<T>(k: string, d: T): T { try { const v = localStorage.getItem('aftercurve:' + k); return v ? JSON.parse(v) : d; } catch { return d; } }
function save(k: string, v: unknown) { try { localStorage.setItem('aftercurve:' + k, JSON.stringify(v)); } catch { /* cache only */ } }
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 4 });
const STATUS = ['Not started yet', 'Selling on launch curve', 'Ready to open pool', 'Pool open'];
const SCORE_LABEL = 'Score is out of 100. Higher means more is locked. It is not a safety guarantee.';
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* Human numbers first; raw units live in detail disclosures only. */
function humanUnits(v: bigint, decimals: number): string {
  const raw = formatUnits(v, decimals);
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (n !== 0 && Math.abs(n) < 0.000001) return '<0.000001';
  return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 6 });
}
const humanEth = (v: bigint) => humanUnits(v, 18);
function humanStr(raw: string): string {
  if (!raw) return '0';
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (n !== 0 && Math.abs(n) < 0.000001) return '<0.000001';
  return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 6 });
}
const bpsPct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
const fmtDate = (sec: number) => new Date(sec * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
const launchTitle = (l: Launch) => l.symbol || (l.readState === 'failed' ? 'Token name could not be read' : 'Token name still reading');
const covenantUrlFor = (l: { token: string; curve: string; configId: string }) =>
  buildCovenantUrl(window.location.origin + window.location.pathname, l);
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }
}
const fromLink = (): Launch | null => {
  const link = parseCovenantLink(window.location.hash, window.location.search);
  return link ? { token: link.token as Address, curve: link.curve as Address, configId: link.configId, creator: ZERO, block: '' } : null;
};

type View = 'discover' | 'create' | 'token' | 'unlocks' | 'portfolio';

/* Visual identity: the curve rises, then settles into the seal point of the promise. */
function useCountUp(target: number, ms = 900) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setValue(target); return; }
    let raf = 0; const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function ScoreRing({ score, size = 76, label = 'Score' }: { score: number; size?: number; label?: string }) {
  const shown = Math.max(0, Math.min(100, Math.round(score)));
  const r = 30; const c = 2 * Math.PI * r;
  return (
    <div className="scoreRing" style={{ width: size, height: size }} role="img" aria-label={`${label} ${Math.round(score)} of 100`}>
      <svg viewBox="0 0 72 72" aria-hidden="true">
        <circle className="ringTrack" cx="36" cy="36" r={r} />
        <circle className="ringValue" cx="36" cy="36" r={r} strokeDasharray={c} strokeDashoffset={c - (c * shown) / 100} />
      </svg>
      <span className="ringNum">{shown}</span>
    </div>
  );
}

function Progress({ pct, label }: { pct: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <span className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
      <span className="progressFill" style={{ width: `${clamped}%` }} />
    </span>
  );
}

/* Allocation band: segment widths are exactly the percentages. Labels live
   in the legend under the band, never inside a segment, so a small share
   stays visible and text can never stretch a segment. Patterns differ too,
   so meaning does not rely on colour alone. */
function AllocBar({ locked, vesting, unlocked, example = false }: { locked: number; vesting: number; unlocked: number; example?: boolean }) {
  const total = locked + vesting + unlocked || 1;
  const w = (v: number) => `${(v / total) * 100}%`;
  return (<>
    <div className="allocBar" role="img" aria-label={`${example ? 'Example split' : 'Liquidity split'}: ${fmt(locked)} percent locked for good, ${fmt(vesting)} percent released over time, ${fmt(unlocked)} percent free`}>
      <span className="alloc locked" style={{ width: w(locked) }} />
      <span className="alloc vesting" style={{ width: w(vesting) }} />
      <span className="alloc open" style={{ width: w(unlocked) }} />
    </div>
    <ul className="allocLegend">
      <li><span className="swatch locked" aria-hidden="true" />Locked for good <b>{fmt(locked)}%</b></li>
      <li><span className="swatch vesting" aria-hidden="true" />Released over time <b>{fmt(vesting)}%</b></li>
      <li><span className="swatch open" aria-hidden="true" />Free <b>{fmt(unlocked)}%</b></li>
    </ul>
  </>);
}

/* Covenant curve chart: price is a formula of progress, graduation is a
   threshold, and the covenant allocation sits under the axis. Scrub it. */
function CovenantCurveChart({ initialPct = 72, title = 'Example: how graduation works', example = true, alloc, statusLabel }: {
  initialPct?: number | null; title?: string; example?: boolean;
  alloc?: { locked: number; vesting: number; unlocked: number } | null; statusLabel?: string;
}) {
  const [scrubPct, setScrubPct] = useState(72);
  const pct = example ? scrubPct : (initialPct === null || initialPct === undefined ? null : Math.max(0, Math.min(100, initialPct)));
  const W = 440, H = 330, L = 46, R = 414, T = 32, B = 252;
  const priceAt = (p: number) => Math.pow(1 / (1 - 0.86 * p), 2);
  const maxLog = Math.log10(priceAt(1));
  const x = (p: number) => L + p * (R - L);
  const y = (p: number) => B - (Math.log10(priceAt(p)) / maxLog) * (B - T);
  const pts = Array.from({ length: 41 }, (_, i) => i / 40);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join(' ');
  const area = `${line} L${R} ${B} L${L} ${B} Z`;
  const p = (pct ?? 0) / 100;
  const stage = statusLabel ?? (pct === null ? 'Reading how close this token is to opening its pool'
    : pct >= 100 ? 'Pool open' : pct >= 80 ? 'Close to opening its pool' : 'Selling on launch curve');
  const readout = pct === null
    ? 'Reading this token from chain. No progress number is shown until it is read.'
    : `${Number(pct.toFixed(2))}% of the way to opening the pool. Price about ${priceAt(p).toFixed(1)}x the launch price. ${stage}.`;
  const split = alloc ?? (example ? { locked: 60, vesting: 35, unlocked: 5 } : null);
  return (
    <div className="heroArt chartPanel">
      <div className="chartHead">
        <span className="chartTitle">{title}</span>
        <span className="chartReadout" aria-live="polite">{readout}</span>
      </div>
      <p className="chartPurpose">What this shows: the line is the price. It rises as people buy, and at the right edge the pool opens. The band under it is where the liquidity goes, fixed before the first sale.</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price curve chart. ${readout}`}>
        <defs>
          <linearGradient id="chartGrad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" className="gradA" /><stop offset="62%" className="gradB" /><stop offset="100%" className="gradC" />
          </linearGradient>
          <linearGradient id="chartArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="areaA" /><stop offset="100%" className="areaB" />
          </linearGradient>
        </defs>
        {[1, 2, 4, 8, 16, 32].map((v) => {
          const gy = B - (Math.log10(v) / maxLog) * (B - T);
          return (<g key={v}><line className="gridLine" x1={L} x2={R} y1={gy} y2={gy} /><text className="axisLabel" x={L - 8} y={gy + 4} textAnchor="end">{v}x</text></g>);
        })}
        <path className="curveArea" d={area} fill="url(#chartArea)" />
        <line className="thresholdLine" x1={R} x2={R} y1={T - 8} y2={B} />
        <path className="chartCurve" d={line} stroke="url(#chartGrad)" />
        {pct !== null && (<>
          <line className="crossLine" x1={x(p)} x2={x(p)} y1={y(p)} y2={B} />
          <circle className="chartDot" cx={x(p)} cy={y(p)} r="7" />
        </>)}
        <g className="sealGroup chartSeal">
          <circle className="sealPulse" cx={R} cy={y(1)} r="16" />
          <circle className="sealCore" cx={R} cy={y(1)} r="10" />
          <path className="sealCheck" d={`M${R - 5} ${y(1)} l4 4 l7 -8`} />
        </g>
        <text className="axisLabel strong" x={L} y={B + 22}>launch</text>
        <text className="axisLabel" x={(L + R) / 2} y={B + 22} textAnchor="middle">money in the curve</text>
        <text className="axisLabel strong thresholdLabel" x={R} y={B + 22} textAnchor="end">pool opens</text>
        <text className="axisLabel" x={L} y={20}>price vs launch, log scale</text>
        <text className="axisLabel strong thresholdLabel" x={R - 18} y={20} textAnchor="end">pool opens here</text>
      </svg>
      {example && (
        <label className="scrubLabel">Drag to see the price as pool opening gets closer
          <input className="scrub" type="range" min={0} max={100} step={1} value={scrubPct} aria-label="Example progress toward opening the pool, percent" onChange={(e) => setScrubPct(Number(e.target.value))} />
        </label>
      )}
      {split ? (<>
        <AllocBar locked={split.locked} vesting={split.vesting} unlocked={split.unlocked} example={example} />
        <p className="chartNote">{example ? 'Example split only. Every token carries its own split, fixed before the first sale.' : 'This split was fixed before the first sale and cannot be changed.'}</p>
      </>) : <p className="chartNote">Launch rules could not be read yet, so no split is shown for this token.</p>}
    </div>
  );
}

function FieldError({ msg }: { msg?: string }) {
  return msg ? <span className="fieldError" data-field-error role="alert">{msg}</span> : null;
}
function EmptyCurve({ text }: { text: string }) {
  return (
    <div className="emptyState">
      <svg viewBox="0 0 220 90" aria-hidden="true">
        <path className="emptyPath" d="M12 74 C70 74 96 62 124 38 C150 16 178 12 208 12" />
        <circle className="sealCore" cx="208" cy="12" r="6" />
      </svg>
      <p className="sub">{text}</p>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<View>(() => fromLink() ? 'token' : 'discover');
  // Prisma Malam is the main look (Leira, 11 Dec 2026). An explicit
  // ?style=... opens a comparison preview with the picker instead.
  const previewStyle = parsePreviewStyle(window.location.search);
  const activeStyle = resolveStyle(window.location.search);
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => previewStyle ? previewDefaultTheme(previewStyle) : load('theme', 'dark'));
  const [systemDark, setSystemDark] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const theme = resolveTheme(themeChoice, systemDark);
  useEffect(() => {
    document.documentElement.dataset.style = activeStyle;
  }, [activeStyle]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [theme]);
  const toggleTheme = () => { const next: ThemeChoice = theme === 'dark' ? 'light' : 'dark'; setThemeChoice(next); if (!previewStyle) save('theme', next); };
  const [account, setAccount] = useState<Address | ''>('');
  const [walletChain, setWalletChain] = useState('');
  const [walletPanel, setWalletPanel] = useState(false);
  const walletRef = useRef<any>(null);
  const [block, setBlock] = useState('');
  const [launches, setLaunches] = useState<Launch[]>(() => load('launches', []));
  const [discovering, setDiscovering] = useState(false);
  const [stageFilter, setStageFilter] = useState<'all' | 'trading' | 'near' | 'ready' | 'migrated' | 'covenant' | 'watching'>('all');
  const [compare, setCompare] = useState<string[]>(() => load('compare', []));
  const [createStep, setCreateStep] = useState<number>(1);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'new' | 'progress' | 'score'>('new');
  const [copiedKey, setCopiedKey] = useState('');
  const [toast, setToast] = useState('');
  const [railIdx, setRailIdx] = useState(0);
  const railRef = useRef<HTMLDivElement>(null);
  const [showAllLaunches, setShowAllLaunches] = useState(false);
  const [detailOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth > 820);
    const [scrollPct, setScrollPct] = useState(0);
  const [showTop, setShowTop] = useState(false);
  const scoreDialogRef = useRef<HTMLDialogElement>(null);
  const showToast = (msg: string) => setToast(msg);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3400); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName)) { e.preventDefault(); document.getElementById('launchSearch')?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [watch, setWatch] = useState<string[]>(() => load('watch', []));
  const [watchSeen, setWatchSeen] = useState<Record<string, number>>(() => load('watchSeen', {}));
  const [selected, setSelected] = useState<Launch | null>(() => fromLink());
  const [tokenMeta, setTokenMeta] = useState<{ name?: string; symbol?: string; decimals?: number }>({});
  const [log, setLog] = useState<LogLine[]>(() => load('log', []));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const [tokenName, setTokenName] = useState('');
  const [tokenSymbol, setTokenSymbol] = useState('');
  const [treasury, setTreasury] = useState<string>(() => sanitizeStoredTreasury(load('treasury', ''), DEMO.treasury));
  const [cov, setCov] = useState<CovenantInput>(() => load('cov', {
    treasury: ZERO as Address, supplyTokens: 20000000, salePct: 50, lockedPct: 5,
    cliffPctOfLocked: 10, vestPeriods: 9, vestFreqHours: 1, vestCliffHours: 0.02,
    creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100,
    lp: { partnerUnlocked: 5, partnerLocked: 40, creatorLocked: 20, partnerVesting: 10, creatorVesting: 25 },
    lpVestPeriods: 10, lpVestFreqHours: 1, lpVestCliffHours: 0.17,
  }));
  const [reuseConfigId, setReuseConfigId] = useState('');
  const [reusePreview, setReusePreview] = useState<{ id: string; facts: any; enabled: boolean } | null>(null);

  const [curveState, setCurveState] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [progress, setProgress] = useState<any>(null);
  const [poolState, setPoolState] = useState<any>(null);
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amount, setAmount] = useState('0.002');
  const [quote, setQuote] = useState<any>(null);
  const [balances, setBalances] = useState<{ eth: string; weth: string; token: string }>({ eth: '', weth: '', token: '' });
  const [claimable, setClaimable] = useState<any>(null);
  const [claimableFor, setClaimableFor] = useState('');
  const [curveStateFor, setCurveStateFor] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const selectedRef = useRef<Launch | null>(null);
  const lockReadForRef = useRef('');
  const [delegate, setDelegate] = useState('');
  const [lockAddr, setLockAddr] = useState<string>(() => load('lock', DEMO.lock));
  const [lockState, setLockState] = useState<any>(null);
  const [savedLocks, setSavedLocks] = useState<string[]>(() => load('locks', DEMO.lock ? [DEMO.lock] : []));
  const [newLock, setNewLock] = useState({ recipient: '', amount: '1000', cliffMinutes: '1', periods: '9', freqMinutes: '10' });

  const say = (text: string, hash?: string, ok = true) => setLog((l) => {
    if (l[0] && l[0].text === text && l[0].hash === hash) return l;
    const next = [{ text, hash, ok, at: Date.now() }, ...l].slice(0, 40); save('log', next); return next;
  });
  const fail = (e: any) => {
    const raw = e?.shortMessage || e?.message || String(e);
    const m = /user rejected|denied/i.test(raw) ? 'You cancelled that in your wallet. Nothing was sent.'
      : /insufficient funds/i.test(raw) ? 'Not enough testnet funds in that wallet for this action.'
      : /http request failed|fetch failed|network|timed out|timeout/i.test(raw) ? 'Could not read the chain just now. Check your connection, then refresh.'
      : /no browser wallet/i.test(raw) ? raw
      : raw.length > 220 ? 'That did not go through. Check your wallet and connection, then try again. Detail is in the receipts log.'
      : raw;
    setError(m); say(raw, undefined, false);
  };
  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setError(''); try { await fn(); } catch (e) { fail(e); } finally { setBusy(''); } };
  const needWallet = () => { if (!account || !walletRef.current) throw new Error('Connect your wallet first.'); };

  const [preview, setPreview] = useState<{ ok: true; built: any } | { ok: false; error: string }>({ ok: false, error: 'Loading the launch builder…' });
  useEffect(() => {
    if (view !== 'create') return;
    let live = true;
    import('./covenant').then(({ buildCovenant }) => {
      if (!live) return;
      try {
        const t = isNonZeroAddress(treasury) ? (treasury.trim() as Address) : ZERO;
        setPreview({ ok: true, built: buildCovenant({ ...cov, treasury: t }) });
      } catch (e: any) { setPreview({ ok: false, error: e?.message || String(e) }); }
    }).catch((e: any) => { if (live) setPreview({ ok: false, error: e?.message || String(e) }); });
    return () => { live = false; };
  }, [cov, treasury, account, view]);

  const discover = useCallback(async () => {
    const { publicClient, ammoraLaunchFactoryV4Abi, AmmoraV4LaunchCurveClient, erc20Abi, getAmmoraV4ConfigAtBlock } = await heavy();
    setDiscovering(true);
    try {
      const head = await publicClient.getBlockNumber();
      setBlock(head.toString());
      const ev: any = (ammoraLaunchFactoryV4Abi as unknown as any[]).find((x) => x.name === 'LaunchCreated');
      let found: Launch[] = [];
      for (let i = 0; i < 6; i++) {
        const to = head - BigInt(i) * 10000n;
        const part: any[] = await publicClient.getLogs({ address: FACTORY, event: ev, fromBlock: to - 9999n, toBlock: to });
        found = part.map((l): Launch => ({ token: l.args.token, curve: l.args.curve, configId: l.args.configId.toString(), creator: l.args.creator, block: l.blockNumber.toString(), readState: 'reading', factsState: 'reading' })).concat(found);
        if (found.length >= 24) break;
        await sleep(300);
      }
      found = found.slice(-24).reverse();
      // Immutable facts (token name, symbol, decimals, locked rules) never
      // change, so a cached read is shown at once and never refetched.
      // Only status and progress are live, and those refresh in parallel.
      const cached = new Map<string, Launch>((load('launches', []) as Launch[]).map((l) => [l.curve.toLowerCase(), l]));
      for (const l of found) {
        const c = cached.get(l.curve.toLowerCase());
        if (c && c.configId === l.configId) {
          l.name = c.name; l.symbol = c.symbol; l.decimals = c.decimals;
          l.facts = c.facts; l.factsState = c.facts ? c.factsState : 'reading';
          l.status = c.status; l.progressBps = c.progressBps;
          l.quoteReserve = c.quoteReserve; l.threshold = c.threshold;
        }
      }
      if (found.length) setLaunches([...found]);
      const enrichOne = async (l: Launch) => {
        const curve = new AmmoraV4LaunchCurveClient(publicClient as any, l.curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
        const jobs: Promise<void>[] = [];
        if (!l.symbol) jobs.push((async () => {
          const [name, symbol, decimals] = await Promise.all([
            publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'name' }),
            publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'symbol' }),
            publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'decimals' }),
          ]);
          l.name = name; l.symbol = symbol; l.decimals = decimals;
        })());
        jobs.push((async () => {
          const st: any = await curve.getStateAtBlock(head);
          l.status = st.status; l.quoteReserve = st.quoteReserve.toString(); l.threshold = st.migrationQuoteThreshold.toString();
        })());
        jobs.push((async () => { l.progressBps = (await curve.getMigrationProgressAtBlock(head)).progressBps; })());
        if (!l.facts && l.configId !== '6') jobs.push((async () => {
          const cfg: any = await getAmmoraV4ConfigAtBlock(publicClient as any, REGISTRY, BigInt(l.configId), head);
          const f = covenantFacts(cfg.config);
          l.facts = { ...f, lockedTotal: f.lockedTotal.toString() };
          l.factsState = f.hasCovenant ? 'read' : 'none';
        })());
        else if (l.configId === '6' && !l.facts) l.factsState = 'failed';
        const settled = await Promise.allSettled(jobs);
        const failed = settled.some((r) => r.status === 'rejected');
        if (!failed) { l.readState = 'read'; if (l.facts && l.factsState === 'reading') l.factsState = l.facts.hasCovenant ? 'read' : 'none'; }
        else { l.readState = 'failed'; if (!l.facts) l.factsState = 'failed'; }
      };
      const runQueue = async (queue: Launch[]) => {
        for (let i = 0; i < queue.length; i += 4) {
          await Promise.all(queue.slice(i, i + 4).map(enrichOne));
          setLaunches([...found]);
        }
      };
      await runQueue(found);
      const retry = found.filter((l) => l.readState === 'failed');
      if (retry.length) { await sleep(600); await runQueue(retry); }
      if (found.length) { setLaunches([...found]); save('launches', found); }
    } catch (e) { fail(e); } finally { setDiscovering(false); }
  }, []);

  useEffect(() => { discover(); }, [discover]);
  useEffect(() => {
    if (!selected && DEMO.curve) setSelected({ token: DEMO.token as Address, curve: DEMO.curve as Address, configId: DEMO.configId, creator: DEMO.creator as Address, block: '', name: DEMO.name, symbol: DEMO.symbol, decimals: 9 });
  }, []); // eslint-disable-line
  useEffect(() => {
    const onHash = () => { const linked = fromLink(); if (linked) { clearTokenState(); setSelected(linked); setView('token'); window.scrollTo({ top: 0 }); } };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const clearTokenState = () => {
    setCurveState(null); setCurveStateFor(''); setConfig(null); setProgress(null);
    setPoolState(null); setClaimable(null); setClaimableFor(''); setQuote(null);
    setTokenMeta({}); setBalances({ eth: '', weth: '', token: '' });
  };
  const selectLaunch = (l: Launch) => {
    clearTokenState();
    setSelected(l); setView('token'); window.scrollTo({ top: 0 });
    window.history.replaceState(null, '', covenantUrlFor(l));
  };
  const copyCovenantLink = async (l: Launch) => {
    const ok = await copyText(covenantUrlFor(l));
    setCopiedKey(ok ? `link:${l.curve}` : '');
    if (ok) { say(`Public link copied for ${l.symbol || 'this token'}. It opens this token signed out, no wallet needed.`); showToast('Token link copied. It opens signed out.'); }
  };

  const refreshCurve = useCallback(async (l: Launch) => {
    const { publicClient, AmmoraV4LaunchCurveClient, ARLClient, erc20Abi, feeVaultAbi, getAmmoraV4ConfigAtBlock } = await heavy();
    const head = await publicClient.getBlockNumber();
    setBlock(head.toString());
    const curve = new AmmoraV4LaunchCurveClient(publicClient as any, l.curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
    const st: any = await curve.getStateAtBlock(head);
    if (selectedRef.current && selectedRef.current.curve !== l.curve) return { head, st };
    setCurveState(st); setCurveStateFor(l.curve);
    if (!l.symbol) {
      try {
        const [name, symbol, decimals] = await Promise.all([
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'name' }),
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'symbol' }),
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'decimals' }),
        ]);
        setTokenMeta({ name, symbol, decimals });
      } catch { setTokenMeta({}); }
    } else setTokenMeta({ name: l.name, symbol: l.symbol, decimals: l.decimals });
    try { setProgress(await curve.getMigrationProgressAtBlock(head)); } catch { setProgress(null); }
    try { const cfg: any = await getAmmoraV4ConfigAtBlock(publicClient as any, REGISTRY, BigInt(l.configId), head); setConfig(cfg); } catch { setConfig(null); }
    if (st.status === 3 && st.canonicalPool !== ZERO) {
      try { setPoolState(await new ARLClient(publicClient as any, st.canonicalPool, 'concentrated').getPoolState()); } catch { setPoolState(null); }
    } else setPoolState(null);
    if (account) {
      const [eth, weth, tok] = await Promise.all([
        publicClient.getBalance({ address: account }),
        publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
        publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
      ]);
      setBalances({ eth: formatEther(eth), weth: formatEther(weth), token: formatUnits(tok, l.decimals ?? 9) });
      const who: [string, Address][] = [['you', account], ['creator', st.creator], ['partner', st.partnerRecipient]];
      const rows: any[] = [];
      for (const [label, addr] of who) {
        const [cw, ct] = await Promise.all([
          publicClient.readContract({ address: st.feeVault, abi: feeVaultAbi as any, functionName: 'claimable', args: [WETH, addr] }),
          publicClient.readContract({ address: st.feeVault, abi: feeVaultAbi as any, functionName: 'claimable', args: [l.token, addr] }),
        ]);
        rows.push({ label, addr, weth: cw as bigint, token: ct as bigint });
      }
      if (selectedRef.current?.curve === l.curve) { setClaimable(rows); setClaimableFor(l.curve); }
    }
    return { head, st };
  }, [account]);

  useEffect(() => { selectedRef.current = selected; }, [selected]);
  useEffect(() => { if (selected) refreshCurve(selected).catch(fail); setQuote(null); }, [selected, account]); // eslint-disable-line
  useEffect(() => { setQuote(null); }, [side, amount]);
  useEffect(() => {
    const eth = (window as any).ethereum;
    if (!eth?.on) return;
    const onAccounts = (accs: string[]) => {
      setQuote(null); setClaimable(null); setClaimableFor(''); setBalances({ eth: '', weth: '', token: '' });
      if (accs?.length) { setAccount(accs[0] as Address); say('Wallet account changed. Balances and fees are being read again for the new account.'); }
      else { setAccount(''); walletRef.current = null; say('Wallet disconnected. Reading launches still works signed out.'); }
    };
    const onChain = (chainId: string) => {
      setWalletChain(chainId);
      setQuote(null); setClaimable(null); setClaimableFor(''); setBalances({ eth: '', weth: '', token: '' });
      if (chainId !== '0x164ce') setError('Your wallet switched to another network. Switch back to GIWA Sepolia testnet (91342) to trade or claim.');
      else { setError(''); discover(); if (selectedRef.current) refreshCurve(selectedRef.current).catch(fail); }
    };
    eth.on('accountsChanged', onAccounts);
    eth.on('chainChanged', onChain);
    return () => { eth.removeListener?.('accountsChanged', onAccounts); eth.removeListener?.('chainChanged', onChain); };
  }, []); // eslint-disable-line
  useEffect(() => {
    if (view !== 'unlocks') return;
    const addr = (lockAddr || '').trim();
    if (isAddress(addr) && lockReadForRef.current !== addr.toLowerCase()) {
      lockReadForRef.current = addr.toLowerCase();
      readLock(addr);
    }
  }, [view]); // eslint-disable-line

  const connect = () => run('Connecting wallet', async () => {
    const { connectWallet } = await heavy();
    const { account: a, wallet } = await connectWallet();
    walletRef.current = wallet; setAccount(a);
    try { setWalletChain(await (window as any).ethereum.request({ method: 'eth_chainId' })); } catch { setWalletChain('0x164ce'); }
    if (!isNonZeroAddress(treasury)) { setTreasury(a); save('treasury', a); say('Treasury set to your connected wallet. Change it in the studio if fees should go elsewhere.'); }
    say(`Wallet connected: ${a}`);
  });

  const setCovField = (k: keyof CovenantInput, v: number) => { const next = { ...cov, [k]: v }; setCov(next); save('cov', next); };
  const setLp = (k: keyof CovenantInput['lp'], v: number) => { const next = { ...cov, lp: { ...cov.lp, [k]: v } }; setCov(next); save('cov', next); };
  const applyPreset = (name: string) => { const next = { ...cov, ...PRESETS[name], lp: { ...cov.lp, ...(PRESETS[name].lp || {}) } } as CovenantInput; setCov(next); save('cov', next); say(`Preset applied: ${name}. Nothing is locked until you launch.`); };

  const launchToken = () => run('Locking the rules and launching token', async () => {
    const { buildRegisterConfigAndCreateAmmoraV4Launch, ammoraLaunchFactoryV4Abi, decodeEventLog, simulateAndSend } = await heavy();
    needWallet();
    if (!tokenName.trim() || !tokenSymbol.trim()) throw new Error('Give the token a name and symbol.');
    if (!isNonZeroAddress(treasury)) throw new Error('Set a non-zero treasury / partner recipient address first. That address receives partner fees, the LP partner share and leftover, immutably. The zero address and the demo treasury are never used.');
    if (!preview.ok) throw new Error('These launch rules are not valid yet: ' + preview.error);
    const built = buildRegisterConfigAndCreateAmmoraV4Launch(preview.built.config, preview.built.segments, {
      name: tokenName.trim(), symbol: tokenSymbol.trim().toUpperCase(),
      metadataURI: 'https://leira-ai.github.io/aftercurve/', creatorMetadataURI: '',
      tokenDecimals: 9, callback: ZERO, callbackData: '0x',
    });
    say(`Launch rules built. Pool opens at ${humanEth(preview.built.threshold)} WETH. Simulating first, then your wallet signs.`);
    const { hash, receipt } = await simulateAndSend(walletRef.current, account as Address, { to: FACTORY, data: built.data, value: built.value });
    const ev: any = (ammoraLaunchFactoryV4Abi as unknown as any[]).find((x) => x.name === 'LaunchCreated');
    let created: Launch | null = null;
    for (const lg of receipt.logs) {
      try { const d: any = decodeEventLog({ abi: [ev], data: lg.data, topics: lg.topics }); if (d.eventName === 'LaunchCreated') created = { token: d.args.token, curve: d.args.curve, configId: d.args.configId.toString(), creator: d.args.creator, block: receipt.blockNumber.toString(), name: tokenName.trim(), symbol: tokenSymbol.trim().toUpperCase(), decimals: 9 }; } catch { /* other logs */ }
    }
    if (!created) throw new Error('Launch receipt had no LaunchCreated event. Check the explorer link.');
    selectLaunch(created); save('treasury', treasury);
    say(`Token ${created.symbol} launched. Its rules were locked in Config ${created.configId} before the first trade.`, hash);
    discover();
  });

  const previewReuseConfig = () => run('Reading existing Config rules', async () => {
    const { publicClient, getAmmoraV4ConfigAtBlock } = await heavy();
    if (!/^\d+$/.test(reuseConfigId) || reuseConfigId === '6') throw new Error('Enter an existing Config ID. Config 6 is quarantined by the official guide and is never used here.');
    const head = await publicClient.getBlockNumber();
    const cfg: any = await getAmmoraV4ConfigAtBlock(publicClient as any, REGISTRY, BigInt(reuseConfigId), head);
    setReusePreview({ id: reuseConfigId, facts: covenantFacts(cfg.config), enabled: !!cfg.enabled });
  });
  const launchFromConfig = () => run('Launching from existing Config', async () => {
    const { publicClient, getAmmoraV4ConfigAtBlock, buildCreateAmmoraV4Launch, simulateAndSend } = await heavy();
    needWallet();
    if (!/^\d+$/.test(reuseConfigId) || reuseConfigId === '6') throw new Error('Enter an existing Config ID. Config 6 is quarantined by the official guide and is never used here.');
    const head = await publicClient.getBlockNumber();
    const cfg: any = await getAmmoraV4ConfigAtBlock(publicClient as any, REGISTRY, BigInt(reuseConfigId), head);
    if (!cfg.enabled) throw new Error(`Config ${reuseConfigId} is not enabled.`);
    const built = buildCreateAmmoraV4Launch({ name: tokenName.trim(), symbol: tokenSymbol.trim().toUpperCase(), metadataURI: 'https://leira-ai.github.io/aftercurve/', creatorMetadataURI: '', tokenDecimals: cfg.config.tokenDecimals }, BigInt(reuseConfigId), cfg.config.poolCreationFee);
    const { hash, receipt } = await simulateAndSend(walletRef.current, account as Address, { to: FACTORY, data: built.data, value: built.value });
    say(`Launched from existing Config ${reuseConfigId}. Those locked rules now govern this token too.`, hash);
    discover();
  });

  const curveClient = async () => {
    if (!selected) throw new Error('Pick a launch first.');
    const { publicClient, AmmoraV4LaunchCurveClient } = await heavy();
    return new AmmoraV4LaunchCurveClient(publicClient as any, selected.curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
  };
  const getQuote = () => run('Previewing at a fresh block', async () => {
    const { publicClient, parseEther, parseUnits, classifyAmmoraV4ExactInputFill } = await heavy();
    if (!selected) throw new Error('Pick a launch first.');
    const head = await publicClient.getBlockNumber();
    const amountIn = side === 'buy' ? parseEther(amount || '0') : parseUnits(amount || '0', selected.decimals ?? 9);
    if (amountIn <= 0n) throw new Error('Enter an amount above zero.');
    const q = await (await curveClient()).quoteExactInputAtBlock(amountIn, side === 'sell', head);
    const fill = classifyAmmoraV4ExactInputFill(q, side === 'sell');
    setQuote({ ...q, fill, amountIn, side, block: head.toString() });
    setBlock(head.toString());
  });
  const approveExact = async (req: any) => {
    const { publicClient, erc20Abi, encodeFunctionData, simulateAndSend } = await heavy();
    const allowance = await publicClient.readContract({ address: req.token, abi: erc20Abi, functionName: 'allowance', args: [account as Address, req.spender] });
    if (allowance < req.amount) {
      say(`Approving the exact amount needed, nothing more, to ${short(req.spender)}`);
      const data = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [req.spender, req.amount] });
      const a = await simulateAndSend(walletRef.current, account as Address, { to: req.token, data });
      say('Exact approval confirmed', a.hash);
    }
  };
  const trade = (finalFill = false) => run(finalFill ? 'Final buy, closing the curve' : side === 'buy' ? 'Buying on the curve' : 'Selling on the curve', async () => {
    const { publicClient, parseEther, parseUnits, classifyAmmoraV4ExactInputFill, simulateAndSend } = await heavy();
    needWallet();
    if (!selected) throw new Error('Pick a launch first.');
    const curve = await curveClient();
    const amountIn = finalFill ? parseEther(amount || '0') : side === 'buy' ? parseEther(amount || '0') : parseUnits(amount || '0', selected.decimals ?? 9);
    if (amountIn <= 0n) throw new Error('Enter an amount above zero.');
    const head = await publicClient.getBlockNumber();
    const q = await curve.quoteExactInputAtBlock(amountIn, !finalFill && side === 'sell', head);
    const fill = classifyAmmoraV4ExactInputFill(q, !finalFill && side === 'sell');
    if (finalFill && fill.kind !== 'graduation-boundary') throw new Error('That amount does not close the curve. Increase it so the pool can open, or use a normal buy.');
    const plan = await curve.planSwapExactInput({
      includedAmountIn: amountIn, baseForQuote: !finalFill && side === 'sell',
      allowPartialFill: fill.allowPartialFill, slippageBps: 100,
      recipient: account as Address, deadline: BigInt(Math.floor(Date.now() / 1000) + 1800),
    });
    await approveExact(plan.approvalRequirement);
    say(`Preview checked. You receive at least ${side === 'sell' && !finalFill ? humanEth(plan.quote.minimumAmountOut) + ' WETH' : humanUnits(plan.quote.minimumAmountOut, selected.decimals ?? 9) + ' ' + (selected.symbol || 'token')} after the 1% slippage limit.`);
    const { hash } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say(finalFill ? 'Final buy confirmed. This token should now be ready to open its pool.' : `${side === 'buy' ? 'Buy' : 'Sell'} confirmed for ${selected.symbol || 'this token'}`, hash);
    await refreshCurve(selected);
  });
  const wrap = () => run('Converting ETH to WETH', async () => {
    const { parseEther, encodeFunctionData, simulateAndSend } = await heavy();
    needWallet();
    const value = parseEther(amount || '0');
    if (value <= 0n) throw new Error('Enter the ETH amount to wrap in the amount box.');
    const data = encodeFunctionData({ abi: [{ type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] }] as any, functionName: 'deposit' });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, { to: WETH, data, value });
    say(`Converted ${amount} ETH into WETH`, hash);
    if (selected) await refreshCurve(selected);
  });
  const migrate = () => run('Opening the pool', async () => {
    const { publicClient, simulateAndSend } = await heavy();
    needWallet();
    if (!selected) throw new Error('Pick a launch first.');
    const head = await publicClient.getBlockNumber();
    const plan = await (await curveClient()).planMigrateAtBlock(head);
    say('Checked again at a fresh block. This opens the pool and carries out the locked rules.');
    const { hash, receipt } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say('Pool open. The receipts are in this transaction.', hash);
    for (const lg of receipt.logs) say(`receipt log from ${short(lg.address)} topics ${lg.topics.length}`);
    await refreshCurve(selected);
  });
  const curveAction = (kind: 'leftover' | 'surplus' | 'transfer') => run('Curve action', async () => {
    const { simulateAndSend } = await heavy();
    needWallet();
    const curve = await curveClient();
    let plan: any;
    if (kind === 'leftover') plan = await curve.planWithdrawLeftover(account as Address);
    else if (kind === 'surplus') plan = await curve.planClaimSurplus(account as Address);
    else {
      if (!isNonZeroAddress(delegate)) throw new Error('Enter a non-zero new creator address in the delegate box first. Creator cannot be transferred to the zero address.');
      plan = await curve.planTransferCreator(account as Address, delegate as Address);
    }
    const { hash } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say(`Curve action "${kind}" confirmed`, hash);
    if (selected) await refreshCurve(selected);
  });
  const claimFees = (asset: 'weth' | 'token') => run('Claiming trading fees', async () => {
    const { encodeFunctionData, feeVaultAbi, simulateAndSend } = await heavy();
    needWallet();
    if (!selected || !curveState) throw new Error('Pick a launch and load its curve first.');
    if (curveStateFor !== selected.curve || claimableFor !== selected.curve) throw new Error('Fee amounts on screen belong to another token. Wait for this token to finish reading, then claim.');
    const feeToken = asset === 'weth' ? WETH : selected.token;
    const mine = claimable?.find((r: any) => r.label === 'you');
    const due = asset === 'weth' ? mine?.weth : mine?.token;
    if (!due || due === 0n) throw new Error('Nothing claimable for this wallet in that asset yet.');
    const data = encodeFunctionData({ abi: feeVaultAbi as any, functionName: 'claimFor', args: [feeToken, account as Address, account as Address] });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, { to: curveState.feeVault, data });
    say(`Claimed ${asset === 'weth' ? humanEth(due) + ' WETH' : humanUnits(due, selected.decimals ?? 9) + ' ' + (selected.symbol || 'token')} in fees`, hash);
    await refreshCurve(selected);
  });
  const setFeeDelegate = () => run('Setting fee claim delegate', async () => {
    const { encodeFunctionData, feeVaultAbi, simulateAndSend } = await heavy();
    needWallet();
    if (!curveState || !selected || curveStateFor !== selected.curve) throw new Error('Load a launch first and wait for its fee vault to be read.');
    if (!isNonZeroAddress(delegate)) throw new Error('Enter a non-zero delegate address. The zero address cannot be a fee claim delegate.');
    const data = encodeFunctionData({ abi: feeVaultAbi as any, functionName: 'setClaimDelegate', args: [delegate as Address, true] });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, { to: curveState.feeVault, data });
    say(`Fee claim delegate set to ${delegate}. A delegate can trigger your claim, it cannot redirect the payout.`, hash);
  });

  const readLock = (addr: string) => run('Reading token lock', async () => {
    const { publicClient, AmmoraTokenLockClient, giwaSepoliaTokenLockDeployment } = await heavy();
    if (!isAddress(addr)) throw new Error('Enter a TokenLock address.');
    const head = await publicClient.getBlockNumber();
    const st: any = await new AmmoraTokenLockClient(publicClient as any, giwaSepoliaTokenLockDeployment).readAtBlock(addr as Address, head);
    setLockState(st); setLockAddr(addr); save('lock', addr); lockReadForRef.current = addr.toLowerCase();
    if (!savedLocks.includes(addr)) { const next = [addr, ...savedLocks].slice(0, 8); setSavedLocks(next); save('locks', next); }
    say(`Unlock schedule read for lock ${short(addr)}.`);
  });
  const claimLock = () => run('Claiming unlocked tokens', async () => {
    const { publicClient, AmmoraTokenLockClient, giwaSepoliaTokenLockDeployment, simulateAndSend } = await heavy();
    needWallet();
    if (!lockState) throw new Error('Read a lock first.');
    const head = await publicClient.getBlockNumber();
    const plan: any = await new AmmoraTokenLockClient(publicClient as any, giwaSepoliaTokenLockDeployment).planClaimAtBlock({ lock: lockState.address, caller: account as Address, blockNumber: head, maximumAmount: lockState.claimable });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say(`Unlocked tokens claimed: ${humanUnits(plan.amount, boardDecimals)} ${boardSymbol || 'tokens'} sent to the recipient`, hash);
    await readLock(lockState.address);
  });
  const createLock = () => run('Creating separate team lock', async () => {
    const { publicClient, parseUnits, AmmoraTokenLockClient, giwaSepoliaTokenLockDeployment, simulateAndSend } = await heavy();
    needWallet();
    if (!selected) throw new Error('Pick a launch first. The lock holds that token.');
    if (!isNonZeroAddress(newLock.recipient)) throw new Error('Enter who receives the unlocked tokens. They cannot go to the zero address.');
    const total = parseUnits(newLock.amount || '0', selected.decimals ?? 9);
    if (total <= 0n) throw new Error('Enter an amount above zero.');
    const periods = Math.max(1, Number(newLock.periods) || 1);
    const cliff = total / 10n;
    const per = (total - cliff) / BigInt(periods);
    const now = BigInt(Math.floor(Date.now() / 1000));
    const salt = ('0x' + Array.from(crypto.getRandomValues(new Uint8Array(32))).map((b) => b.toString(16).padStart(2, '0')).join('')) as Hex;
    const client = new AmmoraTokenLockClient(publicClient as any, giwaSepoliaTokenLockDeployment);
    for (let step = 0; step < 6; step++) {
      const head = await publicClient.getBlockNumber();
      const plan: any = await client.planCreateAtBlock({
        token: selected.token, recipient: newLock.recipient as Address, caller: account as Address,
        parameters: {
          vestingStartTime: now, cliffTime: now + BigInt(Math.round(Number(newLock.cliffMinutes) * 60)),
          frequency: BigInt(Math.round(Number(newLock.freqMinutes) * 60)),
          cliffUnlockAmount: cliff, amountPerPeriod: per, numberOfPeriods: periods,
          updateRecipientMode: 0, cancelMode: 0,
          metadataHash: ('0x' + '00'.repeat(32)) as Hex,
        } as any, userSalt: salt, blockNumber: head,
      });
      const { hash } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
      say(plan.status === 'APPROVAL_REQUIRED' ? 'Exact lock approval confirmed, replanning at a fresh block' : `Team lock created at ${plan.lock}`, hash);
      if (plan.status === 'READY') { await readLock(plan.lock); return; }
    }
    throw new Error('Lock creation did not reach READY after approval. Replan and try again.');
  });

  const toggleWatch = (curve: string) => {
    const next = watch.includes(curve) ? watch.filter((c) => c !== curve) : [curve, ...watch];
    setWatch(next); save('watch', next);
    const seen = { ...watchSeen };
    if (next.includes(curve)) { const l = launches.find((x) => x.curve === curve); if (l?.status !== undefined) seen[curve] = l.status; }
    else delete seen[curve];
    setWatchSeen(seen); save('watchSeen', seen);
  };
  const watchChanged = (l: Launch) => watch.includes(l.curve) && l.status !== undefined && watchSeen[l.curve] !== undefined && watchSeen[l.curve] !== l.status;
  const filtered = launches.filter((l) => {
    if (query) { const q = query.toLowerCase(); const hay = `${l.name ?? ''} ${l.symbol ?? ''} ${l.token} ${l.curve} ${l.creator} ${l.configId}`.toLowerCase(); if (!hay.includes(q)) return false; }
    if (stageFilter === 'all') return true;
    if (stageFilter === 'trading') return l.status === 1;
    if (stageFilter === 'near') return l.status === 1 && (l.progressBps ?? 0) >= 5000;
    if (stageFilter === 'ready') return l.status === 2;
    if (stageFilter === 'migrated') return l.status === 3;
    if (stageFilter === 'covenant') return !!l.facts?.hasCovenant;
    if (stageFilter === 'watching') return watch.includes(l.curve);
    return true;
  }).sort((a, b) => sortBy === 'progress' ? (b.progressBps ?? 0) - (a.progressBps ?? 0)
    : sortBy === 'score' ? (b.facts ? covenantScore(b.facts).score : -1) - (a.facts ? covenantScore(a.facts).score : -1)
    : Number(BigInt(b.block) - BigInt(a.block)));
  const facts = (config && curveStateFor === selected?.curve) ? covenantFacts(config.config) : selected?.facts;
  const remaining = curveState && curveStateFor === selected?.curve && curveState.status === 1 ? (curveState.migrationQuoteThreshold > curveState.quoteReserve ? curveState.migrationQuoteThreshold - curveState.quoteReserve : 0n) : null;
  const displayName = selected?.name || tokenMeta.name || 'Token';
  const displaySymbol = selected?.symbol || tokenMeta.symbol || '';
  const displayDecimals = selected?.decimals ?? tokenMeta.decimals ?? 9;
  const displayCreator = selected && selected.creator !== ZERO ? selected.creator : curveState?.creator;
  const lockMatchesSelected = !!(lockState && selected && String(lockState.token).toLowerCase() === selected.token.toLowerCase());
  const promises = promiseStatuses({ facts: facts ?? null, curveState, lockState: lockMatchesSelected ? lockState : null, claimable });
  const board = lockState ? unlockBoard(lockState, { totalSupply: config?.config?.totalSupply }) : null;
  const boardDecimals = lockMatchesSelected ? displayDecimals : 9;
  const boardSymbol = lockMatchesSelected ? displaySymbol : short(String(lockState?.token ?? ''));
  const boardUrl = selected && lockMatchesSelected ? covenantUrlFor(selected) : window.location.href;
  const fmtRaw = (v: bigint) => fmt(Number(formatUnits(v, boardDecimals)));
  const downloadIcs = () => {
    if (!board?.nextUnlock || !selected) return;
    const amountText = fmtRaw(board.nextUnlock.amount);
    const ics = buildUnlockIcs({
      name: lockMatchesSelected ? displayName : 'Token lock', symbol: boardSymbol || 'TOKEN', amountText,
      unlockTimeSec: board.nextUnlock.time, url: boardUrl,
      uid: `unlock-${selected.token}-${board.nextUnlock.time}@aftercurve`,
    });
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${displaySymbol || 'token'}-unlock.ics`; a.click();
    URL.revokeObjectURL(url);
    say(`Calendar file downloaded for the next ${boardSymbol} unlock. No backend, no account.`);
  };
  const copyReminder = async () => {
    if (!selected) return;
    const text = board?.nextUnlock
      ? unlockReminderText({ name: lockMatchesSelected ? displayName : 'Token lock', symbol: boardSymbol || 'TOKEN', amountText: fmtRaw(board.nextUnlock.amount), unlockTimeSec: board.nextUnlock.time, url: boardUrl })
      : `Aftercurve: ${boardSymbol || 'token'} unlock schedule ${board && board.claimable > 0n ? `has ${fmtRaw(board.claimable)} claimable now` : 'has no future unlock scheduled'}. Token page: ${boardUrl}`;
    if (await copyText(text)) { setCopiedKey('reminder'); say('Unlock reminder copied. Paste it anywhere.'); showToast('Unlock reminder copied.'); }
  };

  const demoLaunch: Launch = { token: DEMO.token as Address, curve: DEMO.curve as Address, configId: DEMO.configId, creator: DEMO.creator as Address, block: '', name: DEMO.name, symbol: DEMO.symbol, decimals: 9, status: 3, facts: { lpLockedPct: 60, lpVestingPct: 35, lpUnlockedPct: 5, lockedPctOfSupply: 5, lockedTotal: '1000000000000000', creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true, lpVestingDays: 0.42, teamVestingDays: 0.375, partnerRecipient: DEMO.treasury, lpPartner: DEMO.treasury } };
  const featuredList = (() => {
    const withCov = [...launches].filter((l) => l.facts?.hasCovenant).sort((a, b) => covenantScore(b.facts).score - covenantScore(a.facts).score).slice(0, 5);
    return withCov.length ? withCov : [demoLaunch];
  })();
  const scrollRailTo = (i: number) => {
    const el = railRef.current; if (!el) return;
    const card = el.children[Math.max(0, Math.min(i, el.children.length - 1))] as HTMLElement | undefined;
    if (card) el.scrollTo({ left: card.offsetLeft - el.offsetLeft, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const scrollRail = (d: number) => scrollRailTo(railIdx + d);
  const onRailScroll = () => {
    const el = railRef.current; if (!el) return;
    let best = 0, bestDist = Infinity;
    Array.from(el.children).forEach((c, i) => { const dist = Math.abs((c as HTMLElement).offsetLeft - el.offsetLeft - el.scrollLeft); if (dist < bestDist) { bestDist = dist; best = i; } });
    setRailIdx(Math.min(best, featuredList.length - 1));
  };
  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setScrollPct(max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0);
      setShowTop(window.scrollY > 640);
      document.documentElement.style.setProperty('--scrollY', String(Math.min(window.scrollY, 600)));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    const els = Array.from(document.querySelectorAll('.reveal:not(.inView)'));
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { els.forEach((e) => e.classList.add('inView')); return; }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('inView'); io.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [view, launches.length, filtered.length]);
  const compareLaunches = compare.map((c) => launches.find((l) => l.curve === c)).filter(Boolean) as Launch[];
  const VIEW_ORDER: View[] = ['discover', 'create', 'token', 'unlocks', 'portfolio'];
  const scrollMem = useRef<Partial<Record<View, number>>>({});
  const go = (v: View) => {
    scrollMem.current[view] = window.scrollY;
    if (v === view) { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); return; }
    document.documentElement.dataset.navDir = VIEW_ORDER.indexOf(v) > VIEW_ORDER.indexOf(view) ? 'forward' : 'back';
    const apply = () => flushSync(() => setView(v));
    const doc = document as any;
    if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(apply);
    else apply();
    window.scrollTo({ top: v === 'discover' ? (scrollMem.current.discover ?? 0) : 0 });
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-view-title]')?.focus({ preventScroll: true }));
  };
  const validateStep = (step: number): Record<string, string> => {
    const e: Record<string, string> = {};
    const pctOk = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100;
    if (step === 1) {
      if (!tokenName.trim()) e.tokenName = 'Give the token a name.';
      if (!tokenSymbol.trim()) e.tokenSymbol = 'Give the token a short symbol, like ACURVE.';
      if (treasury.trim() && !isNonZeroAddress(treasury)) e.treasury = 'That is not a valid wallet address. Check every character, or leave it empty and connect your wallet.';
      if (!(cov.supplyTokens > 0)) e.supplyTokens = 'Total supply must be above zero.';
      if (!pctOk(cov.salePct)) e.salePct = 'Use a number from 0 to 100 percent.';
      if (!pctOk(cov.lockedPct)) e.lockedPct = 'Use a number from 0 to 100 percent.';
      if (!pctOk(cov.cliffPctOfLocked)) e.cliffPctOfLocked = 'Use a number from 0 to 100 percent.';
      if (!(cov.vestPeriods >= 1)) e.vestPeriods = 'At least 1 unlock period.';
      if (!(cov.vestFreqHours > 0)) e.vestFreqHours = 'Unlock spacing must be above zero hours.';
      if (!(cov.vestCliffHours >= 0)) e.vestCliffHours = 'First unlock delay cannot be negative.';
    }
    if (step === 2) {
      const sum = cov.lp.partnerUnlocked + cov.lp.partnerLocked + cov.lp.creatorLocked + cov.lp.partnerVesting + cov.lp.creatorVesting;
      if (Math.round(sum) !== 100) e.lp = `These five shares add up to ${fmt(sum)}%. They must add up to exactly 100%.`;
      if (!(cov.lpVestPeriods >= 1)) e.lpVestPeriods = 'At least 1 unlock period.';
      if (!(cov.lpVestFreqHours > 0)) e.lpVestFreqHours = 'Unlock spacing must be above zero hours.';
      if (!pctOk(cov.creatorSharePct)) e.creatorSharePct = 'Use a number from 0 to 100 percent.';
      if (!(cov.cliffFeeBps >= 0 && cov.cliffFeeBps <= 10000)) e.cliffFeeBps = 'Trading fee must be from 0 to 10000 bps (0% to 100%).';
      if (!(cov.migrationFeeBps >= 0 && cov.migrationFeeBps <= 10000)) e.migrationFeeBps = 'Pool opening fee must be from 0 to 10000 bps (0% to 100%).';
    }
    if (step === 3 && !isNonZeroAddress(treasury)) e.treasury = 'Enter who receives partner fees before launching. Connecting your wallet fills in your own address.';
    return e;
  };
  const goStep = (n: number) => {
    if (n > createStep) {
      for (let step = createStep; step < n; step++) {
        const errs = validateStep(step);
        if (Object.keys(errs).length) {
          setFieldErrors(errs); setCreateStep(step);
          const first = Object.keys(errs)[0];
          requestAnimationFrame(() => {
            const el = document.querySelector<HTMLElement>(`[data-field="${first}"]`) || document.querySelector<HTMLElement>('[data-field-error]');
            el?.focus(); el?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
          });
          return;
        }
      }
    }
    setFieldErrors({}); setCreateStep(n);
  };
  const presetMatches = (name: string) => {
    const pr: any = PRESETS[name];
    return Object.entries(pr).every(([k, v]) => k === 'lp'
      ? Object.entries(v as any).every(([lk, lv]) => (cov.lp as any)[lk] === lv)
      : (cov as any)[k] === v);
  };
  const presetLabel = (name: string, label: string) => {
    const lp: any = PRESETS[name].lp;
    const locked = lp.partnerLocked + lp.creatorLocked + lp.partnerVesting + lp.creatorVesting;
    return `${label} · ${locked}% locked or released over time, ${lp.partnerUnlocked}% free`;
  };

  return (
    <div className="page">
      <a className="skipLink" href="#main">Skip to content</a>
      <div className="scrollProgress" aria-hidden="true"><span style={{ width: `${scrollPct}%` }} /></div>
      {previewStyle && (
        <nav className="stylePicker" aria-label="Pratinjau gaya">
          <span className="pickerLabel">Pratinjau gaya</span>
          {PREVIEW_STYLES.map((s) => (
            <a key={s.id} href={`${window.location.pathname}?style=${s.id}${window.location.hash}`} aria-current={previewStyle === s.id ? 'true' : undefined}>{s.label}</a>
          ))}
          <a href={`${window.location.pathname}${window.location.hash}`}>Tampilan utama</a>
        </nav>
      )}
      <header className="top">
        <div className="brand"><span className="curveMark" aria-hidden="true" /> Aftercurve</div>
        <nav className="nav" aria-label="Main">
          {([['discover', 'Discover'], ['create', 'Create'], ['token', 'Token'], ['unlocks', 'Unlocks'], ['portfolio', 'Portfolio']] as [View, string][]).map(([v, label]) => (
            <button key={v} className={`navBtn ${view === v ? 'active' : ''}`} onClick={() => go(v)} aria-current={view === v ? 'page' : undefined}>{label}</button>
          ))}
        </nav>
        <div className="topmeta">
          <span className="netPill" tabIndex={0} role="note" aria-label="GIWA Sepolia testnet, chain 91342. Testnet only, no real money." data-tip="Testnet only. No real money."><span className="netDot" aria-hidden="true" />GIWA Sepolia testnet · 91342 · no real money</span>
          <button className="btn ghost themeToggle" onClick={toggleTheme} aria-pressed={theme === 'dark'} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            {theme === 'dark'
              ? <svg className="themeIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19" /></svg>
              : <svg className="themeIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.4 14.2A8.6 8.6 0 1 1 9.8 3.6a7 7 0 1 0 10.6 10.6Z" /></svg>}
          </button>
          {account ? (
            <span className="walletWrap">
              <button className="btn ghost connectBtn" onClick={() => setWalletPanel((v) => !v)} aria-expanded={walletPanel} aria-haspopup="true" aria-label={`Wallet connected ${short(account)}. Open wallet status`}>{short(account)}<span aria-hidden="true"> ▾</span></button>
              {walletPanel && (
                <span className="walletPanel" role="group" aria-label="Wallet status">
                  <b>Signed in</b>
                  <span className="mono">{account}</span>
                  <span>Wallet network: {walletChain === '0x164ce' ? 'GIWA Sepolia testnet (91342)' : walletChain ? `chain ${parseInt(walletChain, 16)}, not GIWA Sepolia. Switch in your wallet to trade or claim.` : 'reading…'}</span>
                  <span>App network: GIWA Sepolia testnet (91342). Testnet only, no real money.</span>
                  <button className="btn tiny ghost" onClick={() => { setWalletPanel(false); go('portfolio'); }}>Portfolio</button>
                  <button className="btn tiny ghost" onClick={() => { setAccount(''); walletRef.current = null; setWalletPanel(false); setQuote(null); setClaimable(null); setClaimableFor(''); setBalances({ eth: '', weth: '', token: '' }); say('Disconnected in this app. Your wallet itself stays connected to this site until you revoke it in the wallet.'); }}>Disconnect in this app</button>
                </span>
              )}
            </span>
          ) : <button className="btn ghost connectBtn" onClick={connect} disabled={busy === 'Connecting wallet'}>Connect<span className="walletWord">wallet</span></button>}
        </div>
      </header>

      {view === 'discover' && (
      <section className="hero">
        <div className="heroCopy">
        <p className="kicker">Token launchpad · GIWA Sepolia testnet · no real money</p>
        <h1 data-view-title tabIndex={-1}>Lock the promise before the token exists.</h1>
        <p className="lede">This is a token launchpad. Before a token is sold, the creator writes down how much liquidity stays locked, how much of the team share is held back, and who gets the fees. Those rules cannot be changed afterwards, and buyers can read them before they buy.</p>
        <div className="row heroCtas">
          <button className="btn primary" onClick={() => go('create')}>Create a token</button>
          <button className="btn ghost" onClick={() => selectLaunch(demoLaunch)}>See a graduated example</button>
        </div>
        </div>
        <CovenantCurveChart />
        <div className="heroSearch">
          <span className="searchWrap"><input id="launchSearch" aria-label="Search launches" placeholder="Search the 24 most recent launches" value={query} onChange={(e) => setQuery(e.target.value)} />{query ? <button className="clearSearch" aria-label="Clear search" onClick={() => setQuery('')}>×</button> : <kbd className="searchKbd" aria-hidden="true">/</kbd>}</span>
          {query && <button className="btn ghost" onClick={() => setQuery('')}>Clear search</button>}
        </div>
        <div className="carousel railWrap reveal" role="region" aria-roledescription="carousel" aria-label="Featured tokens with locked rules">
          <div className="railHead">
            <h2 className="railTitle">{featuredList.length === 1 ? 'Featured locked launch' : 'Featured locked launches'}</h2>
            {featuredList.length > 1 && <span className="railCount" aria-live="polite">{Math.min(railIdx + 1, featuredList.length)} of {featuredList.length}</span>}
            {featuredList.length > 1 && <span className="railBtns">
              <button className="btn tiny ghost railBtn" aria-label="Previous featured launch" disabled={featuredList.length < 2} onClick={() => scrollRail(-1)}>←</button>
              <button className="btn tiny ghost railBtn" aria-label="Next featured launch" disabled={featuredList.length < 2} onClick={() => scrollRail(1)}>→</button>
            </span>}
          </div>
          <div className={`rail ${featuredList.length === 1 ? 'railSingle' : ''}`} ref={railRef} tabIndex={0} aria-label="Featured launch cards, scroll sideways"
            onScroll={onRailScroll}
            onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); scrollRail(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); scrollRail(-1); } }}>
            {featuredList.map((l, i) => (
              <article className="railCard featured" key={l.curve} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${featuredList.length}: ${l.symbol || short(l.token)}`}>
                <div className="railCardTop">
                  <p className="kicker">#{i + 1} locked launch · rules no. {l.configId}</p>
                  <span className={`pill ${l.status === 3 ? 'fulfilled' : l.status === 1 ? 'active' : 'waiting'}`}>{l.status !== undefined ? STATUS[l.status] : l.readState === 'failed' ? 'Launch rules could not be read yet' : 'Reading from chain…'}</span>
                </div>
                <h3 className="railSymbol">{launchTitle(l)} <span className="sub">{l.name && l.name !== l.symbol ? l.name : ''}</span></h3>
                {l.facts?.hasCovenant ? (<>
                  <div className="railScore">
                    <span tabIndex={0} role="note" aria-label={SCORE_LABEL} data-tip={SCORE_LABEL}><ScoreRing score={covenantScore(l.facts).score} size={68} /></span>
                    <span className="promiseChips">
                      <span className="chip">Liquidity locked {fmt(l.facts.lpLockedPct)}%</span>
                      <span className="chip">Released over time {fmt(l.facts.lpVestingPct)}%</span>
                      <span className="chip">Team locked {fmt(l.facts.lockedPctOfSupply)}%</span>
                      <span className="chip scoreChip">Score {covenantScore(l.facts).score} of 100 · higher means more is locked · not a safety guarantee</span>
                    </span>
                  </div>
                  {l.progressBps !== undefined && l.status !== 3 && <Progress pct={l.progressBps / 100} label="Featured progress toward opening the pool" />}
                </>) : <p className="sub">Launch rules could not be read yet. Refresh in a few seconds.</p>}
                <div className="featuredActions">
                  <button className="btn" onClick={() => selectLaunch(l)}>Read its locked rules</button>
                  <button className="btn tiny ghost" onClick={() => scoreDialogRef.current?.showModal()}>How the score works</button>
                </div>
              </article>
            ))}
          </div>
          {featuredList.length > 1 && <div className="railFoot">
            <span className="dots" aria-label="Choose featured launch">
              {featuredList.map((l, i) => <button key={l.curve} aria-label={`Featured ${i + 1}: ${l.symbol || short(l.token)}`} aria-current={i === railIdx ? 'true' : undefined} className={`dot ${i === railIdx ? 'active' : ''}`} onClick={() => scrollRailTo(i)} />)}
            </span>
            <span className="railProgress" aria-hidden="true"><span style={{ width: `${((railIdx + 1) / featuredList.length) * 100}%` }} /></span>
          </div>}
        </div>
        <div className="timeline reveal">
          {['Creator sets the locks', 'Buyers read them before buying', 'Pool opens exactly as promised'].map((s, i) => (
            <div className="tstep" key={s}><b>{i + 1}</b><span>{s}</span></div>
          ))}
        </div>
      </section>
      )}

      {error && <div className="error" role="alert"><span>{error}</span><button className="btn tiny ghost" onClick={() => setError('')}>Dismiss</button></div>}
      {busy && <div className="busy" role="status"><span className="spinner" aria-hidden="true" />{busy}…</div>}

      <main id="main" className="grid viewEnter" key={view}>
        {view === 'discover' && (<>
        <section className="card span2 reveal" id="discover">
          <h2>Discover launches, read their locks first</h2>
          <p className="sub">Live from chain, the 24 most recent launches. No sample data. {discovering ? `Reading chain… ${launches.filter((l) => l.readState === 'read').length} of ${launches.length} read so far.` : `${launches.filter((l) => l.readState === 'read').length} of ${launches.length} launches read in full${launches.some((l) => l.readState === 'failed') ? ', the rest could not be read yet, refresh to retry' : ''}.`}</p>
          <p className="sub" aria-live="polite">Showing {Math.min(showAllLaunches ? filtered.length : 8, filtered.length)} of {filtered.length} matching launches{query ? <> for “{query}” <button className="btn tiny ghost" onClick={() => setQuery('')}>Clear search</button></> : ''}</p>
          <div className="row">
            {(['all', 'watching', 'trading', 'near', 'ready', 'migrated', 'covenant'] as const).map((f) => (
              <button key={f} aria-pressed={stageFilter === f} className={`btn tiny ${stageFilter === f ? 'primary' : 'ghost'}`} onClick={() => setStageFilter(f)}>{f === 'near' ? 'Near pool opening' : f === 'covenant' ? 'With locks' : f === 'ready' ? 'Ready to open pool' : f === 'migrated' ? 'Pool open' : f === 'trading' ? 'Selling on curve' : f[0].toUpperCase() + f.slice(1)}</button>
            ))}
            <button className="btn tiny ghost" onClick={discover} disabled={discovering}>Refresh from chain</button>
            <label className="sub">Sort <select aria-label="Sort launches" value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}><option value="new">Newest</option><option value="progress">Closest to pool opening</option><option value="score">Score, higher first</option></select></label>
          </div>
          <div className="launches">
            {discovering && !filtered.length && [0,1,2,3].map((i) => <div key={i} className="launch skeleton" aria-hidden="true"><span className="skLine w40" /><span className="skLine w80" /><span className="skLine w60" /></div>)}
            {(showAllLaunches ? filtered : filtered.slice(0, 8)).map((l) => (
              <div key={l.curve} className={`launch reveal ${selected?.curve === l.curve ? 'active' : ''} ${l.readState === 'reading' ? 'isReading' : ''}`}>
                <button className="launchMain" onClick={() => selectLaunch(l)}>
                  <b>{launchTitle(l)}</b><span>{l.name && l.name !== l.symbol ? `${l.name} · ` : ''}locked rules no. {l.configId} · token {short(l.token)}</span>
                  <span>{l.status !== undefined ? STATUS[l.status] : l.readState === 'failed' ? 'Status could not be read yet' : 'Reading status from chain…'}{l.progressBps !== undefined && l.status !== 3 ? ` · ${Number((l.progressBps / 100).toFixed(2))}% of the way to opening its pool` : ''}</span>
                  {l.progressBps !== undefined && l.status !== 3 && <Progress pct={l.progressBps / 100} label={`Progress toward opening the pool for ${l.symbol || 'token'}`} />}
                  {l.facts?.hasCovenant
                    ? <span className="seal">Score {covenantScore(l.facts).score} of 100, higher means more is locked, not a safety guarantee · liquidity locked {fmt(l.facts.lpLockedPct)}% · released over time {fmt(l.facts.lpVestingPct)}% · team locked {fmt(l.facts.lockedPctOfSupply)}%</span>
                    : l.factsState === 'none'
                      ? <span className="seal plain">No locks promised in its launch rules</span>
                      : l.factsState === 'failed'
                        ? <span className="seal plain">Launch rules could not be read yet</span>
                        : <span className="seal plain readingMark">Reading launch rules…</span>}
                  <span className="mono">curve {short(l.curve)} · creator {short(l.creator)}</span>
                </button>
                <div className="row tight">
                  <button className="btn tiny ghost" aria-pressed={watch.includes(l.curve)} onClick={() => toggleWatch(l.curve)}>{watch.includes(l.curve) ? 'Watching' : 'Watch'}</button>
                  {watchChanged(l) && <span className="chip scoreChip">Status changed since you watched: now {STATUS[l.status ?? 0]}</span>}
                  <button className="btn tiny ghost" onClick={async () => { if (await copyText(l.token)) { setCopiedKey(`addr:${l.curve}`); showToast('Token address copied.'); } }}>{copiedKey === `addr:${l.curve}` ? 'Address copied' : 'Copy token address'}</button>
                  <button className="btn tiny ghost" onClick={() => copyCovenantLink(l)}>{copiedKey === `link:${l.curve}` ? 'Token link copied' : 'Copy token link'}</button>
                  <button className="btn tiny ghost" aria-pressed={compare.includes(l.curve)} onClick={() => { const next = toggleCompare(compare, l.curve); setCompare(next); save('compare', next); }}>{compare.includes(l.curve) ? 'Comparing' : 'Compare'}</button>
                </div>
              </div>
            ))}
            {filtered.length > 8 && <button className="btn ghost" onClick={() => setShowAllLaunches((v) => !v)}>{showAllLaunches ? 'Show fewer launches' : `Show all ${filtered.length} launches`}</button>}
            {!filtered.length && !discovering && <EmptyCurve text="No launches in this stage in the current window. The public RPC is slow; refresh in a few seconds." />}
          </div>
          {compareLaunches.length > 0 && (
            <div className="receiptBox">
              <h3>Compare locked rules</h3>
              <p className="sub">Side by side from the same locked launch rules. Pick up to two tokens with the Compare button.</p>
              <p className="sub compareHint">Swipe sideways to see both tokens.</p>
              <div className="compareWrap"><table className="promiseTable compareTable">
                <thead><tr><th>Fact</th>{compareLaunches.map((l) => <th key={l.curve}>{launchTitle(l)} · rules no. {l.configId}</th>)}</tr></thead>
                <tbody>{compareRows(compareLaunches).map((r) => <tr key={r.label}><td><b>{r.label}</b></td>{r.values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
              </table></div>
              <button className="btn tiny ghost" onClick={() => { setCompare([]); save('compare', []); }}>Clear comparison</button>
            </div>
          )}
        </section>
        <section className="card span2 reveal faqCard">
          <h2>Before you trade</h2>
          {[['What can the creator still take?', 'Only what the launch rules say in plain sight: the free share of liquidity, their share of trading fees, and locked tokens after each unlock date arrives. They cannot change the locks, the fee recipients, or the unlock schedule after launch. Read the free share and fee share on the token page before you buy.'],
            ['What exactly is locked before launch?', 'How much liquidity stays locked for good, how much is released over time, the team share held back until its unlock dates, and who receives fees. All of it is written before the first sale and cannot be edited afterwards.'],
            ['Is the score a safety claim?', 'No. The score is out of 100 and higher only means more is locked. It says nothing about whether the token is a good buy.'],
            ['What happens when the pool opens?', 'The last buy is checked before signing, then the pool opens and liquidity and team locks are handed out exactly as the launch rules promised.'],
            ['Why can I not swap in the opened pool here?', 'The pool is readable here, but swapping in it is not offered yet. Aftercurve stops honestly at pool opening instead of pretending otherwise.']].map(([q, a]) => (
            <details key={q} className="faq"><summary>{q}</summary><p className="sub">{a}</p></details>
          ))}
        </section>

        </>)}
        {view === 'create' && (
        <section className="card span2 reveal" id="studio">
          <h1 className="pageTitle" data-view-title tabIndex={-1}>Create a token</h1>
          <p className="sub">Set the locks once. When you launch they become permanent: nobody, including you, can change them afterwards. Buyers read them before they buy.</p>
          <div className="wizard" role="tablist" aria-label="Create steps">
            {[['1', 'Name your token'], ['2', 'Set the locks'], ['3', 'Check and launch']].map(([n, label]) => (
              <button key={n} role="tab" aria-selected={createStep === Number(n)} className={`navBtn ${createStep === Number(n) ? 'active' : ''}`} onClick={() => goStep(Number(n))}>{n}. {label}</button>
            ))}
          </div>
          <Progress pct={(createStep / 3) * 100} label={`Create step ${createStep} of 3`} />
          {createStep === 2 && (
          <div className="row">
            <button className="btn tiny" aria-pressed={presetMatches('balanced')} onClick={() => applyPreset('balanced')}>{presetLabel('balanced', 'Balanced')}</button>
            <button className="btn tiny" aria-pressed={presetMatches('lockedHeavy')} onClick={() => applyPreset('lockedHeavy')}>{presetLabel('lockedHeavy', 'Locked heavy')}</button>
            <button className="btn tiny" aria-pressed={presetMatches('treasuryFirst')} onClick={() => applyPreset('treasuryFirst')}>{presetLabel('treasuryFirst', 'Treasury first')}</button>
          </div>)}
          {createStep === 1 && <p className="sub">Step 1 of 3: name your token and choose who receives partner fees. Name and symbol start empty on purpose, so you never launch a copy of the example by accident. Nothing is locked yet.</p>}
          {createStep === 2 && <p className="honest">A common split: 60% of liquidity locked for good, 35% released over time, 5% free. More locked usually reads better to buyers. Once you launch, these numbers cannot be changed, even by you, so check them slowly.</p>}
          {createStep !== 3 && (
          <div className="cols">
            {createStep === 1 && (<div>
              <label className="field">Token name<input data-field="tokenName" placeholder="Your token name" aria-invalid={!!fieldErrors.tokenName} value={tokenName} onChange={(e) => setTokenName(e.target.value)} /><FieldError msg={fieldErrors.tokenName} /></label>
              <label className="field">Symbol<input data-field="tokenSymbol" placeholder="Like ACURVE, but yours" aria-invalid={!!fieldErrors.tokenSymbol} value={tokenSymbol} onChange={(e) => setTokenSymbol(e.target.value)} /><FieldError msg={fieldErrors.tokenSymbol} /></label>
              <label className="field">Who receives partner fees and the treasury share. Empty by default; connecting a wallet fills your own address.
                <input data-field="treasury" aria-invalid={!!fieldErrors.treasury} placeholder="0x… your treasury, never prefilled with a demo address" value={treasury} onChange={(e) => setTreasury(e.target.value)} /><FieldError msg={fieldErrors.treasury} /></label>
              <label className="field">Total supply (tokens)<input data-field="supplyTokens" aria-invalid={!!fieldErrors.supplyTokens} inputMode="numeric" value={cov.supplyTokens.toLocaleString('en-US')} onChange={(e) => setCovField('supplyTokens', Number(e.target.value.replace(/[^0-9]/g, '')) || 0)} /><FieldError msg={fieldErrors.supplyTokens} /></label>
              <label className="field">Sold on the launch curve (%)<input data-field="salePct" aria-invalid={!!fieldErrors.salePct} inputMode="decimal" value={cov.salePct} onChange={(e) => setCovField('salePct', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.salePct} /></label>
              <label className="field">Team share held back until unlock dates (% of supply)<input data-field="lockedPct" aria-invalid={!!fieldErrors.lockedPct} inputMode="decimal" value={cov.lockedPct} onChange={(e) => setCovField('lockedPct', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.lockedPct} /></label>
              <label className="field">First unlock (% of the held back team share)<input data-field="cliffPctOfLocked" aria-invalid={!!fieldErrors.cliffPctOfLocked} inputMode="decimal" value={cov.cliffPctOfLocked} onChange={(e) => setCovField('cliffPctOfLocked', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.cliffPctOfLocked} /></label>
              <div className="row3">
                <label className="field">Unlock periods<input inputMode="numeric" value={cov.vestPeriods} onChange={(e) => setCovField('vestPeriods', Number(e.target.value) || 0)} /></label>
                <label className="field">Every (hours)<input inputMode="decimal" value={cov.vestFreqHours} onChange={(e) => setCovField('vestFreqHours', Number(e.target.value) || 0)} /></label>
                <label className="field">First unlock after (hours)<input data-field="vestCliffHours" inputMode="decimal" value={cov.vestCliffHours} onChange={(e) => setCovField('vestCliffHours', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.vestCliffHours} /></label>
              </div>
              <p className="sub">Demo schedules can run in minutes. On mainnet a creator would choose days to months here, and buyers would see exactly that.</p>
            </div>)}
            {createStep === 2 && (<div>
              <h2 className="stepHead">Where the liquidity goes when the pool opens (%)</h2>
              {([['partnerLocked', 'Treasury, locked for good'], ['creatorLocked', 'Creator, locked for good'], ['partnerVesting', 'Treasury, released over time'], ['creatorVesting', 'Creator, released over time'], ['partnerUnlocked', 'Treasury, free at pool opening']] as const).map(([k, label]) => (
                <label className="field" key={k}>{label}<span className="sliderRow"><input type="range" min={0} max={100} step={1} value={cov.lp[k]} aria-label={`${label} percent`} style={{ background: `linear-gradient(90deg, var(--teal) ${cov.lp[k]}%, var(--surface) ${cov.lp[k]}%)` }} onChange={(e) => setLp(k, Number(e.target.value))} /><span className="sliderNumWrap"><input className="sliderNum" inputMode="decimal" value={cov.lp[k]} aria-label={`${label} percent value`} onChange={(e) => setLp(k, Number(e.target.value) || 0)} /><span aria-hidden="true">%</span></span></span></label>
              ))}
              <p className="sub" data-field="lp" tabIndex={-1}>Total {fmt(cov.lp.partnerUnlocked + cov.lp.partnerLocked + cov.lp.creatorLocked + cov.lp.partnerVesting + cov.lp.creatorVesting)}% of 100%. Locked or released over time: {fmt(100 - cov.lp.partnerUnlocked)}%. Free: {fmt(cov.lp.partnerUnlocked)}%.</p>
              <FieldError msg={fieldErrors.lp} />
              <div className="row3">
                <label className="field">Liquidity unlock periods<input inputMode="numeric" value={cov.lpVestPeriods} onChange={(e) => setCovField('lpVestPeriods', Number(e.target.value) || 0)} /></label>
                <label className="field">Every (hours)<input inputMode="decimal" value={cov.lpVestFreqHours} onChange={(e) => setCovField('lpVestFreqHours', Number(e.target.value) || 0)} /></label>
                <label className="field">First unlock after (hours)<input inputMode="decimal" value={cov.lpVestCliffHours} onChange={(e) => setCovField('lpVestCliffHours', Number(e.target.value) || 0)} /></label>
              </div>
              <label className="field">Creator share of trading fees (%)<input data-field="creatorSharePct" aria-invalid={!!fieldErrors.creatorSharePct} inputMode="decimal" value={cov.creatorSharePct} onChange={(e) => setCovField('creatorSharePct', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.creatorSharePct} /></label>
              <div className="row3">
                <label className="field">Trading fee (bps, 100 bps = 1%, now {bpsPct(cov.cliffFeeBps)})<input data-field="cliffFeeBps" aria-invalid={!!fieldErrors.cliffFeeBps} inputMode="numeric" value={cov.cliffFeeBps} onChange={(e) => setCovField('cliffFeeBps', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.cliffFeeBps} /></label>
                <label className="field">Pool opening fee (bps, 100 bps = 1%, now {bpsPct(cov.migrationFeeBps)})<input data-field="migrationFeeBps" aria-invalid={!!fieldErrors.migrationFeeBps} inputMode="numeric" value={cov.migrationFeeBps} onChange={(e) => setCovField('migrationFeeBps', Number(e.target.value) || 0)} /><FieldError msg={fieldErrors.migrationFeeBps} /></label>
              </div>
              <p className="sub">There is no extra compounding fee. Aftercurve shows that plainly instead of promising a loop it cannot run.</p>
            </div>)}
            <aside className="receiptBox createAside" aria-label="Covenant summary so far">
              <h2 className="stepHead">Your locks so far</h2>
              <p className="sub">Fields start from a balanced example. Edit anything. Nothing becomes permanent until you launch in step 3. {SCORE_LABEL}</p>
              <div className="scoreRow"><ScoreRing score={covenantScore({ lpLockedPct: cov.lp.partnerLocked + cov.lp.creatorLocked, lpVestingPct: cov.lp.partnerVesting + cov.lp.creatorVesting, lpUnlockedPct: cov.lp.partnerUnlocked, lockedPctOfSupply: cov.lockedPct, creatorSharePct: cov.creatorSharePct, cliffFeeBps: cov.cliffFeeBps, migrationFeeBps: cov.migrationFeeBps, hasCovenant: true, lpVestingDays: (cov.lpVestCliffHours + cov.lpVestPeriods * cov.lpVestFreqHours) / 24, teamVestingDays: (cov.vestCliffHours + cov.vestPeriods * cov.vestFreqHours) / 24 }).score} label="Preview score" />
              <p className="logline"><b>{tokenSymbol || 'TOKEN'}</b> · Liquidity locked {cov.lp.partnerLocked + cov.lp.creatorLocked}% · released over time {cov.lp.partnerVesting + cov.lp.creatorVesting}% · free {cov.lp.partnerUnlocked}% · team locked {cov.lockedPct}% of supply</p></div>
              <AllocBar locked={cov.lp.partnerLocked + cov.lp.creatorLocked} vesting={cov.lp.partnerVesting + cov.lp.creatorVesting} unlocked={cov.lp.partnerUnlocked} />
            </aside>
          </div>
          )}
          {createStep === 3 && (<>
          <div className="receiptBox">
            <h2 className="stepHead">Check before you launch</h2>
            <p className="logline"><b>{tokenName || 'Unnamed token'} ({tokenSymbol || 'no symbol'})</b> · supply {cov.supplyTokens.toLocaleString('en-US')} · sold on curve {cov.salePct}% · team share held back {cov.lockedPct}% of supply</p>
            <p className="logline">Liquidity at pool opening: {cov.lp.partnerLocked + cov.lp.creatorLocked}% locked for good, {cov.lp.partnerVesting + cov.lp.creatorVesting}% released over time, {cov.lp.partnerUnlocked}% free.</p>
            <p className="logline">Fees: creator {cov.creatorSharePct}% of trading fees, trading fee {bpsPct(cov.cliffFeeBps)}, pool opening fee {bpsPct(cov.migrationFeeBps)}.</p>
            <p className="honest">After launch these rules are permanent. Nobody can change them, including you. If any number above looks wrong, go back now.</p>
            <FieldError msg={fieldErrors.treasury} />
            {preview.ok ? (
              <>
                <p className="logline">Pool opens after <b>{humanEth(preview.built.threshold)} WETH</b> of net curve reserve · token reserve at opening <b>{humanUnits(preview.built.baseThreshold, 9)} tokens</b></p>
                <p className="logline">Sold on curve <b>{humanUnits(preview.built.saleAllocationRaw, 9)} tokens</b> · team share held back at pool opening <b>{humanUnits(preview.built.lockedBaseRaw, 9)} tokens</b> to the creator, first unlock then {cov.vestPeriods} periods</p>
                <p className="logline">Liquidity at pool opening: {cov.lp.partnerLocked + cov.lp.creatorLocked}% locked for good, {cov.lp.partnerVesting + cov.lp.creatorVesting}% released over time, {cov.lp.partnerUnlocked}% free to treasury</p>
                <p className="logline">Fees: creator {cov.creatorSharePct}% of trading fees, the rest to the treasury below. These rules cannot be changed once registered.</p>
                {isNonZeroAddress(treasury)
                  ? <p className="logline">Recipient locked into these rules, check every character: <span className="mono">{treasury.trim()}</span> receives partner fees, the liquidity partner share and leftover.</p>
                  : <p className="logline bad">No treasury recipient set. Launch is blocked until you enter a non-zero recipient address above; connecting a wallet fills it with your own address. Fees are never locked to a demo or zero address.</p>}
                <div className="scoreRow"><ScoreRing score={covenantScore({ lpLockedPct: cov.lp.partnerLocked + cov.lp.creatorLocked, lpVestingPct: cov.lp.partnerVesting + cov.lp.creatorVesting, lpUnlockedPct: cov.lp.partnerUnlocked, lockedPctOfSupply: cov.lockedPct, creatorSharePct: cov.creatorSharePct, cliffFeeBps: cov.cliffFeeBps, migrationFeeBps: cov.migrationFeeBps, hasCovenant: true, lpVestingDays: (cov.lpVestCliffHours + cov.lpVestPeriods * cov.lpVestFreqHours) / 24, teamVestingDays: (cov.vestCliffHours + cov.vestPeriods * cov.vestFreqHours) / 24 }).score} label="Preview score" /><p className="logline"><b>Preview score before you sign.</b> Buyers will see this exact score and its warnings, read back from the locked rules.</p></div>
              </>
            ) : <p className="logline bad">Not ready to launch yet: {preview.error} Go back and fix that step, the summary above still shows your current numbers.</p>}
          </div>
          <div className="row">
            <button className="btn primary" onClick={account ? launchToken : connect} disabled={!!busy}>{account ? 'Lock the rules and launch' : 'Connect wallet to launch'}</button>
          </div>
          <details className="detailBox">
            <summary className="detailToggle">Advanced: launch reusing existing locked rules</summary>
            <p className="sub">Your token inherits every rule in that Config, permanently. Read the preview first. Launch stays off until the rules below are on screen.</p>
            <div className="row">
              <input style={{ maxWidth: 220 }} placeholder="Existing Config ID" aria-label="Existing Config ID" value={reuseConfigId} onChange={(e) => { setReuseConfigId(e.target.value); setReusePreview(null); }} />
              <button className="btn ghost" onClick={previewReuseConfig} disabled={!!busy}>Preview those rules</button>
              <button className="btn ghost" onClick={account ? launchFromConfig : connect} disabled={!!busy || (account ? !(reusePreview && reusePreview.id === reuseConfigId && reusePreview.enabled) : false)}>{account ? 'Launch reusing those rules' : 'Connect wallet to reuse rules'}</button>
            </div>
            {reusePreview && reusePreview.id === reuseConfigId && (
              <div className="receiptBox">
                <p className="logline"><b>Config {reusePreview.id} rules you would inherit{reusePreview.enabled ? '' : ' (not enabled, launch blocked)'}:</b> liquidity locked for good {fmt(reusePreview.facts.lpLockedPct)}%, released over time {fmt(reusePreview.facts.lpVestingPct)}%, free {fmt(reusePreview.facts.lpUnlockedPct)}%, team share held back {fmt(reusePreview.facts.lockedPctOfSupply)}% of supply, creator fee share {fmt(reusePreview.facts.creatorSharePct)}%, trading fee {bpsPct(reusePreview.facts.cliffFeeBps)}, pool opening fee {bpsPct(reusePreview.facts.migrationFeeBps)}.</p>
                <p className="logline">Score {covenantScore(reusePreview.facts).score} of 100, {covenantScore(reusePreview.facts).grade}. {SCORE_LABEL}</p>
                {covenantScore(reusePreview.facts).flags.length > 0 && <p className="logline bad">Flags: {covenantScore(reusePreview.facts).flags.join('; ')}</p>}
              </div>
            )}
          </details>
          </>)}
          <div className="row wizardNav">
            <button className="btn ghost" onClick={() => goStep(Math.max(1, createStep - 1))} disabled={createStep === 1}>Back</button>
            <button className="btn primary" onClick={() => goStep(Math.min(3, createStep + 1))} disabled={createStep === 3}>Continue</button>
            <span className="sub">Step {createStep} of 3. Rules become permanent only when you launch in step 3.</span>
          </div>
        </section>

        )}
        {view === 'token' && (<>
        <section className="card span2 reveal" id="token">
          <nav className="breadcrumb" aria-label="Breadcrumb"><button className="crumb" onClick={() => go('discover')}>Discover</button><span aria-hidden="true">/</span><span aria-current="page">{displaySymbol || 'Token'}</span></nav>
          <h1 className="pageTitle" data-view-title tabIndex={-1}>{selected ? `${displaySymbol || 'Token'}${displayName && displayName !== displaySymbol ? ` · ${displayName}` : ''}` : 'Token'}</h1>
          {selected ? (
            <>
              <p className="sub"><b>{displaySymbol || 'Token'}</b> {displayName} · Config {selected.configId || 'unread'} · token <a href={addrUrl(selected.token)} target="_blank" rel="noreferrer">{short(selected.token)}</a> · curve <a href={addrUrl(selected.curve)} target="_blank" rel="noreferrer">{short(selected.curve)}</a>{displayCreator ? <> · creator <a href={addrUrl(displayCreator)} target="_blank" rel="noreferrer">{short(displayCreator)}</a></> : ''}{curveState?.status === 3 && curveState.canonicalPool !== ZERO ? <> · pool <a href={addrUrl(curveState.canonicalPool)} target="_blank" rel="noreferrer">{short(curveState.canonicalPool)}</a></> : ''}</p>
              <p className="sub">Public page for this token and its locked rules. Every number below is read from chain. Testnet only, no real money.</p>
              <p className="logline">Token address, the only identity that cannot be copied: <span className="mono">{selected.token}</span> <button className="btn tiny ghost" onClick={async () => { if (await copyText(selected.token)) { setCopiedKey('tokenAddr'); showToast('Token address copied.'); } }}>{copiedKey === 'tokenAddr' ? 'Address copied' : 'Copy full address'}</button></p>
              <p className="honest">Names and symbols can be copied by anyone. A token with the same name and a different address is a different token. Check the full address above before you buy.</p>
              {curveState && curveStateFor === selected.curve ? (<>
              {progress && curveState.status !== 3 && <Progress pct={progress.progressBps / 100} label="Progress toward opening the pool" />}
              <p className="sub">Status <b>{STATUS[curveState.status] ?? curveState.status}</b> · trading fee {bpsPct(curveState.currentFeeBps)} · money in curve {humanEth(curveState.quoteReserve)} WETH · pool opens at {humanEth(curveState.migrationQuoteThreshold)} WETH{progress && curveState.status !== 3 ? ` · ${Number((progress.progressBps / 100).toFixed(2))}% of the way there` : ''}{remaining !== null ? ` · still needs ${humanEth(remaining as bigint)} WETH net` : ''}</p>
              <CovenantCurveChart key={selected.curve} example={false} title={`${displaySymbol || 'Token'} on its launch curve`} statusLabel={STATUS[curveState.status]} alloc={facts ? { locked: facts.lpLockedPct, vesting: facts.lpVestingPct, unlocked: facts.lpUnlockedPct } : null} initialPct={curveState.status === 3 ? 100 : progress ? progress.progressBps / 100 : null} />
              <details className="rawDetail"><summary>Exact chain numbers</summary><p className="mono">quoteReserve {curveState.quoteReserve.toString()} raw · threshold {curveState.migrationQuoteThreshold.toString()} raw{remaining !== null ? ` · remaining ${(remaining as bigint).toString()} raw` : ''}</p></details>
              </>) : <p className="sub" aria-live="polite">Reading this token from chain…</p>}
              {facts && (
                <div className="receiptBox tokenSummary">
                  <div className="scoreRow"><ScoreRing score={covenantScore(facts).score} /><div>
                    <p className="logline"><b>Score {covenantScore(facts).score} of 100, {covenantScore(facts).grade}.</b> {SCORE_LABEL} Liquidity locked {fmt(facts.lpLockedPct)}% · released over time {fmt(facts.lpVestingPct)}% · free {fmt(facts.lpUnlockedPct)}% · team locked {fmt(facts.lockedPctOfSupply)}%</p>
                    {curveState && curveStateFor === selected.curve && <p className="logline">Promises: {promises.map((r) => `${r.label} ${r.statusLabel}`).join(' · ')}</p>}
                    {covenantScore(facts).flags.length > 0 && <p className="logline bad">Flags: {covenantScore(facts).flags.join('; ')}</p>}
                  </div></div>
                  <div className="row tight">
                    <button className="btn tiny ghost" onClick={() => copyCovenantLink(selected)}>{copiedKey === `link:${selected.curve}` ? 'Token link copied' : 'Copy token link'}</button>
                    <button className="btn tiny ghost" onClick={async () => { if (await copyText(covenantSummary(displayName, displaySymbol, selected.configId, facts))) { setCopiedKey('card'); showToast('Summary copied.'); } }}>{copiedKey === 'card' ? 'Summary copied' : 'Copy summary'}</button>
                  </div>
                </div>
              )}
              {facts && (
                <details className="detailBox" open={detailOpen}>
                  <summary className="detailToggle">The locked rules in detail, read from Config {selected.configId}</summary>
                <div className="receiptBox">
                  <p className="logline">Liquidity locked for good {fmt(facts.lpLockedPct)}% · released over time {fmt(facts.lpVestingPct)}% · free {fmt(facts.lpUnlockedPct)}%</p>
                  <p className="logline">Team share held back {humanUnits(BigInt(String(facts.lockedTotal ?? 0)), selected.decimals ?? 9)} tokens ({fmt(facts.lockedPctOfSupply)}% of supply), locked when the pool opens</p>
                  <p className="logline">Creator fee share {fmt(facts.creatorSharePct)}% of trading fees · trading fee {bpsPct(facts.cliffFeeBps)} ({facts.cliffFeeBps} bps, 100 bps = 1%) · pool opening fee {bpsPct(facts.migrationFeeBps)}</p>
                  <p className="logline">Partner recipient <a href={addrUrl(facts.partnerRecipient)} target="_blank" rel="noreferrer">{short(facts.partnerRecipient)}</a> · liquidity partner <a href={addrUrl(facts.lpPartner)} target="_blank" rel="noreferrer">{short(facts.lpPartner)}</a> · <a href={addrUrl(REGISTRY)} target="_blank" rel="noreferrer">Config registry</a></p>
                  <p className="logline">Score weights: liquidity locked for good 40, released over time 20, team share held back 20, fee restraint 20.</p>
                </div>
                </details>
              )}
              <details className="detailBox" open={detailOpen}>
                <summary className="detailToggle">Promise status and evidence ({promises.filter((r) => r.status === 'fulfilled' || r.status === 'unlocked').length} of {promises.length} settled)</summary>
              <h3>Promise status, from chain state only</h3>
              <table className="promiseTable">
                <thead><tr><th>Promise</th><th>Status</th><th>Evidence</th></tr></thead>
                <tbody>
                  {promises.map((r) => (
                    <tr key={r.key}>
                      <td><b>{r.label}</b></td>
                      <td><span className={`pill ${r.status}`}>{r.statusLabel}</span></td>
                      <td>{r.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="sub">Status changes only when the chain state changes.</p>
              </details>
              <div className="receiptBox tradePanel">
              <h2 className="stepHead">Trade on the launch curve</h2>
              {curveState && curveStateFor === selected.curve && curveState.status !== 1 && (
                <p className="sub">Trading on the curve is closed for this token. Status: <b>{STATUS[curveState.status]}</b>. Preview and trade buttons stay off.</p>
              )}
              <div className="row" role="group" aria-label="Buy or sell">
                <button className={`btn ${side === 'buy' ? 'primary' : 'ghost'}`} aria-pressed={side === 'buy'} onClick={() => setSide('buy')}>Buy with WETH</button>
                <button className={`btn ${side === 'sell' ? 'primary' : 'ghost'}`} aria-pressed={side === 'sell'} onClick={() => setSide('sell')}>Sell {selected.symbol || 'token'}</button>
                {[0.001, 0.002, 0.005, 0.01].map((v) => <button key={v} className="btn tiny ghost" aria-pressed={amount === String(v)} onClick={() => setAmount(String(v))}>{v} {side === 'buy' ? 'WETH' : (selected.symbol || 'token')}</button>)}
                {side === 'sell' && balances.token && <button className="btn tiny ghost" onClick={() => setAmount(String(Number(balances.token) / 4))}>Sell 25% of mine</button>}
              </div>
              <label className="field">Amount ({side === 'buy' ? 'WETH you spend' : `${selected.symbol || 'token'} you sell`})
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
              {account
                ? <p className="sub">Your balances: {humanStr(balances.eth)} ETH for gas · {humanStr(balances.weth)} WETH · {humanStr(balances.token)} {selected.symbol}</p>
                : <p className="sub">You are signed out. You can preview a buy or sell without a wallet. Connect a wallet to see your balances and to trade. Testnet only, no real money.</p>}
              <p className="sub">Slippage limit 1%: if the price moves more than that before your trade lands, it does not go through at a worse price.</p>
              <div className="row">
                <button className="btn ghost" onClick={getQuote} disabled={!!busy || curveState?.status !== 1}>Preview {side}</button>
                <button className="btn ghost" onClick={account ? wrap : connect} disabled={!!busy || (account ? curveState?.status !== 1 : false)}>{account ? 'Convert ETH to WETH' : 'Connect wallet to convert ETH'}</button>
                <button className="btn primary" onClick={account ? () => trade(false) : connect} disabled={!!busy || (account ? curveState?.status !== 1 : false)}>{account ? (side === 'buy' ? 'Buy' : 'Sell') : 'Connect wallet to trade'}</button>
                <button className="btn ghost" onClick={() => selected && refreshCurve(selected).catch(fail)} disabled={!!busy}>Refresh state</button>
              </div>
              {(busy || error) && <p className="sub" role="status">{busy ? `${busy}…` : error}</p>}
              {quote && <div className="quoteBox"><p className="sub">Preview at block {Number(quote.block).toLocaleString('en-US')}: you receive about <b>{quote.side === 'buy' ? humanUnits(quote.amountOut, selected.decimals ?? 9) + ' ' + (selected.symbol || '') : humanEth(quote.amountOut) + ' WETH'}</b>, and at least <b>{quote.side === 'buy' ? humanUnits((quote.amountOut * 99n) / 100n, selected.decimals ?? 9) + ' ' + (selected.symbol || '') : humanEth((quote.amountOut * 99n) / 100n) + ' WETH'}</b> after the 1% slippage limit. Checked again fresh before signing.</p>
              <details className="rawDetail"><summary>Exact preview numbers</summary><p className="mono">amountOut {quote.amountOut.toString()} raw · fee {quote.fee.toString()} raw · fill {quote.fill.kind} · consumed {quote.fill.consumedAmountIn.toString()} raw · refundable {quote.fill.refundableAmountIn.toString()} raw</p></details></div>}
              </div>
            </>
          ) : <EmptyCurve text="Launch a token in the studio, or pick a live launch in Discover. The covenant travels with the token into this room." />}
        </section>

        <section className="card span2 reveal" id="graduation">
          <h2>Opening the pool</h2>
          {selected && curveState ? (
            <details className="detailBox" open={detailOpen}>
              <summary className="detailToggle">Pool opening steps and actions · now: {STATUS[curveState.status] ?? curveState.status}</summary>
              <div className="stepsCol">
                <p className={curveState.status >= 1 ? 'done' : ''}>1 · Selling on launch curve {curveState.status === 1 ? `(${Number(((progress?.progressBps ?? 0) / 100).toFixed(2))}% of the way to opening the pool)` : ''}</p>
                <p className={curveState.status >= 2 ? 'done' : ''}>2 · Ready to open pool {curveState.status === 2 ? '(final buy landed)' : ''}</p>
                <p className={curveState.status >= 3 ? 'done' : ''}>3 · Pool open, locked rules carried out {curveState.status === 3 ? `pool ${short(curveState.canonicalPool)}` : ''}</p>
              </div>
              {curveState.status === 1 && <p className="sub">The final buy is checked before signing. If it is more than the curve needs, the extra is refunded. Set the amount above the remaining need, preview it, then close the curve.</p>}
              <div className="row">
                <button className="btn primary" onClick={account ? () => trade(true) : connect} disabled={!!busy || (account ? curveState.status !== 1 : false)}>{account ? 'Final buy and close curve' : 'Connect wallet for final buy'}</button>
                <button className="btn primary" onClick={account ? migrate : connect} disabled={!!busy || (account ? curveState.status !== 2 : false)}>{account ? 'Open the pool, carry out the locks' : 'Connect wallet to open pool'}</button>
              </div>
              {curveState.status === 3 && (
                <div className="receiptBox">
                  <h3>Opened pool, read only here</h3>
                  <p className="logline">Canonical pool <a href={addrUrl(curveState.canonicalPool)} target="_blank" rel="noreferrer">{short(curveState.canonicalPool)}</a>{poolState ? ` · reserves ${humanUnits(poolState.reserveBase, selected.decimals ?? 9)} ${selected.symbol} / ${humanEth(poolState.reserveQuote)} WETH · pool fee ${bpsPct(poolState.currentFeeBps)}` : ' · pool state unread'}</p>
                  <p className="logline">Swapping in this opened pool is not offered in Aftercurve yet. The Ammora SDK 0.4.2 refuses the auto-route for this concentrated pool, so we show the pool and its reserves instead of pretending a swap works. <a href={addrUrl(curveState.canonicalPool)} target="_blank" rel="noreferrer">Open the pool on the explorer</a></p>
                  <p className="logline">Liquidity handout and team locks were carried out by the pool opening transaction. Its receipt is the proof.</p>
                </div>
              )}
              <details className="detailBox">
                <summary className="detailToggle">Creator and operator actions, after pool opening</summary>
                <p className="sub">Only the creator or the receiver named in the locked rules can use these. Leftover tokens go to that receiver. Extra money in the curve can be claimed while the pool is ready to open. Creator transfer is a handover, not a rule change: the locked rules do not change.</p>
                <div className="row">
                  <button className="btn tiny" onClick={() => curveAction('leftover')} disabled={!!busy}>Withdraw leftover</button>
                  <button className="btn tiny" onClick={() => curveAction('surplus')} disabled={!!busy}>Claim surplus</button>
                  <button className="btn tiny ghost" onClick={() => curveAction('transfer')} disabled={!!busy}>Transfer creator to delegate box</button>
                </div>
              </details>
            </details>
          ) : <EmptyCurve text="Pick a launch in Discover to see its graduation state." />}
        </section>

        </>)}
        {view === 'unlocks' && (
        <section className="card span2 reveal" id="vesting">
          <h1 className="pageTitle" data-view-title tabIndex={-1}>Unlock schedule</h1>
          <p className="sub">See when held back tokens unlock, and claim the ones already due. This page is for team members and anyone named as a lock recipient. Everyone else can read it without a wallet.</p>
          {!account && <div className="receiptBox"><h2 className="stepHead">Signed out</h2><p className="logline">You do not need a Config ID or a lock address to start. Your saved lock below is read automatically. Connect your wallet and this page shows whether anything is claimable for you, then lets you claim it to the recipient named in the lock.</p><button className="btn primary" onClick={connect} disabled={busy === 'Connecting wallet'}>Connect wallet</button></div>}
          {selected && facts && !lockState && (
            <div className="receiptBox">
              <h2 className="stepHead">What the locked rules promise</h2>
              <p className="logline">Team share held back in Config {selected.configId}: {humanUnits(BigInt(String(facts.lockedTotal ?? 0)), displayDecimals)} {displaySymbol} ({fmt(facts.lockedPctOfSupply)}% of supply), locked when the pool opens.</p>
              <p className="logline">Liquidity released over time: {fmt(facts.lpVestingPct)}% of the pool. The schedule below shows claimed, claimable, first unlock and next unlock from chain.</p>
            </div>
          )}
          <label className="field">Lock address (saved locks read automatically)<input placeholder="0x…" value={lockAddr} onChange={(e) => setLockAddr(e.target.value)} /></label>
          <div className="row">
            <button className="btn" onClick={() => readLock(lockAddr)} disabled={!!busy}>Read lock</button>
            <button className={account && lockState && account.toLowerCase() !== String(lockState.recipient).toLowerCase() ? 'btn ghost' : 'btn primary'} onClick={account ? claimLock : connect} disabled={!!busy || (account ? (!lockState || lockState.claimable === 0n) : false)}>{account ? 'Claim unlocked tokens' : 'Connect wallet to claim'}</button>
          </div>
          <p className="sub" role="status">{busy ? `${busy}…` : error ? error : !lockState ? 'Reading the saved lock from chain…' : lockState.claimable === 0n ? 'Nothing is claimable yet. The next unlock date is on the board below.' : account && account.toLowerCase() !== String(lockState.recipient).toLowerCase() ? `The recipient of this lock is ${short(lockState.recipient)}, not your connected wallet ${short(account)}. Claiming still sends the tokens to the recipient, never to you.` : account ? 'You are the recipient. Claim sends the unlocked amount to you. A simulation runs first.' : 'Connect the recipient wallet to claim. A simulation runs first.'}</p>
          <div className="unlockBoardSlot" aria-live="polite">
          {savedLocks.length > 0 && <div className="row">{savedLocks.map((a) => <button key={a} className="btn tiny ghost" onClick={() => readLock(a)}>{short(a)}</button>)}</div>}
          {lockState && (
            <div className="receiptBox">
              <p className="logline">Recipient <a href={addrUrl(lockState.recipient)} target="_blank" rel="noreferrer">{short(lockState.recipient)}</a> · token <a href={addrUrl(lockState.token)} target="_blank" rel="noreferrer">{short(lockState.token)}</a> · creator {short(lockState.creator)}</p>
              <p className="logline">Total locked {humanUnits(lockState.totalAmount, boardDecimals)} {boardSymbol} · already claimed {humanUnits(lockState.totalClaimed, boardDecimals)} · claimable now <b>{humanUnits(lockState.claimable, boardDecimals)} {boardSymbol}</b> · held in the lock contract {humanUnits(lockState.tokenBalance, boardDecimals)} (that includes the claimable part above)</p>
              <details className="rawDetail"><summary>Exact chain numbers</summary><p className="mono">total {lockState.totalAmount.toString()} raw · claimed {lockState.totalClaimed.toString()} raw · claimable {lockState.claimable.toString()} raw · held {lockState.tokenBalance.toString()} raw</p></details>
              <p className="logline">First unlock {fmtDate(Number(lockState.cliffTime))} · then {lockState.numberOfPeriods} unlocks, one every {humanStr(String(Number(lockState.frequency) / 60))} minutes · ends {fmtDate(Number(lockState.endTime))}{lockState.completed ? ' · completed' : ''}{lockState.cancelled ? ' · cancelled' : ''}</p>
              <p className="sub">Only the recipient can claim, capped at the amount reviewed in this snapshot.</p>
              {board && (
                <>
                  <h3>Unlock board</h3>
                  <div className="unlockGrid">
                    <p>Total locked<b>{fmtRaw(board.total)} {boardSymbol}</b></p>
                    <p>Claimed<b>{fmtRaw(board.claimed)} ({fmt(board.claimedPct)}%)</b></p>
                    <p>Claimable now<b>{fmtRaw(board.claimable)} ({fmt(board.claimablePct)}%)</b></p>
                    <p>Not yet unlocked<b>{fmtRaw(board.remaining)} ({fmt(board.remainingPct)}%)</b></p>
                    <p>First unlock<b>{board.cliffTime ? fmtDate(board.cliffTime) : 'none'}</b></p>
                    <p>Next unlock<b>{board.nextUnlock ? `${fmtRaw(board.nextUnlock.amount)} ${boardSymbol} on ${fmtDate(board.nextUnlock.time)} (${board.nextUnlock.kind === 'cliff' ? 'first unlock' : board.nextUnlock.kind})` : board.scheduleComplete ? 'schedule complete' : 'none scheduled'}</b></p>
                    <p>Schedule ends<b>{board.endTime ? fmtDate(board.endTime) : 'not read yet'}</b></p>
                    <p>Share of supply<b>{board.pctOfSupply !== null ? `${fmt(board.pctOfSupply)}% locked in total, ${fmt(board.remainingPctOfSupply ?? 0)}% still locked` : 'supply not read yet, not estimated'}</b></p>
                  </div>
                  <Progress pct={board.claimedPct} label="Share of locked tokens already claimed" />
                  {board.cancelled && <p className="logline bad">This lock reports cancelled on chain. Amounts above are the last read snapshot.</p>}
                  <div className="row tight">
                    <button className="btn tiny ghost" onClick={downloadIcs} disabled={!board.nextUnlock}>Download unlock calendar (.ics)</button>
                    <button className="btn tiny ghost" onClick={copyReminder}>{copiedKey === 'reminder' ? 'Reminder copied' : 'Copy unlock reminder'}</button>
                  </div>
                  <p className="sub">Reminders are local: a calendar file and copied text. No backend, no account, no email collected. Holder concentration is not shown because no holder data is read.</p>
                </>
              )}
            </div>
          )}
          </div>
          <details className="detailBox">
            <summary className="detailToggle">Advanced: create a separate team lock</summary>
            <p className="sub">The covenant already locks the team share at pool opening. This separate lock is optional, for tokens you hold yourself, and is not part of the locked launch rules.</p>
          <label className="field">Recipient<input placeholder="0x…" value={newLock.recipient} onChange={(e) => setNewLock({ ...newLock, recipient: e.target.value })} /></label>
          <div className="row3">
            <label className="field">Amount (token)<input inputMode="decimal" value={newLock.amount} onChange={(e) => setNewLock({ ...newLock, amount: e.target.value })} /></label>
            <label className="field">First unlock after (minutes)<input inputMode="numeric" value={newLock.cliffMinutes} onChange={(e) => setNewLock({ ...newLock, cliffMinutes: e.target.value })} /></label>
            <label className="field">Periods<input inputMode="numeric" value={newLock.periods} onChange={(e) => setNewLock({ ...newLock, periods: e.target.value })} /></label>
          </div>
          <label className="field">Every (minutes)<input inputMode="numeric" value={newLock.freqMinutes} onChange={(e) => setNewLock({ ...newLock, freqMinutes: e.target.value })} /></label>
          <p className="sub">10% at first unlock, the rest split evenly. Approval is for the exact amount only.</p>
          <button className="btn" onClick={account ? createLock : connect} disabled={!!busy}>{account ? 'Create team lock' : 'Connect wallet to create a lock'}</button>
          </details>
        </section>

        )}
        {view === 'portfolio' && (<>
        <section className="card reveal" id="fees">
          <h1 className="pageTitle" data-view-title tabIndex={-1}>Portfolio</h1>
          <p className="sub">Creator and partner fees, split exactly as the locked rules say. Connect the earning wallet to claim. Testnet only, no real money.</p>
          {claimable ? claimable.map((r: any) => (
            <p key={r.label} className="logline">{r.label} {short(r.addr)} · claimable <b>{humanEth(r.weth)} WETH</b> · <b>{selected ? humanUnits(r.token, selected.decimals ?? 9) : '0'} {selected?.symbol}</b></p>
          )) : <p className="sub">Connect a wallet and pick a launch to read claimable fees for you, the creator and the partner.</p>}
          {claimable && <details className="rawDetail"><summary>Exact chain numbers</summary>{claimable.map((r: any) => <p key={r.label} className="mono">{r.label}: {r.weth.toString()} raw WETH · {r.token.toString()} raw token</p>)}</details>}
          <div className="row">
            <button className="btn primary" onClick={account ? () => claimFees('weth') : connect} disabled={!!busy}>{account ? 'Claim my WETH fees' : 'Connect wallet to claim fees'}</button>
            <button className="btn ghost" onClick={account ? () => claimFees('token') : connect} disabled={!!busy}>{account ? 'Claim my token fees' : 'Connect wallet to claim fees'}</button>
          </div>
          {(busy || error) && <p className="sub" role="status">{busy ? `${busy}…` : error}</p>}
          <details className="detailBox">
            <summary className="detailToggle">Advanced: fee claim delegate</summary>
            <label className="field">Delegate address<input placeholder="0x…" value={delegate} onChange={(e) => setDelegate(e.target.value)} /></label>
            <button className="btn" onClick={account ? setFeeDelegate : connect} disabled={!!busy}>{account ? 'Set fee claim delegate' : 'Connect wallet to set delegate'}</button>
          </details>
          <p className="sub">Partner fees are claimed to the treasury, then the treasury decides what to do with them. No automatic reinvestment loop is promised.</p>
        </section>

        <section className="card reveal" id="portfolio">
          <h2>Wallet and receipts</h2>
          {account ? (
            <>
              <p className="logline mono">{account}</p>
              <p className="logline">{humanStr(balances.eth)} ETH for gas · {humanStr(balances.weth)} WETH{selected ? ` · ${humanStr(balances.token)} ${selected.symbol}` : ''}</p>
              <p className="logline">Watching {watch.length} launches · {savedLocks.length} saved locks · {log.filter((l) => l.hash).length} receipt transactions this browser</p>
              <p className="sub">Position value and PnL are not shown: without a complete cost basis they would be invented numbers. Balances, claimable fees and vesting are read from chain.</p>
            </>
          ) : <p className="sub">Connect a wallet to see balances, claimable fees and your receipts. Discovery and reading locked rules work signed out.</p>}
          <h3>Receipts, explorer proof</h3>
          <p className="sub">Only confirmed transactions are listed, each with its explorer link. Local notes without a transaction are not proof and are not shown here.</p>
          {log.filter((l) => l.hash).length === 0 && <EmptyCurve text="Every confirmed transaction will appear here with its explorer link." />}
          {log.filter((l) => l.hash).map((l, i) => (
            <p key={i} className={l.ok ? 'logline' : 'logline bad'}>{l.at ? <span className="receiptTime">{new Date(l.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })} · </span> : <span className="receiptTime">earlier session · </span>}{l.text}{l.hash && <> · <a href={txUrl(l.hash)} target="_blank" rel="noreferrer">tx {short(l.hash)}</a></>}</p>
          ))}
        </section>
        </>)}
      </main>

      <footer>
        <div className="footerGrid">
          <div>
            <p className="brand footerBrand"><span className="curveMark" aria-hidden="true" /> Aftercurve</p>
            <p>A token launchpad where the locks are written before the token is sold. Proven on GIWA Sepolia testnet. No real money, no mainnet date claimed.</p>
          </div>
          <nav aria-label="Footer">
            <h2 className="footerHead">Explore</h2>
            {([['discover', 'Discover'], ['create', 'Create'], ['token', 'Token'], ['unlocks', 'Unlocks'], ['portfolio', 'Portfolio']] as [View, string][]).map(([v, label]) => <button key={v} className="footerLink" onClick={() => go(v)}>{label}</button>)}
          </nav>
          <div>
            <h2 className="footerHead">Contracts</h2>
            <p>LaunchFactory <a href={addrUrl(FACTORY)} target="_blank" rel="noreferrer">{short(FACTORY)}</a></p>
            <p>ConfigRegistry <a href={addrUrl(REGISTRY)} target="_blank" rel="noreferrer">{short(REGISTRY)}</a></p>
            <p>TokenLock factory <a href={addrUrl(LOCK_FACTORY)} target="_blank" rel="noreferrer">{short(LOCK_FACTORY)}</a></p>
          </div>
          <div>
            <h2 className="footerHead">Honesty</h2>
            <p>Every transaction is simulated before your wallet signs, and approvals are for the exact amount only.</p>
          </div>
        </div>
        <p className="footerMeta">Aftercurve v0.12.0 · GIWA Sepolia testnet (chain 91342), no real money · Ammora SDK 0.4.2</p>
      </footer>
      <dialog ref={scoreDialogRef} className="modal" aria-labelledby="scoreModalTitle">
        <h2 id="scoreModalTitle">How the score works</h2>
        <button className="modalClose" aria-label="Close" onClick={() => scoreDialogRef.current?.close()}>×</button>
        <p className="sub">Score is out of 100. Higher means more is locked. It is not a safety guarantee. Four published weights over the locked launch rules.</p>
        <ul className="scoreWeights">
          <li><b>Liquidity locked for good</b><span>40 points</span></li>
          <li><b>Liquidity released over time</b><span>20 points</span></li>
          <li><b>Team share held back</b><span>20 points</span></li>
          <li><b>Fee restraint</b><span>20 points</span></li>
        </ul>
        <p className="sub">Vesting points scale with duration: 1 hour earns a quarter, 90 days earns full. With no liquidity locked for good, the score is capped at 54, below Solid, however long the vesting is. Flags call out free liquidity, short vesting, a thin team lock, or heavy fees.</p>
        <form method="dialog"><button className="btn primary">Got it</button></form>
      </dialog>
      <div className="toastLive" role="status" aria-live="polite">{toast && <div className="toast"><span className="toastSeal" aria-hidden="true">✓</span>{toast}</div>}</div>
      {showTop && <button className="backTop" aria-label="Back to top" onClick={() => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })}>↑ Top</button>}
    </div>
  );
}
