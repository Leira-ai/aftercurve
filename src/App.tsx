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
import { creatorAnalytics } from './analytics';
import { isNonZeroAddress, sanitizeStoredTreasury } from './address';
import { compareRows, toggleCompare } from './compare';
import { resolveTheme, type ThemeChoice } from './theme';
import { PREVIEW_STYLES, parsePreviewStyle, previewDefaultTheme, resolveStyle } from './preview';

// viem + Ammora SDK + chain clients: lazy chunk, loaded on first chain use.
let heavyCache: Promise<any> | null = null;
const heavy = () => (heavyCache ??= import('./heavy'));

type Launch = { token: Address; curve: Address; configId: string; creator: Address; block: string; name?: string; symbol?: string; decimals?: number; status?: number; progressBps?: number; facts?: any; quoteReserve?: string; threshold?: string };
type LogLine = { text: string; hash?: string; ok?: boolean };

// Filled from the verified testnet run in scripts/proof.json. Empty until then.
const DEMO = { token: '0xdFD5CD0ED1C30FD81768863de2dDeB1CccD63AEc', curve: '0x7dDDFD949Bf97DE4f06d92ac363e99b1Fe188e35', configId: '186', creator: '0x1346479278d70C4FBaC34814Aa1011811A5Cd735', treasury: '0x1Db6CbD44eb1b5fC429df122Fd2f7bD40BA283b7', lock: '0x4f61B4c08caf37B69B11db9522Afca632823f09d', symbol: 'ACURVE', name: 'Aftercurve' };

function load<T>(k: string, d: T): T { try { const v = localStorage.getItem('aftercurve:' + k); return v ? JSON.parse(v) : d; } catch { return d; } }
function save(k: string, v: unknown) { try { localStorage.setItem('aftercurve:' + k, JSON.stringify(v)); } catch { /* cache only */ } }
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 4 });
const STATUS = ['Uninitialized', 'Trading on curve', 'Ready to migrate', 'Migrated'];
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

