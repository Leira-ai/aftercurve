import { formatUnits } from './format';
import { sleep } from './constants';

export function load<T>(k: string, d: T): T { try { const v = localStorage.getItem('aftercurve:' + k); return v ? JSON.parse(v) : d; } catch { return d; } }
export function save(k: string, v: unknown) { try { localStorage.setItem('aftercurve:' + k, JSON.stringify(v)); } catch { /* cache only */ } }
export const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 4 });
// One retry with backoff, so a single RPC hiccup does not mark a read failed.
export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch { await sleep(700); return fn(); }
}
export const STATUS = ['Not started yet', 'Selling on launch curve', 'Ready to open pool', 'Pool open'];
export const SCORE_LABEL = 'Score is out of 100. Higher means more is locked. It is not a safety guarantee.';
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* Human numbers first; raw units live in detail disclosures only. */
export function humanUnits(v: bigint, decimals: number): string {
  const raw = formatUnits(v, decimals);
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (n !== 0 && Math.abs(n) < 0.000001) return '<0.000001';
  return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 6 });
}
export const humanEth = (v: bigint) => humanUnits(v, 18);
export function humanStr(raw: string): string {
  if (!raw) return '0';
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (n !== 0 && Math.abs(n) < 0.000001) return '<0.000001';
  return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 6 });
}
export const bpsPct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
export const fmtDate = (sec: number) => new Date(sec * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
