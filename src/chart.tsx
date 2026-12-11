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

/* Allocation donut, redesigned (data-visualization skill: part of whole
   with few categories reads fastest as a donut with direct labels).
   Arc lengths are exactly the percentages. Each share also gets a card
   with its number big, so meaning never relies on colour alone and a
   small share stays readable. The whole figure carries one aria-label
   sentence for screen readers; the cards are real list items. */
export function AllocBar({ locked, vesting, unlocked, example = false }: { locked: number; vesting: number; unlocked: number; example?: boolean }) {
  const total = locked + vesting + unlocked || 1;
  const parts = [
    { key: 'locked', label: 'Locked for good', value: locked },
    { key: 'vesting', label: 'Released over time', value: vesting },
    { key: 'open', label: 'Free', value: unlocked },
  ];
  const r = 34, c = 2 * Math.PI * r;
  let acc = 0;
  const arcs = parts.map((part) => {
    const frac = part.value / total;
    const arc = { ...part, dash: `${Math.max(0, frac * c - 2)} ${c}`, offset: -acc * c };
    acc += frac;
    return arc;
  });
  return (
    <div className="allocDonutWrap">
      <svg className="allocDonut" viewBox="0 0 84 84" role="img"
        aria-label={`${example ? 'Example split' : 'Liquidity split'}: ${fmt(locked)} percent locked for good, ${fmt(vesting)} percent released over time, ${fmt(unlocked)} percent free`}>
        <circle className="donutTrack" cx="42" cy="42" r={r} />
        {arcs.map((arc) => (
          <circle key={arc.key} className={`donutArc ${arc.key}`} cx="42" cy="42" r={r}
            strokeDasharray={arc.dash} strokeDashoffset={arc.offset} />
        ))}
        <text className="donutCenter" x="42" y="40" textAnchor="middle">{fmt(locked)}%</text>
        <text className="donutCenterSub" x="42" y="54" textAnchor="middle">locked</text>
      </svg>
      <ul className="allocCards">
        {parts.map((part) => (
          <li key={part.key} className={`allocCard ${part.key}`}>
            <b>{fmt(part.value)}%</b>
            <span>{part.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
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
      {/* Milestone rail replaces the numbers-as-text table: the same four
          milestones as stops on one track, read at a glance, with the
          current position pinned. Screen readers get one sentence. */}
      <div className="milestoneRail" role="img"
        aria-label={`Milestones: ${MILESTONES.map((m) => `${m.label} at ${m.pct} percent, price about ${priceAt(m.pct / 100).toFixed(1)} times launch`).join('; ')}${pct !== null ? `; now at ${Number(pct.toFixed(2))} percent, price about ${priceAt(p).toFixed(1)} times launch` : ''}`}>
        <span className="railTrack" aria-hidden="true">
          {pct !== null && <span className="railFill" style={{ width: `${pct}%` }} />}
        </span>
        {MILESTONES.map((m, i) => (
          <span key={m.pct} className={`railStop ${i % 2 ? 'below' : 'above'} ${pct !== null && pct >= m.pct ? 'reached' : ''}`}
            style={{ left: `${m.pct}%` }} aria-hidden="true">
            <span className="railDot" />
            <span className="railLabel"><b>{m.label}</b><small>{m.pct}% · {priceAt(m.pct / 100).toFixed(m.pct === 100 ? 0 : 1)}x</small></span>
          </span>
        ))}
        {pct !== null && (
          <span className="railNow" style={{ left: `${pct}%` }} aria-hidden="true">
            <span className="railNowPin">now {Number(pct.toFixed(pct < 10 ? 2 : 0))}%</span>
          </span>
        )}
      </div>
      {split ? (<>
        <AllocBar locked={split.locked} vesting={split.vesting} unlocked={split.unlocked} example={example} />
        <p className="chartNote">{example ? 'Example split only. Every token carries its own split, fixed before the first sale.' : 'This split was fixed before the first sale and cannot be changed.'}</p>
      </>) : <p className="chartNote">Launch rules could not be read yet, so no split is shown for this token.</p>}
    </div>
  );
}