function ScoreRing({ score, size = 76, label = 'Covenant Score' }: { score: number; size?: number; label?: string }) {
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

/* Covenant curve chart: price is a formula of progress, graduation is a
   threshold, and the covenant allocation sits under the axis. Scrub it. */
function CovenantCurveChart({ initialPct = 72, title = 'The covenant curve' }: { initialPct?: number; title?: string }) {
  const [pct, setPct] = useState(initialPct);
  const W = 440, H = 330, L = 46, R = 414, T = 32, B = 252;
  const priceAt = (p: number) => Math.pow(1 / (1 - 0.86 * p), 2);
  const maxLog = Math.log10(priceAt(1));
  const x = (p: number) => L + p * (R - L);
  const y = (p: number) => B - (Math.log10(priceAt(p)) / maxLog) * (B - T);
  const pts = Array.from({ length: 41 }, (_, i) => i / 40);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join(' ');
  const area = `${line} L${R} ${B} L${L} ${B} Z`;
  const p = pct / 100;
  const stage = pct >= 100 ? 'Ready to migrate, covenant executes' : pct >= 80 ? 'Near graduation' : 'Trading on curve';
  return (
    <div className="heroArt chartPanel">
      <div className="chartHead">
        <span className="chartTitle">{title}</span>
        <span className="chartReadout" aria-live="polite">{pct}% to graduation · price {priceAt(p).toFixed(1)}x launch · {stage}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bonding curve chart. At ${pct} percent of the graduation threshold the price is ${priceAt(p).toFixed(1)} times the launch price. ${stage}.`}>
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
        <line className="crossLine" x1={x(p)} x2={x(p)} y1={y(p)} y2={B} />
        <circle className="chartDot" cx={x(p)} cy={y(p)} r="7" />
        <g className="sealGroup chartSeal">
          <circle className="sealPulse" cx={R} cy={y(1)} r="16" />
          <circle className="sealCore" cx={R} cy={y(1)} r="10" />
          <path className="sealCheck" d={`M${R - 5} ${y(1)} l4 4 l7 -8`} />
        </g>
        <text className="axisLabel strong" x={L} y={B + 22}>launch</text>
        <text className="axisLabel" x={(L + R) / 2} y={B + 22} textAnchor="middle">reserve to threshold</text>
        <text className="axisLabel strong thresholdLabel" x={R} y={B + 22} textAnchor="end">graduation</text>
        <text className="axisLabel" x={L} y={20}>price vs launch, log scale</text>
      </svg>
      <label className="scrubLabel">Scrub graduation progress
        <input className="scrub" type="range" min={0} max={100} step={1} value={pct} aria-label="Graduation progress percent" onChange={(e) => setPct(Number(e.target.value))} />
      </label>
      <div className="allocBar" role="img" aria-label="Example covenant LP allocation: 60 percent permanent lock, 35 percent vesting, 5 percent unlocked">
        <span className="alloc locked" style={{ width: '60%' }}>LP locked 60%</span>
        <span className="alloc vesting" style={{ width: '35%' }}>vesting 35%</span>
        <span className="alloc open" style={{ width: '5%' }} aria-hidden="true" />
      </div>
      <p className="chartNote">Example covenant split. Every launch carries its own, locked in its Config before the first trade.</p>
    </div>
  );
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
  const [selected, setSelected] = useState<Launch | null>(() => fromLink());
  const [tokenMeta, setTokenMeta] = useState<{ name?: string; symbol?: string; decimals?: number }>({});
  const [log, setLog] = useState<LogLine[]>(() => load('log', []));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const [tokenName, setTokenName] = useState('Aftercurve');
  const [tokenSymbol, setTokenSymbol] = useState('ACURVE');
  const [treasury, setTreasury] = useState<string>(() => sanitizeStoredTreasury(load('treasury', ''), DEMO.treasury));
  const [cov, setCov] = useState<CovenantInput>(() => load('cov', {
    treasury: ZERO as Address, supplyTokens: 20000000, salePct: 50, lockedPct: 5,
    cliffPctOfLocked: 10, vestPeriods: 9, vestFreqHours: 1, vestCliffHours: 0.02,
    creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100,
    lp: { partnerUnlocked: 5, partnerLocked: 40, creatorLocked: 20, partnerVesting: 10, creatorVesting: 25 },
    lpVestPeriods: 10, lpVestFreqHours: 1, lpVestCliffHours: 0.17,
  }));
  const [reuseConfigId, setReuseConfigId] = useState('');

  const [curveState, setCurveState] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [progress, setProgress] = useState<any>(null);
  const [poolState, setPoolState] = useState<any>(null);
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amount, setAmount] = useState('0.002');
  const [quote, setQuote] = useState<any>(null);
  const [balances, setBalances] = useState<{ eth: string; weth: string; token: string }>({ eth: '', weth: '', token: '' });
  const [claimable, setClaimable] = useState<any>(null);
  const [delegate, setDelegate] = useState('');
  const [lockAddr, setLockAddr] = useState<string>(() => load('lock', DEMO.lock));
  const [lockState, setLockState] = useState<any>(null);
  const [savedLocks, setSavedLocks] = useState<string[]>(() => load('locks', DEMO.lock ? [DEMO.lock] : []));
  const [newLock, setNewLock] = useState({ recipient: '', amount: '1000', cliffMinutes: '1', periods: '9', freqMinutes: '10' });

  const say = (text: string, hash?: string, ok = true) => setLog((l) => { const next = [{ text, hash, ok }, ...l].slice(0, 40); save('log', next); return next; });
  const fail = (e: any) => { const m = e?.shortMessage || e?.message || String(e); setError(m); say(m, undefined, false); };
  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setError(''); try { await fn(); } catch (e) { fail(e); } finally { setBusy(''); } };
  const needWallet = () => { if (!account || !walletRef.current) throw new Error('Connect your wallet first.'); };

  const [preview, setPreview] = useState<{ ok: true; built: any } | { ok: false; error: string }>({ ok: false, error: 'Loading covenant builder…' });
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
        found = part.map((l) => ({ token: l.args.token, curve: l.args.curve, configId: l.args.configId.toString(), creator: l.args.creator, block: l.blockNumber.toString() })).concat(found);
        if (found.length >= 24) break;
        await sleep(300);
      }
      found = found.slice(-24).reverse();
      if (found.length) setLaunches([...found]);
      const enrichOne = async (l: Launch) => {
        try {
          l.name = await publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'name' });
          l.symbol = await publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'symbol' });
          l.decimals = await publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: 'decimals' });
          const curve = new AmmoraV4LaunchCurveClient(publicClient as any, l.curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
          const st: any = await curve.getStateAtBlock(head);
          l.status = st.status; l.quoteReserve = st.quoteReserve.toString(); l.threshold = st.migrationQuoteThreshold.toString();
          try { l.progressBps = (await curve.getMigrationProgressAtBlock(head)).progressBps; } catch { /* status still shown */ }
          if (l.configId !== '6') {
            const cfg: any = await getAmmoraV4ConfigAtBlock(publicClient as any, REGISTRY, BigInt(l.configId), head);
            const f = covenantFacts(cfg.config);
            l.facts = { ...f, lockedTotal: f.lockedTotal.toString() };
          }
        } catch { /* keep address-only row */ }
      };
      const queue = found.slice(0, 12);
      for (let i = 0; i < queue.length; i += 2) {
        await Promise.all(queue.slice(i, i + 2).map(enrichOne));
        setLaunches([...found]);
        if (i === 4) save('launches', found);
        await sleep(350);
      }
      if (found.length) { setLaunches(found); save('launches', found); }
    } catch (e) { fail(e); } finally { setDiscovering(false); }
  }, []);

  useEffect(() => { discover(); }, [discover]);
  useEffect(() => {
    if (!selected && DEMO.curve) setSelected({ token: DEMO.token as Address, curve: DEMO.curve as Address, configId: DEMO.configId, creator: DEMO.creator as Address, block: '', name: DEMO.name, symbol: DEMO.symbol, decimals: 9 });
  }, []); // eslint-disable-line
  useEffect(() => {
    const onHash = () => { const linked = fromLink(); if (linked) { setSelected(linked); setView('token'); window.scrollTo({ top: 0 }); } };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const selectLaunch = (l: Launch) => {
    setSelected(l); setView('token'); window.scrollTo({ top: 0 });
    window.history.replaceState(null, '', covenantUrlFor(l));
  };
  const copyCovenantLink = async (l: Launch) => {
    const ok = await copyText(covenantUrlFor(l));
    setCopiedKey(ok ? `link:${l.curve}` : '');
    if (ok) { say(`Public Covenant link copied for ${l.symbol || short(l.token)}. It opens this token signed out, no wallet needed.`); showToast('Covenant link copied. It opens signed out.'); }
  };

  const refreshCurve = useCallback(async (l: Launch) => {
    const { publicClient, AmmoraV4LaunchCurveClient, ARLClient, erc20Abi, feeVaultAbi, getAmmoraV4ConfigAtBlock } = await heavy();
    const head = await publicClient.getBlockNumber();
    setBlock(head.toString());
    const curve = new AmmoraV4LaunchCurveClient(publicClient as any, l.curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
    const st: any = await curve.getStateAtBlock(head);
    setCurveState(st);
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
      setClaimable(rows);
    }
    return { head, st };
  }, [account]);

  useEffect(() => { if (selected) refreshCurve(selected).catch(fail); setQuote(null); }, [selected, account]); // eslint-disable-line

  const connect = () => run('Connecting wallet', async () => {
    const { connectWallet } = await heavy();
    const { account: a, wallet } = await connectWallet();
    walletRef.current = wallet; setAccount(a);
    if (!isNonZeroAddress(treasury)) { setTreasury(a); save('treasury', a); say('Treasury set to your connected wallet. Change it in the studio if fees should go elsewhere.'); }
    say(`Wallet connected: ${a}`);
  });

  const setCovField = (k: keyof CovenantInput, v: number) => { const next = { ...cov, [k]: v }; setCov(next); save('cov', next); };
  const setLp = (k: keyof CovenantInput['lp'], v: number) => { const next = { ...cov, lp: { ...cov.lp, [k]: v } }; setCov(next); save('cov', next); };
  const applyPreset = (name: string) => { const next = { ...cov, ...PRESETS[name], lp: { ...cov.lp, ...(PRESETS[name].lp || {}) } } as CovenantInput; setCov(next); save('cov', next); say(`Preset applied: ${name}. Nothing is locked until you launch.`); };

  const launchToken = () => run('Locking covenant and launching token', async () => {
    const { buildRegisterConfigAndCreateAmmoraV4Launch, ammoraLaunchFactoryV4Abi, decodeEventLog, simulateAndSend } = await heavy();
    needWallet();
    if (!tokenName.trim() || !tokenSymbol.trim()) throw new Error('Give the token a name and symbol.');
    if (!isNonZeroAddress(treasury)) throw new Error('Set a non-zero treasury / partner recipient address first. That address receives partner fees, the LP partner share and leftover, immutably. The zero address and the demo treasury are never used.');
    if (!preview.ok) throw new Error('Covenant preview is not valid: ' + preview.error);
    const built = buildRegisterConfigAndCreateAmmoraV4Launch(preview.built.config, preview.built.segments, {
      name: tokenName.trim(), symbol: tokenSymbol.trim().toUpperCase(),
      metadataURI: 'https://leira-ai.github.io/aftercurve/', creatorMetadataURI: '',
      tokenDecimals: 9, callback: ZERO, callbackData: '0x',
    });
    say(`Covenant Config built by Ammora SDK 0.4.2. Graduation threshold ${formatEther(preview.built.threshold)} WETH. Simulating, then your wallet signs.`);
    const { hash, receipt } = await simulateAndSend(walletRef.current, account as Address, { to: FACTORY, data: built.data, value: built.value });
    const ev: any = (ammoraLaunchFactoryV4Abi as unknown as any[]).find((x) => x.name === 'LaunchCreated');
    let created: Launch | null = null;
    for (const lg of receipt.logs) {
      try { const d: any = decodeEventLog({ abi: [ev], data: lg.data, topics: lg.topics }); if (d.eventName === 'LaunchCreated') created = { token: d.args.token, curve: d.args.curve, configId: d.args.configId.toString(), creator: d.args.creator, block: receipt.blockNumber.toString(), name: tokenName.trim(), symbol: tokenSymbol.trim().toUpperCase(), decimals: 9 }; } catch { /* other logs */ }
    }
    if (!created) throw new Error('Launch receipt had no LaunchCreated event. Check the explorer link.');
    selectLaunch(created); save('treasury', treasury);
    say(`Token ${created.symbol} launched. Covenant locked in Config ${created.configId} before the first trade.`, hash);
    discover();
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
    say(`Launched from existing Config ${reuseConfigId}. The covenant in that Config now governs this token too.`, hash);
    discover();
  });

  const curveClient = async () => {
    if (!selected) throw new Error('Pick a launch first.');
    const { publicClient, AmmoraV4LaunchCurveClient } = await heavy();
    return new AmmoraV4LaunchCurveClient(publicClient as any, selected.curve, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
  };
  const getQuote = () => run('Quoting at a fresh block', async () => {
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
      say(`Approving exactly ${req.amount.toString()} raw units to ${short(req.spender)}`);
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
    if (finalFill && fill.kind !== 'graduation-boundary') throw new Error(`This buy is classified "${fill.kind}", not a graduation boundary. Increase the amount so the curve can close, or use a normal buy.`);
    const plan = await curve.planSwapExactInput({
      includedAmountIn: amountIn, baseForQuote: !finalFill && side === 'sell',
      allowPartialFill: fill.allowPartialFill, slippageBps: 100,
      recipient: account as Address, deadline: BigInt(Math.floor(Date.now() / 1000) + 1800),
    });
    await approveExact(plan.approvalRequirement);
    say(`Fill class ${fill.kind}. Consumed ${fill.consumedAmountIn.toString()} raw, refundable ${fill.refundableAmountIn.toString()} raw. Minimum out ${plan.quote.minimumAmountOut.toString()} raw.`);
    const { hash } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say(finalFill ? 'Final buy confirmed. The curve should now be Ready to migrate.' : `${side === 'buy' ? 'Buy' : 'Sell'} confirmed on curve ${short(selected.curve)}`, hash);
    await refreshCurve(selected);
  });
  const wrap = () => run('Wrapping ETH to WETH', async () => {
    const { parseEther, encodeFunctionData, simulateAndSend } = await heavy();
    needWallet();
    const value = parseEther(amount || '0');
    if (value <= 0n) throw new Error('Enter the ETH amount to wrap in the amount box.');
    const data = encodeFunctionData({ abi: [{ type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] }] as any, functionName: 'deposit' });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, { to: WETH, data, value });
    say(`Wrapped ${amount} ETH into WETH`, hash);
    if (selected) await refreshCurve(selected);
  });
  const migrate = () => run('Migrating to the graduated pool', async () => {
    const { publicClient, simulateAndSend } = await heavy();
    needWallet();
    if (!selected) throw new Error('Pick a launch first.');
    const head = await publicClient.getBlockNumber();
    const plan = await (await curveClient()).planMigrateAtBlock(head);
    say('Migration plan revalidated at a fresh block. This executes the covenant: LP distribution and creator vesting escrow are created by the adapter.');
    const { hash, receipt } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say(`Migrated. Canonical pool is now live and the covenant receipts are in this transaction.`, hash);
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
    const feeToken = asset === 'weth' ? WETH : selected.token;
    const mine = claimable?.find((r: any) => r.label === 'you');
    const due = asset === 'weth' ? mine?.weth : mine?.token;
    if (!due || due === 0n) throw new Error('Nothing claimable for this wallet in that asset yet.');
    const data = encodeFunctionData({ abi: feeVaultAbi as any, functionName: 'claimFor', args: [feeToken, account as Address, account as Address] });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, { to: curveState.feeVault, data });
    say(`Claimed ${due.toString()} raw units of ${asset === 'weth' ? 'WETH' : selected.symbol} fees`, hash);
    await refreshCurve(selected);
  });
  const setFeeDelegate = () => run('Setting fee claim delegate', async () => {
    const { encodeFunctionData, feeVaultAbi, simulateAndSend } = await heavy();
    needWallet();
    if (!curveState) throw new Error('Load a launch first.');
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
    setLockState(st); setLockAddr(addr); save('lock', addr);
    if (!savedLocks.includes(addr)) { const next = [addr, ...savedLocks].slice(0, 8); setSavedLocks(next); save('locks', next); }
    say(`Lock ${short(addr)} read at block ${head.toString()}: claimable ${st.claimable.toString()} raw, claimed ${st.totalClaimed.toString()} of ${st.totalAmount.toString()}.`);
  });
  const claimLock = () => run('Claiming vesting', async () => {
    const { publicClient, AmmoraTokenLockClient, giwaSepoliaTokenLockDeployment, simulateAndSend } = await heavy();
    needWallet();
    if (!lockState) throw new Error('Read a lock first.');
    const head = await publicClient.getBlockNumber();
    const plan: any = await new AmmoraTokenLockClient(publicClient as any, giwaSepoliaTokenLockDeployment).planClaimAtBlock({ lock: lockState.address, caller: account as Address, blockNumber: head, maximumAmount: lockState.claimable });
    const { hash } = await simulateAndSend(walletRef.current, account as Address, plan.transaction);
    say(`Vesting claimed: ${plan.amount.toString()} raw units to the recipient`, hash);
    await readLock(lockState.address);
  });
  const createLock = () => run('Creating separate team lock', async () => {
    const { publicClient, parseUnits, AmmoraTokenLockClient, giwaSepoliaTokenLockDeployment, simulateAndSend } = await heavy();
    needWallet();
    if (!selected) throw new Error('Pick a launch first. The lock holds that token.');
    if (!isNonZeroAddress(newLock.recipient)) throw new Error('Enter a non-zero vesting recipient. Locked tokens cannot vest to the zero address.');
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

  const toggleWatch = (curve: string) => { const next = watch.includes(curve) ? watch.filter((c) => c !== curve) : [curve, ...watch]; setWatch(next); save('watch', next); };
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
  const analytics = useMemo(() => creatorAnalytics(launches), [launches]);
  const facts = config ? covenantFacts(config.config) : selected?.facts;
  const remaining = curveState && curveState.status === 1 ? (curveState.migrationQuoteThreshold > curveState.quoteReserve ? curveState.migrationQuoteThreshold - curveState.quoteReserve : 0n) : null;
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
      : `Aftercurve: ${boardSymbol || 'token'} vesting ${board && board.claimable > 0n ? `has ${fmtRaw(board.claimable)} claimable now` : 'has no future unlock scheduled'}. Covenant: ${boardUrl}`;
    if (await copyText(text)) { setCopiedKey('reminder'); say('Unlock reminder copied. Paste it anywhere.'); showToast('Unlock reminder copied.'); }
  };

  const demoLaunch: Launch = { token: DEMO.token as Address, curve: DEMO.curve as Address, configId: DEMO.configId, creator: DEMO.creator as Address, block: '', name: DEMO.name, symbol: DEMO.symbol, decimals: 9, status: 3, facts: { lpLockedPct: 60, lpVestingPct: 35, lpUnlockedPct: 5, lockedPctOfSupply: 5, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true } };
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
  const creatorRecord = displayCreator ? analytics.rows.find((r) => r.creator.toLowerCase() === String(displayCreator).toLowerCase()) : undefined;
  const VIEW_ORDER: View[] = ['discover', 'create', 'token', 'unlocks', 'portfolio'];
  const scrollMem = useRef<Partial<Record<View, number>>>({});
  const go = (v: View) => {
    scrollMem.current[view] = window.scrollY;
    if (v === view) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    document.documentElement.dataset.navDir = VIEW_ORDER.indexOf(v) > VIEW_ORDER.indexOf(view) ? 'forward' : 'back';
    const apply = () => flushSync(() => setView(v));
    const doc = document as any;
    if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(apply);
    else apply();
    window.scrollTo({ top: v === 'discover' ? (scrollMem.current.discover ?? 0) : 0 });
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
        <div className="topmeta">
          <span className="netPill" data-tip="Testnet only. No real funds."><span className="netDot" aria-hidden="true" />GIWA Sepolia · 91342</span>
          <button className="btn ghost themeToggle" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}><span className="themeIcon" aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>{theme === 'dark' ? 'Light' : 'Dark'}</button>
          <button className="btn ghost" onClick={connect} disabled={!!busy}>{account ? short(account) : <>Connect<span className="walletWord">{' wallet'}</span></>}</button>
        </div>
      </header>
      <nav className="nav" aria-label="Main">
        {([['discover', 'Discover'], ['create', 'Create'], ['token', 'Token'], ['unlocks', 'Unlocks'], ['portfolio', 'Portfolio']] as [View, string][]).map(([v, label]) => (
          <button key={v} className={`navBtn ${view === v ? 'active' : ''}`} onClick={() => go(v)} aria-current={view === v ? 'page' : undefined}>{label}</button>
        ))}
      </nav>

      {view === 'discover' && (
      <section className="hero">
        <div className="heroCopy">
        <p className="kicker">GIWA Sepolia testnet</p>
        <h1>Lock the promise before the token exists.</h1>
        <p className="lede">Creators lock LP, team vesting, and fee recipients into an immutable covenant before launch. Buyers read it before they trade.</p>
        </div>
        <CovenantCurveChart />
        <div className="heroSearch">
          <span className="searchWrap"><input id="launchSearch" aria-label="Search launches" placeholder="Search token or Config" value={query} onChange={(e) => setQuery(e.target.value)} />{query ? <button className="clearSearch" aria-label="Clear search" onClick={() => setQuery('')}>×</button> : <kbd className="searchKbd" aria-hidden="true">/</kbd>}</span>
          <button className="btn primary" onClick={() => go('create')}>Create a covenant</button>
        </div>
        <div className="carousel railWrap reveal" role="region" aria-roledescription="carousel" aria-label="Featured covenants">
          <div className="railHead">
            <h2 className="railTitle">Featured covenants</h2>
            <span className="railCount" aria-live="polite">{Math.min(railIdx + 1, featuredList.length)} of {featuredList.length}</span>
            <span className="railBtns">
              <button className="btn tiny ghost railBtn" aria-label="Previous featured covenant" disabled={featuredList.length < 2} onClick={() => scrollRail(-1)}>←</button>
              <button className="btn tiny ghost railBtn" aria-label="Next featured covenant" disabled={featuredList.length < 2} onClick={() => scrollRail(1)}>→</button>
            </span>
          </div>
          <div className="rail" ref={railRef} tabIndex={0} aria-label="Featured covenant cards, scroll sideways"
            onScroll={onRailScroll}
            onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); scrollRail(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); scrollRail(-1); } }}>
            {featuredList.map((l, i) => (
              <article className="railCard featured" key={l.curve} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${featuredList.length}: ${l.symbol || short(l.token)}`}>
                <div className="railCardTop">
                  <p className="kicker">#{i + 1} covenant · Config {l.configId}</p>
                  <span className={`pill ${l.status === 3 ? 'fulfilled' : l.status === 1 ? 'active' : 'waiting'}`}>{l.status !== undefined ? STATUS[l.status] : 'reading chain…'}</span>
                </div>
                <h3 className="railSymbol">{l.symbol || short(l.token)} <span className="sub">{l.name || ''}</span></h3>
                {l.facts?.hasCovenant ? (<>
                  <div className="railScore">
                    <span data-tip="Transparent score from on-chain Config facts. Not a safety claim."><ScoreRing score={covenantScore(l.facts).score} size={68} /></span>
                    <span className="promiseChips">
                      <span className="chip">LP locked {fmt(l.facts.lpLockedPct)}%</span>
                      <span className="chip">LP vesting {fmt(l.facts.lpVestingPct)}%</span>
                      <span className="chip">Team locked {fmt(l.facts.lockedPctOfSupply)}%</span>
                    </span>
                  </div>
                  {l.progressBps !== undefined && l.status !== 3 && <Progress pct={l.progressBps / 100} label="Featured graduation progress" />}
                </>) : <p className="sub">Covenant facts unread from chain yet. Refresh in a few seconds.</p>}
                <div className="featuredActions">
                  <button className="btn" onClick={() => selectLaunch(l)}>Read its covenant</button>
                  <button className="btn tiny ghost" onClick={() => scoreDialogRef.current?.showModal()}>How the score works</button>
                </div>
              </article>
            ))}
            {featuredList.length === 1 && (
              <article className="railCard ghostCard" aria-label="Next featured slot">
                <p className="kicker">Next featured slot</p>
                <h3 className="railSymbol">Your covenant here</h3>
                <p className="sub">Only one covenant qualifies in the current window. The next launch with a readable covenant takes this slot, ranked by Covenant Score.</p>
                <div className="featuredActions">
                  <button className="btn" onClick={() => go('create')}>Create a covenant</button>
                  <button className="btn tiny ghost" onClick={discover} disabled={discovering}>{discovering ? 'Reading chain…' : 'Refresh from chain'}</button>
                </div>
              </article>
            )}
          </div>
          <div className="railFoot">
            <span className="dots" aria-label="Choose featured covenant">
              {featuredList.map((l, i) => <button key={l.curve} aria-label={`Featured ${i + 1}: ${l.symbol || short(l.token)}`} aria-current={i === railIdx ? 'true' : undefined} className={`dot ${i === railIdx ? 'active' : ''}`} onClick={() => scrollRailTo(i)} />)}
            </span>
            <span className="railProgress" aria-hidden="true"><span style={{ width: `${featuredList.length < 2 ? 100 : ((railIdx + 1) / featuredList.length) * 100}%` }} /></span>
          </div>
        </div>
        <div className="timeline reveal">
          {['Write the covenant', 'Read it before trading', 'Watch graduation execute it'].map((s, i) => (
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
          <h2>Discover launches, read their covenants</h2>
          <p className="sub">Live from chain. No indexer, no sample data. {discovering ? 'Reading chain…' : ''}</p>
          <div className="row">
            {(['all', 'watching', 'trading', 'near', 'ready', 'migrated', 'covenant'] as const).map((f) => (
              <button key={f} className={`btn tiny ${stageFilter === f ? 'primary' : 'ghost'}`} onClick={() => setStageFilter(f)}>{f === 'near' ? 'Near graduation' : f === 'covenant' ? 'With covenant' : f[0].toUpperCase() + f.slice(1)}</button>
            ))}
            <button className="btn tiny ghost" onClick={discover} disabled={discovering}>Refresh from chain</button>
            <label className="sub">Sort <select aria-label="Sort launches" value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}><option value="new">Newest</option><option value="progress">Graduation progress</option><option value="score">Covenant Score</option></select></label>
          </div>
          <div className="launches">
            {discovering && !filtered.length && [0,1,2,3].map((i) => <div key={i} className="launch skeleton" aria-hidden="true"><span className="skLine w40" /><span className="skLine w80" /><span className="skLine w60" /></div>)}
            {(showAllLaunches ? filtered : filtered.slice(0, 8)).map((l) => (
              <div key={l.curve} className={`launch reveal ${selected?.curve === l.curve ? 'active' : ''}`}>
                <button className="launchMain" onClick={() => selectLaunch(l)}>
                  <b>{l.symbol || short(l.token)}</b><span>{l.name || 'Token'} · Config {l.configId}</span>
                  <span>{l.status !== undefined ? STATUS[l.status] : 'Reading chain…'}{l.progressBps !== undefined && l.status !== 3 ? ` · graduation ${(l.progressBps / 100).toFixed(1)}%` : ''}</span>
                  {l.progressBps !== undefined && l.status !== 3 && <Progress pct={l.progressBps / 100} label={`Graduation progress for ${l.symbol || 'token'}`} />}
                  {l.facts?.hasCovenant
                    ? <span className="seal">Covenant Score {covenantScore(l.facts).score}/100 · LP locked {fmt(l.facts.lpLockedPct)}% · LP vesting {fmt(l.facts.lpVestingPct)}% · team locked {fmt(l.facts.lockedPctOfSupply)}%</span>
                    : <span className="seal plain">No covenant facts in Config</span>}
                  <span className="mono">curve {short(l.curve)} · creator {short(l.creator)}</span>
                </button>
                <div className="row tight">
                  <button className="btn tiny ghost" onClick={() => toggleWatch(l.curve)}>{watch.includes(l.curve) ? 'Watching' : 'Watch'}</button>
                  <button className="btn tiny ghost" onClick={() => copyCovenantLink(l)}>{copiedKey === `link:${l.curve}` ? 'Covenant link copied' : 'Copy Covenant link'}</button>
                  <button className="btn tiny ghost" onClick={() => { const next = toggleCompare(compare, l.curve); setCompare(next); save('compare', next); }}>{compare.includes(l.curve) ? 'Comparing' : 'Compare'}</button>
                </div>
              </div>
            ))}
            {filtered.length > 8 && <button className="btn ghost" onClick={() => setShowAllLaunches((v) => !v)}>{showAllLaunches ? 'Show fewer launches' : `Show all ${filtered.length} launches`}</button>}
            {!filtered.length && !discovering && <EmptyCurve text="No launches in this stage in the current window. The public RPC is slow; refresh in a few seconds." />}
          </div>
          {compareLaunches.length > 0 && (
            <div className="receiptBox">
              <h3>Compare covenants</h3>
              <p className="sub">Side by side from the same immutable Config facts. Pick up to two tokens with the Compare button. A higher score is a stronger lock, not a safety claim.</p>
              <div className="compareWrap"><table className="promiseTable compareTable">
                <thead><tr><th>Fact</th>{compareLaunches.map((l) => <th key={l.curve}>{l.symbol || short(l.token)} · Config {l.configId}</th>)}</tr></thead>
                <tbody>{compareRows(compareLaunches).map((r) => <tr key={r.label}><td><b>{r.label}</b></td>{r.values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
              </table></div>
              <button className="btn tiny ghost" onClick={() => { setCompare([]); save('compare', []); }}>Clear comparison</button>
            </div>
          )}
          {analytics.rows.length > 0 && (
            <div className="receiptBox">
              <h3>Creator analytics in this window</h3>
              <p className="sub">{analytics.windowLabel} Graduations and covenants are harder to fake than trades.</p>
              <p className="logline">Window totals: {analytics.totalLaunches} launches · {analytics.totalMigrated} migrated · {analytics.totalCovenant} with covenant · average Covenant Score {analytics.avgScore ?? 'unread'}{analytics.scored ? ` over ${analytics.scored} read Configs` : ''} · stages {analytics.stages.trading} trading, {analytics.stages.ready} ready, {analytics.stages.migrated} migrated</p>
              {analytics.rows.map((r) => <p key={r.creator} className="logline mono">{short(r.creator)} · {r.launches} launches · {r.migrated} migrated · {r.covenant} with covenant · avg score {r.avgScore ?? 'unread'}{r.scored ? ` (${r.scored} read)` : ''} · stages {r.stages.trading} trading / {r.stages.ready} ready / {r.stages.migrated} migrated</p>)}
            </div>
          )}
        </section>
        <section className="card span2 reveal faqCard">
          <h2>Before you trade</h2>
          {[['What exactly is locked before launch?', 'LP permanent lock and vesting shares, team vesting escrow, fee recipients and fee rates, all inside the immutable Ammora Config. The token is born pointing at that Config, so the promise cannot be edited afterwards.'],
            ['Is Covenant Score a safety claim?', 'No. It is a transparent reading of on-chain Config facts with published weights: LP permanent lock 40, LP vesting 20, team escrow 20, fee restraint 20. A high score means a stronger lock, not a safe token.'],
            ['What happens at graduation?', 'The final buy is classified before signing, migration executes the covenant, LP is distributed as promised, and the team escrow is created. Aftercurve shows each step from chain state in the graduation cockpit.'],
            ['Why is pool swapping not offered?', 'SDK 0.4.2 refuses the concentrated factory auto-route as unsupported on chain 91342. Aftercurve stops honestly at graduation instead of routing around its own SDK.']].map(([q, a]) => (
            <details key={q} className="faq"><summary>{q}</summary><p className="sub">{a}</p></details>
          ))}
        </section>

        </>)}
        {view === 'create' && (
        <section className="card span2 reveal" id="studio">
          <h1 className="pageTitle">Covenant studio</h1>
          <p className="sub">Set the promise once. It locks into the immutable Config at launch. Price path is fixed and disclosed before you sign.</p>
          <div className="wizard" role="tablist" aria-label="Create steps">
            {[['1', 'Token'], ['2', 'Covenant'], ['3', 'Review and launch']].map(([n, label]) => (
              <button key={n} role="tab" aria-selected={createStep === Number(n)} className={`navBtn ${createStep === Number(n) ? 'active' : ''}`} onClick={() => setCreateStep(Number(n))}>{n}. {label}</button>
            ))}
          </div>
          <Progress pct={(createStep / 3) * 100} label={`Create step ${createStep} of 3`} />
          {createStep === 2 && (
          <div className="row">
            <button className="btn tiny" onClick={() => applyPreset('balanced')}>Balanced covenant</button>
            <button className="btn tiny" onClick={() => applyPreset('lockedHeavy')}>Locked heavy</button>
            <button className="btn tiny" onClick={() => applyPreset('treasuryFirst')}>Treasury first</button>
          </div>)}
          {createStep === 1 && <p className="sub">Step 1 of 3: name the token and choose who receives partner fees. Nothing is locked yet.</p>}
          {createStep !== 3 && (
          <div className="cols">
            {createStep === 1 && (<div>
              <label className="field">Token name<input value={tokenName} onChange={(e) => setTokenName(e.target.value)} /></label>
              <label className="field">Symbol<input value={tokenSymbol} onChange={(e) => setTokenSymbol(e.target.value)} /></label>
              <label className="field">Treasury / partner recipient (partner fees, LP partner share, leftover). Empty by default; connecting a wallet fills your own address.
                <input placeholder="0x… your treasury, never prefilled with a demo address" value={treasury} onChange={(e) => setTreasury(e.target.value)} /></label>
              <label className="field">Total supply (tokens)<input inputMode="numeric" value={cov.supplyTokens} onChange={(e) => setCovField('supplyTokens', Number(e.target.value) || 0)} /></label>
              <label className="field">Sold on curve (%)<input inputMode="decimal" value={cov.salePct} onChange={(e) => setCovField('salePct', Number(e.target.value) || 0)} /></label>
              <label className="field">Team allocation locked at graduation (% of supply)<input inputMode="decimal" value={cov.lockedPct} onChange={(e) => setCovField('lockedPct', Number(e.target.value) || 0)} /></label>
              <label className="field">Cliff unlock (% of locked)<input inputMode="decimal" value={cov.cliffPctOfLocked} onChange={(e) => setCovField('cliffPctOfLocked', Number(e.target.value) || 0)} /></label>
              <div className="row3">
                <label className="field">Vest periods<input inputMode="numeric" value={cov.vestPeriods} onChange={(e) => setCovField('vestPeriods', Number(e.target.value) || 0)} /></label>
                <label className="field">Every (hours)<input inputMode="decimal" value={cov.vestFreqHours} onChange={(e) => setCovField('vestFreqHours', Number(e.target.value) || 0)} /></label>
                <label className="field">Cliff (hours)<input inputMode="decimal" value={cov.vestCliffHours} onChange={(e) => setCovField('vestCliffHours', Number(e.target.value) || 0)} /></label>
              </div>
              <p className="sub">Demo schedules can run in minutes. On mainnet a creator would choose days to months here, and buyers would see exactly that.</p>
            </div>)}
            {createStep === 2 && (<div>
              <h3>Where graduated LP goes (%)</h3>
              {([['partnerLocked', 'Treasury, permanent lock'], ['creatorLocked', 'Creator, permanent lock'], ['partnerVesting', 'Treasury, vesting'], ['creatorVesting', 'Creator, vesting'], ['partnerUnlocked', 'Treasury, unlocked']] as const).map(([k, label]) => (
                <label className="field" key={k}>{label}<span className="sliderRow"><input type="range" min={0} max={100} step={1} value={cov.lp[k]} aria-label={`${label} percent`} onChange={(e) => setLp(k, Number(e.target.value))} /><input className="sliderNum" inputMode="decimal" value={cov.lp[k]} onChange={(e) => setLp(k, Number(e.target.value) || 0)} /></span></label>
              ))}
              <div className="row3">
                <label className="field">LP vest periods<input inputMode="numeric" value={cov.lpVestPeriods} onChange={(e) => setCovField('lpVestPeriods', Number(e.target.value) || 0)} /></label>
                <label className="field">Every (hours)<input inputMode="decimal" value={cov.lpVestFreqHours} onChange={(e) => setCovField('lpVestFreqHours', Number(e.target.value) || 0)} /></label>
                <label className="field">Cliff (hours)<input inputMode="decimal" value={cov.lpVestCliffHours} onChange={(e) => setCovField('lpVestCliffHours', Number(e.target.value) || 0)} /></label>
              </div>
              <label className="field">Creator share of non-protocol fees (%)<input inputMode="decimal" value={cov.creatorSharePct} onChange={(e) => setCovField('creatorSharePct', Number(e.target.value) || 0)} /></label>
              <div className="row3">
                <label className="field">Trading fee (bps)<input inputMode="numeric" value={cov.cliffFeeBps} onChange={(e) => setCovField('cliffFeeBps', Number(e.target.value) || 0)} /></label>
                <label className="field">Migration fee (bps)<input inputMode="numeric" value={cov.migrationFeeBps} onChange={(e) => setCovField('migrationFeeBps', Number(e.target.value) || 0)} /></label>
              </div>
              <p className="sub">Compounding fee is fixed at 0 in concentrated graduation. The SDK validator rejects any other value, so Aftercurve shows that instead of promising a compounding loop it cannot execute.</p>
            </div>)}
            <aside className="receiptBox createAside" aria-label="Covenant summary so far">
              <h3>Your covenant so far</h3>
              <p className="sub">Fields start from a balanced example. Edit anything, nothing locks until step 3.</p>
              <div className="scoreRow"><ScoreRing score={covenantScore({ lpLockedPct: cov.lp.partnerLocked + cov.lp.creatorLocked, lpVestingPct: cov.lp.partnerVesting + cov.lp.creatorVesting, lpUnlockedPct: cov.lp.partnerUnlocked, lockedPctOfSupply: cov.lockedPct, creatorSharePct: cov.creatorSharePct, cliffFeeBps: cov.cliffFeeBps, migrationFeeBps: cov.migrationFeeBps, hasCovenant: true }).score} label="Preview Covenant Score" />
              <p className="logline"><b>{tokenSymbol || 'TOKEN'}</b> · LP locked {cov.lp.partnerLocked + cov.lp.creatorLocked}% · vesting {cov.lp.partnerVesting + cov.lp.creatorVesting}% · unlocked {cov.lp.partnerUnlocked}% · team locked {cov.lockedPct}% of supply</p></div>
              <div className="allocBar" aria-hidden="true">
                <span className="alloc locked" style={{ width: `${cov.lp.partnerLocked + cov.lp.creatorLocked}%` }}>locked</span>
                <span className="alloc vesting" style={{ width: `${cov.lp.partnerVesting + cov.lp.creatorVesting}%` }}>vesting</span>
                <span className="alloc open" style={{ width: `${cov.lp.partnerUnlocked}%` }} />
              </div>
            </aside>
          </div>
          )}
          {createStep === 3 && (<>
          <div className="receiptBox">
            <h3>Covenant preview, who gets what</h3>
            {preview.ok ? (
              <>
                <p className="logline">Graduation threshold <b>{formatEther(preview.built.threshold)} WETH</b> of net curve reserve · migration base reserve <b>{fmt(Number(formatUnits(preview.built.baseThreshold, 9)))} tokens</b></p>
                <p className="logline">Curve sale <b>{fmt(Number(formatUnits(preview.built.saleAllocationRaw, 9)))} tokens</b> · team vesting escrow at graduation <b>{fmt(Number(formatUnits(preview.built.lockedBaseRaw, 9)))} tokens</b> to the creator, cliff then {cov.vestPeriods} periods</p>
                <p className="logline">LP at migration: {cov.lp.partnerLocked + cov.lp.creatorLocked}% permanent lock, {cov.lp.partnerVesting + cov.lp.creatorVesting}% vesting, {cov.lp.partnerUnlocked}% unlocked to treasury</p>
                <p className="logline">Fees: creator {cov.creatorSharePct}% of non-protocol, partner remainder to the treasury below. Config 6 is quarantined and never used. This Config is immutable once registered.</p>
                {isNonZeroAddress(treasury)
                  ? <p className="logline">Recipient locked into this covenant, check every character: <span className="mono">{treasury.trim()}</span> receives partner fees, the LP partner share and leftover.</p>
                  : <p className="logline bad">No treasury recipient set. Launch is blocked until you enter a non-zero recipient address above; connecting a wallet fills it with your own address. Fees are never locked to a demo or zero address.</p>}
                <div className="scoreRow"><ScoreRing score={covenantScore({ lpLockedPct: cov.lp.partnerLocked + cov.lp.creatorLocked, lpVestingPct: cov.lp.partnerVesting + cov.lp.creatorVesting, lpUnlockedPct: cov.lp.partnerUnlocked, lockedPctOfSupply: cov.lockedPct, creatorSharePct: cov.creatorSharePct, cliffFeeBps: cov.cliffFeeBps, migrationFeeBps: cov.migrationFeeBps, hasCovenant: true }).score} label="Preview Covenant Score" /><p className="logline"><b>Preview Covenant Score before you sign.</b> Buyers will see this exact score and its flags, read back from the immutable Config.</p></div>
              </>
            ) : <p className="logline bad">Not launchable yet: {preview.error}</p>}
          </div>
          <div className="row">
            <button className="btn primary" onClick={launchToken} disabled={!!busy || !account}>{account ? 'Lock covenant and launch' : 'Connect wallet to launch'}</button>
          </div>
          <div className="row">
            <input style={{ maxWidth: 220 }} placeholder="Existing Config ID" value={reuseConfigId} onChange={(e) => setReuseConfigId(e.target.value)} />
            <button className="btn ghost" onClick={launchFromConfig} disabled={!!busy || !account}>Launch reusing that Config</button>
            <span className="sub">Same covenant, next token. Readiness and enabled state are checked on chain first.</span>
          </div>
          </>)}
          <div className="row wizardNav">
            <button className="btn ghost" onClick={() => setCreateStep(Math.max(1, createStep - 1))} disabled={createStep === 1}>Back</button>
            <button className="btn primary" onClick={() => setCreateStep(Math.min(3, createStep + 1))} disabled={createStep === 3}>Continue</button>
            <span className="sub">Step {createStep} of 3. The covenant becomes immutable only when you launch in step 3.</span>
          </div>
        </section>

        )}
        {view === 'token' && (<>
        <section className="card span2 reveal" id="token">
          <nav className="breadcrumb" aria-label="Breadcrumb"><button className="crumb" onClick={() => go('discover')}>Discover</button><span aria-hidden="true">/</span><span aria-current="page">{displaySymbol || 'Token'} covenant</span></nav>
          <h1 className="pageTitle">Token room</h1>
          {selected ? (
            <>
              <p className="sub"><b>{displaySymbol || 'Token'}</b> {displayName} · Config {selected.configId || 'unread'} · token <a href={addrUrl(selected.token)} target="_blank" rel="noreferrer">{short(selected.token)}</a> · curve <a href={addrUrl(selected.curve)} target="_blank" rel="noreferrer">{short(selected.curve)}</a>{displayCreator ? <> · creator <a href={addrUrl(displayCreator)} target="_blank" rel="noreferrer">{short(displayCreator)}</a></> : ''}{curveState?.status === 3 && curveState.canonicalPool !== ZERO ? <> · pool <a href={addrUrl(curveState.canonicalPool)} target="_blank" rel="noreferrer">{short(curveState.canonicalPool)}</a></> : ''}</p>
              <p className="sub">Public covenant page. Every number below is read from chain.</p>
              {curveState && progress && curveState.status !== 3 && <Progress pct={progress.progressBps / 100} label="Graduation progress" />}
              {curveState && <p className="sub">Status <b>{STATUS[curveState.status] ?? curveState.status}</b> · fee {curveState.currentFeeBps / 100}% · quote reserve {formatEther(curveState.quoteReserve)} WETH · threshold {formatEther(curveState.migrationQuoteThreshold)} WETH{progress && curveState.status !== 3 ? ` · graduation ${(progress.progressBps / 100).toFixed(2)}%` : ''}{remaining !== null ? ` · still needs ${formatEther(remaining as bigint)} WETH net` : ''}</p>}
              {curveState && <CovenantCurveChart key={selected.curve + curveState.status} title={`${displaySymbol || 'Token'} on its curve`} initialPct={curveState.status === 3 ? 100 : Math.round((progress?.progressBps ?? 0) / 100)} />}
              {facts && (
                <div className="receiptBox tokenSummary">
                  <div className="scoreRow"><ScoreRing score={covenantScore(facts).score} /><div>
                    <p className="logline"><b>Covenant Score {covenantScore(facts).score}/100, {covenantScore(facts).grade}.</b> LP locked {fmt(facts.lpLockedPct)}% · LP vesting {fmt(facts.lpVestingPct)}% · team locked {fmt(facts.lockedPctOfSupply)}%</p>
                    <p className="logline">Promises: {promises.map((r) => `${r.label} ${r.statusLabel}`).join(' · ')}</p>
                    {covenantScore(facts).flags.length > 0 && <p className="logline bad">Flags: {covenantScore(facts).flags.join('; ')}</p>}
                  </div></div>
                  <div className="row tight">
                    <button className="btn tiny ghost" onClick={() => copyCovenantLink(selected)}>{copiedKey === `link:${selected.curve}` ? 'Covenant link copied' : 'Copy Covenant link'}</button>
                    <button className="btn tiny ghost" onClick={async () => { if (await copyText(covenantSummary(displayName, displaySymbol, selected.configId, facts))) { setCopiedKey('card'); showToast('Covenant card copied.'); } }}>{copiedKey === 'card' ? 'Covenant card copied' : 'Copy covenant card'}</button>
                  </div>
                </div>
              )}
              {facts && (
                <details className="detailBox" open={detailOpen}>
                  <summary className="detailToggle">The promise in detail, read from Config {selected.configId}</summary>
                <div className="receiptBox">
                  <p className="logline">LP permanent lock {fmt(facts.lpLockedPct)}% · LP vesting {fmt(facts.lpVestingPct)}% · LP unlocked {fmt(facts.lpUnlockedPct)}%</p>
                  <p className="logline">Team vesting escrow {fmt(Number(formatUnits(BigInt(String(facts.lockedTotal ?? 0)), selected.decimals ?? 9)))} tokens ({fmt(facts.lockedPctOfSupply)}% of supply), created at graduation</p>
                  <p className="logline">Creator fee share {fmt(facts.creatorSharePct)}% of non-protocol · trading fee {facts.cliffFeeBps} bps · migration fee {facts.migrationFeeBps} bps</p>
                  <p className="logline">Partner recipient <a href={addrUrl(facts.partnerRecipient)} target="_blank" rel="noreferrer">{short(facts.partnerRecipient)}</a> · LP partner <a href={addrUrl(facts.lpPartner)} target="_blank" rel="noreferrer">{short(facts.lpPartner)}</a> · <a href={addrUrl(REGISTRY)} target="_blank" rel="noreferrer">Config registry</a></p>
                  <p className="logline">Score weights: LP permanent lock 40, LP vesting 20, team escrow 20, fee restraint 20. On-chain facts only, not a safety claim.</p>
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
              {creatorRecord && <p className="sub"><b>Creator track record in this discovery window:</b> {creatorRecord.launches} launches · {creatorRecord.migrated} migrated · {creatorRecord.covenant} with covenant · average Covenant Score {creatorRecord.avgScore ?? 'unread'}. Window data only, not a reputation guarantee.</p>}
              <p className="sub">Status changes only when the underlying chain state changes: Config facts, curve status, lock read, fee vault read. Nothing here is a safety claim.</p>
              </details>
              <h3>Trade on the curve</h3>
              <div className="row">
                <button className={`btn ${side === 'buy' ? 'primary' : 'ghost'}`} onClick={() => setSide('buy')}>Buy with WETH</button>
                <button className={`btn ${side === 'sell' ? 'primary' : 'ghost'}`} onClick={() => setSide('sell')}>Sell token</button>
                {[0.001, 0.002, 0.005, 0.01].map((v) => <button key={v} className="btn tiny ghost" onClick={() => setAmount(String(v))}>{v}</button>)}
                {side === 'sell' && balances.token && <button className="btn tiny ghost" onClick={() => setAmount(String(Number(balances.token) / 4))}>Sell 25%</button>}
              </div>
              <label className="field">Amount ({side === 'buy' ? 'WETH' : selected.symbol || 'token'})
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
              {account && <p className="sub">Your balances: {balances.eth} ETH gas · {balances.weth} WETH · {balances.token} {selected.symbol}</p>}
              <div className="row">
                <button className="btn ghost" onClick={getQuote} disabled={!!busy}>Quote</button>
                <button className="btn ghost" onClick={wrap} disabled={!!busy}>Wrap ETH</button>
                <button className="btn primary" onClick={() => trade(false)} disabled={!!busy || !account}>{account ? (side === 'buy' ? 'Buy' : 'Sell') : 'Connect wallet to trade'}</button>
                <button className="btn ghost" onClick={() => selected && refreshCurve(selected).catch(fail)} disabled={!!busy}>Refresh state</button>
              </div>
              {quote && <p className="sub">Quote at block {Number(quote.block).toLocaleString('en-US')}: out <b>{quote.side === 'buy' ? formatUnits(quote.amountOut, selected.decimals ?? 9) + ' ' + (selected.symbol || '') : formatEther(quote.amountOut) + ' WETH'}</b> · fee {quote.fee.toString()} raw · fill class <b>{quote.fill.kind}</b> · consumed {quote.fill.consumedAmountIn.toString()} raw · refundable {quote.fill.refundableAmountIn.toString()} raw. Re-planned fresh before signing, 1% slippage floor, exact approval only.</p>}
            </>
          ) : <EmptyCurve text="Launch a token in the studio, or pick a live launch in Discover. The covenant travels with the token into this room." />}
        </section>

        <section className="card span2 reveal" id="graduation">
          <h2>Graduation cockpit</h2>
          {selected && curveState ? (
            <details className="detailBox" open={detailOpen}>
              <summary className="detailToggle">Graduation steps and actions · now: {STATUS[curveState.status] ?? curveState.status}</summary>
              <div className="stepsCol">
                <p className={curveState.status >= 1 ? 'done' : ''}>1 · Trading on curve {curveState.status === 1 ? `(${(progress?.progressBps ?? 0) / 100}% to threshold)` : ''}</p>
                <p className={curveState.status >= 2 ? 'done' : ''}>2 · Ready to migrate {curveState.status === 2 ? '(final buy landed)' : ''}</p>
                <p className={curveState.status >= 3 ? 'done' : ''}>3 · Migrated, covenant executed {curveState.status === 3 ? `pool ${short(curveState.canonicalPool)}` : ''}</p>
              </div>
              {curveState.status === 1 && <p className="sub">The final buy is classified before signing. Only a graduation-boundary fill may partially fill: the curve consumes what it needs and refunds the rest. Set the amount in the token room above the remaining need, quote it, then close the curve.</p>}
              <div className="row">
                <button className="btn primary" onClick={() => trade(true)} disabled={!!busy || curveState.status !== 1}>Final buy and close curve</button>
                <button className="btn primary" onClick={migrate} disabled={!!busy || curveState.status !== 2}>Migrate, execute covenant</button>
              </div>
              {curveState.status === 3 && (
                <div className="receiptBox">
                  <h3>Graduated pool, read only here</h3>
                  <p className="logline">Canonical pool <a href={addrUrl(curveState.canonicalPool)} target="_blank" rel="noreferrer">{short(curveState.canonicalPool)}</a>{poolState ? ` · reserves ${fmt(Number(formatUnits(poolState.reserveBase, selected.decimals ?? 9)))} ${selected.symbol} / ${formatEther(poolState.reserveQuote)} WETH · pool fee ${poolState.currentFeeBps} bps` : ' · pool state unread'}</p>
                  <p className="logline">Swapping in this pool is not offered: SDK 0.4.2 refuses the auto-route concentrated factory {short('0x9eBD78f3839996014238728b4c9C2f2A4e6759Cb')} as unsupported on chain 91342. Aftercurve stops honestly at graduation rather than routing around its own SDK.</p>
                  <p className="logline">LP distribution and vesting escrow were executed by the migration transaction. Their receipts are the proof, linked in the receipts log and the README.</p>
                </div>
              )}
              <h3>After graduation housekeeping</h3>
              <p className="sub">Leftover base goes to the covenant leftover receiver. Surplus quote can be claimed while migration is ready. Creator transfer is a handover, not a covenant edit: the Config does not change.</p>
              <div className="row">
                <button className="btn tiny" onClick={() => curveAction('leftover')} disabled={!!busy}>Withdraw leftover</button>
                <button className="btn tiny" onClick={() => curveAction('surplus')} disabled={!!busy}>Claim surplus</button>
                <button className="btn tiny ghost" onClick={() => curveAction('transfer')} disabled={!!busy}>Transfer creator to delegate box</button>
              </div>
            </details>
          ) : <EmptyCurve text="Pick a launch in Discover to see its graduation state." />}
        </section>

        </>)}
        {view === 'unlocks' && (
        <section className="card span2 reveal" id="vesting">
          <h1 className="pageTitle">Vesting center</h1>
          <p className="sub">Covenant escrow and team locks, read and claimed from chain.</p>
          {selected && facts && !lockState && (
            <div className="receiptBox">
              <h3>Unlock board, promised side</h3>
              <p className="logline">Team escrow promised in Config {selected.configId}: {fmt(Number(formatUnits(BigInt(String(facts.lockedTotal ?? 0)), displayDecimals)))} {displaySymbol} ({fmt(facts.lockedPctOfSupply)}% of supply), created at graduation.</p>
              <p className="logline">LP vesting promised: {fmt(facts.lpVestingPct)}% of graduated LP. Read the token lock below for claimed, claimable, cliff and the next unlock from chain.</p>
            </div>
          )}
          <label className="field">TokenLock address<input placeholder="0x…" value={lockAddr} onChange={(e) => setLockAddr(e.target.value)} /></label>
          <div className="row">
            <button className="btn" onClick={() => readLock(lockAddr)} disabled={!!busy}>Read lock</button>
            <button className="btn primary" onClick={claimLock} disabled={!!busy || !lockState}>Claim vested</button>
          </div>
          {savedLocks.length > 0 && <div className="row">{savedLocks.map((a) => <button key={a} className="btn tiny ghost" onClick={() => readLock(a)}>{short(a)}</button>)}</div>}
          {lockState && (
            <div className="receiptBox">
              <p className="logline">Recipient <a href={addrUrl(lockState.recipient)} target="_blank" rel="noreferrer">{short(lockState.recipient)}</a> · token <a href={addrUrl(lockState.token)} target="_blank" rel="noreferrer">{short(lockState.token)}</a> · creator {short(lockState.creator)}</p>
              <p className="logline">Total {lockState.totalAmount.toString()} raw · claimed {lockState.totalClaimed.toString()} · claimable now <b>{lockState.claimable.toString()}</b> · balance held {lockState.tokenBalance.toString()}</p>
              <p className="logline">Cliff at {new Date(Number(lockState.cliffTime) * 1000).toLocaleString('en-GB')} · {lockState.numberOfPeriods} periods every {lockState.frequency.toString()}s · ends {new Date(Number(lockState.endTime) * 1000).toLocaleString('en-GB')}{lockState.completed ? ' · completed' : ''}{lockState.cancelled ? ' · cancelled' : ''}</p>
              <p className="sub">Only the recipient can claim, capped at the amount reviewed in this snapshot.</p>
              {board && (
                <>
                  <h3>Unlock board</h3>
                  <div className="unlockGrid">
                    <p>Total locked<b>{fmtRaw(board.total)} {boardSymbol}</b></p>
                    <p>Claimed<b>{fmtRaw(board.claimed)} ({fmt(board.claimedPct)}%)</b></p>
                    <p>Claimable now<b>{fmtRaw(board.claimable)} ({fmt(board.claimablePct)}%)</b></p>
                    <p>Still locked<b>{fmtRaw(board.remaining)} ({fmt(board.remainingPct)}%)</b></p>
                    <p>Cliff<b>{board.cliffTime ? new Date(board.cliffTime * 1000).toLocaleString('en-GB') : 'none'}</b></p>
                    <p>Next unlock<b>{board.nextUnlock ? `${fmtRaw(board.nextUnlock.amount)} ${boardSymbol} at ${new Date(board.nextUnlock.time * 1000).toLocaleString('en-GB')} (${board.nextUnlock.kind})` : board.scheduleComplete ? 'schedule complete' : 'none scheduled'}</b></p>
                    <p>Schedule ends<b>{board.endTime ? new Date(board.endTime * 1000).toLocaleString('en-GB') : 'unread'}</b></p>
                    <p>Share of supply<b>{board.pctOfSupply !== null ? `${fmt(board.pctOfSupply)}% locked in total, ${fmt(board.remainingPctOfSupply ?? 0)}% still locked` : 'supply unread, not estimated'}</b></p>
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
          <h3>Create a separate team lock</h3>
          <label className="field">Recipient<input placeholder="0x…" value={newLock.recipient} onChange={(e) => setNewLock({ ...newLock, recipient: e.target.value })} /></label>
          <div className="row3">
            <label className="field">Amount (token)<input inputMode="decimal" value={newLock.amount} onChange={(e) => setNewLock({ ...newLock, amount: e.target.value })} /></label>
            <label className="field">Cliff (minutes)<input inputMode="numeric" value={newLock.cliffMinutes} onChange={(e) => setNewLock({ ...newLock, cliffMinutes: e.target.value })} /></label>
            <label className="field">Periods<input inputMode="numeric" value={newLock.periods} onChange={(e) => setNewLock({ ...newLock, periods: e.target.value })} /></label>
          </div>
          <label className="field">Every (minutes)<input inputMode="numeric" value={newLock.freqMinutes} onChange={(e) => setNewLock({ ...newLock, freqMinutes: e.target.value })} /></label>
          <p className="sub">10% cliff, remainder split evenly. Approval is exact, then the plan is rebuilt at a fresh block before creation.</p>
          <button className="btn" onClick={createLock} disabled={!!busy || !account}>{account ? 'Create team lock' : 'Connect wallet to create a lock'}</button>
        </section>

        )}
        {view === 'portfolio' && (<>
        <section className="card reveal" id="fees">
          <h1 className="pageTitle">Portfolio</h1>
          <p className="sub">Creator and partner fees, split exactly as the covenant says. Connect the earning wallet to claim.</p>
          {claimable ? claimable.map((r: any) => (
            <p key={r.label} className="logline">{r.label} {short(r.addr)} · claimable <b>{formatEther(r.weth)} WETH</b> · <b>{selected ? formatUnits(r.token, selected.decimals ?? 9) : '0'} {selected?.symbol}</b></p>
          )) : <p className="sub">Connect a wallet and pick a launch to read claimable fees for you, the creator and the partner.</p>}
          <div className="row">
            <button className="btn primary" onClick={() => claimFees('weth')} disabled={!!busy || !account}>Claim my WETH fees</button>
            <button className="btn ghost" onClick={() => claimFees('token')} disabled={!!busy || !account}>Claim my token fees</button>
          </div>
          <label className="field">Delegate or new creator address<input placeholder="0x…" value={delegate} onChange={(e) => setDelegate(e.target.value)} /></label>
          <button className="btn" onClick={setFeeDelegate} disabled={!!busy || !account}>Set fee claim delegate</button>
          <p className="sub">Treasury compounding, honestly: claim partner fees to the treasury, then the treasury decides. No automatic loop is promised while graduated pool trading is unsupported in the SDK catalog.</p>
        </section>

        <section className="card reveal" id="portfolio">
          <h2>Portfolio</h2>
          {account ? (
            <>
              <p className="logline mono">{account}</p>
              <p className="logline">{balances.eth} ETH gas · {balances.weth} WETH{selected ? ` · ${balances.token} ${selected.symbol}` : ''}</p>
              <p className="logline">Watching {watch.length} launches · {savedLocks.length} saved locks · {log.filter((l) => l.hash).length} receipt transactions this browser</p>
              <p className="sub">Position value and PnL are not shown: without a complete cost basis they would be invented numbers. Balances, claimable fees and vesting are read from chain.</p>
            </>
          ) : <p className="sub">Connect a wallet to see balances, claimable fees and your receipts. Discovery and covenant reading work signed out.</p>}
          <h3>Receipts</h3>
          {log.length === 0 && <EmptyCurve text="Every simulation, approval and confirmed transaction will appear here with its explorer link." />}
          {log.map((l, i) => (
            <p key={i} className={l.ok ? 'logline' : 'logline bad'}>{l.text}{l.hash && <> · <a href={txUrl(l.hash)} target="_blank" rel="noreferrer">tx {short(l.hash)}</a></>}</p>
          ))}
        </section>
        </>)}
      </main>

      <footer>
        <div className="footerGrid">
          <div>
            <p className="brand footerBrand"><span className="curveMark" aria-hidden="true" /> Aftercurve</p>
            <p>Lock the graduation promise before the token exists. Built for mainnet shape, proven on GIWA Sepolia testnet. No mainnet date is claimed.</p>
          </div>
          <nav aria-label="Footer">
            <h3>Explore</h3>
            {([['discover', 'Discover'], ['create', 'Create'], ['token', 'Token'], ['unlocks', 'Unlocks'], ['portfolio', 'Portfolio']] as [View, string][]).map(([v, label]) => <button key={v} className="footerLink" onClick={() => go(v)}>{label}</button>)}
          </nav>
          <div>
            <h3>Contracts</h3>
            <p>LaunchFactory <a href={addrUrl(FACTORY)} target="_blank" rel="noreferrer">{short(FACTORY)}</a></p>
            <p>ConfigRegistry <a href={addrUrl(REGISTRY)} target="_blank" rel="noreferrer">{short(REGISTRY)}</a></p>
            <p>TokenLock factory <a href={addrUrl(LOCK_FACTORY)} target="_blank" rel="noreferrer">{short(LOCK_FACTORY)}</a></p>
          </div>
          <div>
            <h3>Honesty</h3>
            <p>Every transaction is simulated before your wallet signs, approvals are exact, and graduated pool swapping is not offered while the SDK catalog refuses that factory.</p>
          </div>
        </div>
        <p className="footerMeta">Aftercurve v0.10.0 · GIWA Sepolia testnet (chain 91342) · Ammora SDK 0.4.2 · Covenant Score is a reading of on-chain facts, not a safety claim.</p>
      </footer>
      <dialog ref={scoreDialogRef} className="modal" aria-labelledby="scoreModalTitle">
        <h2 id="scoreModalTitle">How Covenant Score works</h2>
        <p className="sub">Four published weights over immutable Config facts. Nothing off-chain, nothing estimated.</p>
        <ul className="scoreWeights">
          <li><b>LP permanent lock</b><span>40 points</span></li>
          <li><b>LP vesting</b><span>20 points</span></li>
          <li><b>Team escrow</b><span>20 points</span></li>
          <li><b>Fee restraint</b><span>20 points</span></li>
        </ul>
        <p className="sub">Flags call out unlocked LP, thin escrow, or heavy fees. A high score means a stronger lock, never a safe token.</p>
        <form method="dialog"><button className="btn primary">Got it</button></form>
      </dialog>
      {toast && <div className="toast" role="status" aria-live="polite"><span className="toastSeal" aria-hidden="true">✓</span>{toast}</div>}
      {showTop && <button className="backTop" aria-label="Back to top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>↑ Top</button>}
    </div>
  );
}
