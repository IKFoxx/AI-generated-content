/**
 * Numerical strategy
 * ------------------
 * All currencies are IEEE-754 doubles. That gives ~15–16 significant digits and a range up to ~1.8e308,
 * which comfortably covers this game's economy (prestige keeps runs far below 1e100). Rules:
 *  - Every value entering the economy goes through `sanitizeAmount`: NaN/±Infinity/negative are rejected (→ 0)
 *    and values are clamped to ECONOMY_CEILING so JSON saves never contain Infinity.
 *  - Costs are computed as baseCost * growth^level and also clamped; an unaffordable clamp simply stays unaffordable.
 *  - Display uses short suffixes up to Decillion (1e33), then scientific notation.
 */
export const ECONOMY_CEILING = 1e300;

export function sanitizeAmount(n: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, ECONOMY_CEILING);
}

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

export function formatNumber(n: number, decimals = 2): string {
  if (typeof n !== 'number' || Number.isNaN(n)) return '0';
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs < 1000) {
    // small values: show up to 1 decimal when not integral (e.g. 0.5/s)
    const rounded = abs < 10 && abs % 1 !== 0 ? abs.toFixed(1) : Math.floor(abs).toString();
    return sign + rounded;
  }
  const tier = Math.floor(Math.log10(abs) / 3);
  if (tier < SUFFIXES.length) {
    const scaled = abs / Math.pow(1000, tier);
    // avoid "1000.00K" when rounding pushes over the tier boundary
    let text = scaled.toFixed(decimals);
    if (parseFloat(text) >= 1000 && tier + 1 < SUFFIXES.length) {
      return sign + (scaled / 1000).toFixed(decimals).replace(/\.?0+$/, '') + SUFFIXES[tier + 1];
    }
    text = text.replace(/\.?0+$/, '');
    return sign + text + SUFFIXES[tier];
  }
  const [mant, exp] = abs.toExponential(decimals).split('e');
  return `${sign}${mant}e${exp.replace('+', '')}`;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

export function scaledCost(baseCost: number, growth: number, level: number): number {
  const cost = baseCost * Math.pow(growth, level);
  return Number.isFinite(cost) ? Math.min(Math.ceil(cost), ECONOMY_CEILING) : ECONOMY_CEILING;
}
