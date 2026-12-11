import { useState } from 'react';

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 4 });

export function ScoreRing({ score, size = 76, label = 'Score' }: { score: number; size?: number; label?: string }) {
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

export function Progress({ pct, label }: { pct: number; label: string }) {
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
export function AllocBar({ locked, vesting, unlocked, example = false }: { locked: number; vesting: number; unlocked: number; example?: boolean }) {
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

/* Covenant journey chart, redesigned from scratch (data-visualization
   skill: one message, direct labels instead of legends, annotation on the
   chart, text alternative, simplify at small sizes).
   One message: buying moves the token along one road, price rises on the
   way, and at the right edge the pool opens and the locked split below
   takes over. Three labelled zones, milestone dots with direct labels,
   a big readout number, and a details table as the text alternative. */
const priceAt = (p: number) => Math.pow(1 / (1 - 0.86 * p), 2);
const MILESTONES = [
  { pct: 0, label: 'launch' },
  { pct: 50, label: 'halfway' },
  { pct: 80, label: 'almost there' },
  { pct: 100, label: 'pool opens' },
];

export function CovenantCurveChart({ initialPct = 72, title = 'Example: how graduation works', example = true, alloc, statusLabel }: {
  initialPct?: number | null; title?: string; example?: boolean;
  alloc?: { locked: number; vesting: number; unlocked: number } | null; statusLabel?: string;
}) {
  const [scrubPct, setScrubPct] = useState(72);
  const pct = example ? scrubPct : (initialPct === null || initialPct === undefined ? null : Math.max(0, Math.min(100, initialPct)));
  const W = 440, H = 300, L = 40, R = 404, T = 26, B = 228;
  const maxLog = Math.log10(priceAt(1));
  const x = (p: number) => L + p * (R - L);
  const y = (p: number) => B - (Math.log10(priceAt(p)) / maxLog) * (B - T);
  const pts = Array.from({ length: 61 }, (_, i) => i / 60);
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
        {pct !== null && (
          <span className="chartBig" aria-hidden="true">
            <b>{Number(pct.toFixed(pct < 10 ? 2 : 0))}%</b>
            <small>price about {priceAt(p).toFixed(1)}x launch</small>
          </span>
        )}
      </div>
      <p className="chartReadout" aria-live="polite">{readout}</p>
      <p className="chartPurpose">One road: people buy, the price climbs, and at the right edge the pool opens. The band under the road is where the liquidity goes, fixed before the first sale.</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price journey chart. ${readout}`}>
        <defs>
          <linearGradient id="journeyGrad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" className="gradA" /><stop offset="62%" className="gradB" /><stop offset="100%" className="gradC" />
          </linearGradient>
          <linearGradient id="journeyArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="areaA" /><stop offset="100%" className="areaB" />
          </linearGradient>
        </defs>
        {/* zones: selling, almost there, pool opens */}
        <rect className="zone zoneSell" x={L} y={T - 10} width={x(0.8) - L} height={B - T + 10} />
        <rect className="zone zoneNear" x={x(0.8)} y={T - 10} width={R - x(0.8)} height={B - T + 10} />
        <text className="zoneLabel" x={L + 8} y={T + 18}>selling on the curve</text>
        <text className="zoneLabel" x={R - 26} y={T + 18} textAnchor="end">almost there</text>
        {[1, 4, 16, 51].map((v) => {
          const gy = B - (Math.log10(v) / maxLog) * (B - T);
          return (<g key={v}><line className="gridLine" x1={L} x2={R} y1={gy} y2={gy} /><text className="axisLabel" x={L - 7} y={gy + 4} textAnchor="end">{v}x</text></g>);
        })}
        <path className="curveArea" d={area} fill="url(#journeyArea)" />
        <path className="chartCurve" d={line} stroke="url(#journeyGrad)" />
        {/* travelled part of the road, thicker */}
        {pct !== null && pct > 0 && (
          <path className="chartTravelled" d={pts.filter((q) => q <= p).concat(p).map((q, i) => `${i ? 'L' : 'M'}${x(q).toFixed(1)} ${y(q).toFixed(1)}`).join(' ')} />
        )}
        {MILESTONES.map((m) => (
          <g key={m.pct}>
            <circle className="milestone" cx={x(m.pct / 100)} cy={y(m.pct / 100)} r="4.5" />
            <text className="axisLabel strong" x={m.pct === 80 ? x(0.8) - 34 : x(m.pct / 100)} y={B + 24} textAnchor={m.pct === 0 ? 'start' : m.pct === 100 ? 'end' : 'middle'}>{m.label}</text>
            <text className="axisLabel" x={m.pct === 80 ? x(0.8) - 34 : x(m.pct / 100)} y={B + 42} textAnchor={m.pct === 0 ? 'start' : m.pct === 100 ? 'end' : 'middle'}>{m.pct}% · {priceAt(m.pct / 100).toFixed(m.pct === 100 ? 0 : 1)}x</text>
          </g>
        ))}
        <line className="thresholdLine" x1={R} x2={R} y1={T - 10} y2={B} />
        {pct !== null && (<>
          <line className="crossLine" x1={x(p)} x2={x(p)} y1={y(p)} y2={B} />
          <circle className="chartDot" cx={x(p)} cy={y(p)} r="8" />
          <circle className="chartDotCore" cx={x(p)} cy={y(p)} r="3.5" />
        </>)}
        <g className="sealGroup chartSeal">
          <circle className="sealPulse" cx={R} cy={y(1)} r="15" />
          <circle className="sealCore" cx={R} cy={y(1)} r="9.5" />
          <path className="sealCheck" d={`M${R - 4.5} ${y(1)} l3.5 3.5 l6.5 -7.5`} />
        </g>
        <text className="axisLabel" x={L} y={14}>price vs launch, log scale</text>
      </svg>
      {example && (
        <label className="scrubLabel">Drag to travel the road and see the price
          <input className="scrub" type="range" min={0} max={100} step={1} value={scrubPct}
            aria-label="Example progress toward opening the pool, percent"
            aria-valuetext={`${scrubPct} percent of the way, price about ${priceAt(scrubPct / 100).toFixed(1)} times the launch price`}
            onChange={(e) => setScrubPct(Number(e.target.value))} />
        </label>
      )}
      <details className="chartTable">
        <summary>Chart numbers as text</summary>
        <table>
          <thead><tr><th scope="col">Milestone</th><th scope="col">Progress</th><th scope="col">Price vs launch</th></tr></thead>
          <tbody>
            {MILESTONES.map((m) => (
              <tr key={m.pct}><th scope="row">{m.label}</th><td>{m.pct}%</td><td>about {priceAt(m.pct / 100).toFixed(1)}x</td></tr>
            ))}
            {pct !== null && <tr><th scope="row">now</th><td>{Number(pct.toFixed(2))}%</td><td>about {priceAt(p).toFixed(1)}x</td></tr>}
          </tbody>
        </table>
      </details>
      {split ? (<>
        <AllocBar locked={split.locked} vesting={split.vesting} unlocked={split.unlocked} example={example} />
        <p className="chartNote">{example ? 'Example split only. Every token carries its own split, fixed before the first sale.' : 'This split was fixed before the first sale and cannot be changed.'}</p>
      </>) : <p className="chartNote">Launch rules could not be read yet, so no split is shown for this token.</p>}
    </div>
  );
}
