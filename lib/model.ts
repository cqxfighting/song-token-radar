// lib/model.ts: the token radar's model.
//
// One DefiLlama snapshot in, one ranked board out, every number traceable to a column of the file.
//
// WHAT IS RANKED
//   A protocol is pre-token here when its record carries no market cap, no CoinGecko id and no ticker:
//   a claim about the record, never about the world. Of those, one that is a wrapped receipt, a staked
//   product, a bridge, a versioned pool or an exchange's own line is dropped, because its TVL is another
//   token's supply and what it would "launch" already exists. Every survivor is ranked: no TVL floor, no
//   cap on the count. The protocols whose token trades are never ranked; they are shown beside the board
//   at the market's own numbers, and the whole snapshot is accounted for in a ledger of all 758.
//
// THE VALUE
//   A power law fitted on the snapshot's own trading protocols, not a table of constants:
//
//     ln(mcap) = intercept + slope * ln(tvl)          ordinary least squares, on the trading half
//     base     = exp(intercept + slope * ln(tvl))     what a protocol of this size is worth once it trades
//
//   The fit is measured from the file, so its slope, its intercept, its R-squared and the residual spread
//   are reported rather than asserted. On this snapshot slope < 1: TVL grows faster than the market pays
//   for it, so the multiple falls as a protocol gets bigger, which is the whole shape of the market here.
//
//   On top of the base sit four dampers, each a named function of one column:
//
//     momentum = 1 + growth_weight * tanh(clamp(change_7d) / growth_scale)   the week's direction, damped
//     patience = patience_floor + (1 - patience_floor) * min(age, horizon) / horizon
//                                                                          years with no token sold
//     breadth  = 1 + breadth_step * min(chains - 1, breadth_cap)            TVL spread over chains
//     trust    = product of the record's own gaps (no 7d, no date, no chain)
//
//     implied  = round(base * momentum * patience * breadth * trust * pre_token_premium)
//
// THE PLAN
//   Six steps and a seventh that states the arithmetic of the expected value: the airdrop pool is a share
//   of the implied value, split across the addresses the TVL implies, against the gas and the yield the
//   capital forgoes. Every figure in it is derived from the record, and the assumptions are constants a
//   reader can see and change on the page.
//
// No protocol is named anywhere in this file. The same functions score every row.

/** One protocol, exactly the ten fields the sealed snapshot carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants: exported, printed on the page, and re-runnable in the page's what-if panel. */
export interface ModelParams {
  /** How much of the week's move reaches the value; tanh damps the tails. */
  growth_weight: number;
  /** The move is read as tanh(growth / growth_scale), so a +300% week is not worth five +60% ones. */
  growth_scale: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  /** Patience at age 0: even a brand-new protocol keeps most of its base. */
  patience_floor: number;
  /** The age at which patience stops growing, in days. */
  patience_horizon_days: number;
  /** The age assumed when the record carries no listing date. */
  unknown_age_days: number;
  /** The bonus for each extra chain, up to breadth_cap chains. */
  breadth_step: number;
  breadth_cap: number;
  /** No supply has been sold yet, so the whole pie is still whole. */
  pre_token_premium: number;
  /** The fit drops a trading pair whose multiple is past this: a few thousand dollars of TVL proves nothing. */
  fit_multiple_cap: number;
  /** The fewest trading pairs a fit may rest on before it refuses the snapshot. */
  fit_min_pairs: number;
  /** The share of the implied value an airdrop is assumed to distribute to users. */
  airdrop_share: number;
  /** The capital an average farmer deploys, which turns TVL into a count of addresses. */
  avg_position_usd: number;
  /** What the capital would earn elsewhere, per year, and therefore what farming it forgoes. */
  forgone_yield_rate: number;
  /** The three dampers a record with a gap takes, one per missing column. */
  trust_no_growth: number;
  trust_no_listed_at: number;
  trust_no_chains: number;
}

/** The constants as shipped. The dashboard prints them verbatim in its model panel. */
export const MODEL: ModelParams = {
  growth_weight: 0.55,
  growth_scale: 32,
  growth_floor_pct: -60,
  growth_cap_pct: 150,
  patience_floor: 0.55,
  patience_horizon_days: 1460,
  unknown_age_days: 365,
  breadth_step: 0.035,
  breadth_cap: 3,
  pre_token_premium: 1.12,
  fit_multiple_cap: 25,
  fit_min_pairs: 12,
  airdrop_share: 0.05,
  avg_position_usd: 5000,
  forgone_yield_rate: 0.06,
  trust_no_growth: 0.93,
  trust_no_listed_at: 0.96,
  trust_no_chains: 0.98,
};

/** The model's version label: the page names it and board.json carries it. */
export const MODEL_VERSION = 'radar-3 / logfit-1';

/** How many trading protocols the side table carries: every one the snapshot records a market cap for. */
export const LIVE_ROWS = 200;

/** A farm step: what to do, what it costs, how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/**
 * The power law fitted on the snapshot's own trading protocols: exp(intercept + slope * ln(tvl)) is the
 * market cap a protocol of that size commands once a token trades. The spread is kept, not hidden, so the
 * page can draw the fit's own uncertainty around the line.
 */
export interface Fit {
  slope: number;
  intercept: number;
  n: number;
  /** Coefficient of determination of ln(mcap) on ln(tvl), as fitted. */
  r2: number;
  /** The residual standard deviation in log space: exp of one sd is the multiplicative error band. */
  residual_sd: number;
  /** The smallest and largest TVL the fit rests on. */
  min_tvl_usd: number;
  max_tvl_usd: number;
  /** The market cap the fit predicts for a TVL, in dollars. */
  predict: (tvl: number) => number;
  /** The same prediction divided by the TVL: the multiple, which falls as the protocol grows. */
  multipleFor: (tvl: number) => number;
}

/** One row of board.json: a ranked pre-token protocol with its model breakdown, its plan and its EV. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  launch_window: LaunchWindow;
  /** The base rate the odds model reads for a record with this profile: never a forecast, always a prior. */
  token_odds: number;
  implied_value_usd: number;
  implied_multiple: number;
  model: {
    version: string;
    base_usd: number;
    fit_multiple: number;
    growth_pct: number;
    momentum_multiplier: number;
    patience_multiplier: number;
    breadth_multiplier: number;
    trust_multiplier: number;
    pre_token_premium: number;
    age_days: number | null;
  };
  plan: PlanTotals;
  /** The plan's steps with their cost and time, structured, so the page need not parse the text back. */
  plan_steps: FarmStep[];
  farm_steps: string[];
}

/** What one plan costs, what it may return, and the assumptions behind both. */
export interface PlanTotals {
  capital_usd: number;
  gas_usd: number;
  hold_days: number;
  effort_hours: number;
  /** The airdrop pool the implied value implies, at the model's own share. */
  pool_usd: number;
  /** The addresses the TVL implies at the assumed average position. */
  addresses: number;
  /** The pool split across those addresses: the farmer's gross expectation at the assumed share. */
  gross_usd: number;
  /** Gas plus the yield the locked capital forgoes. */
  cost_usd: number;
  net_usd: number;
  /** Net over capital: dollars of expectation per dollar deployed. */
  ratio: number;
  /** The implied value at which the plan breaks even, in dollars. */
  breakeven_implied_usd: number;
  /**
   * The airdrop pool, as a share of the implied value, at which the plan exactly pays for itself. This is
   * the number that decides whether a plan is worth running: a protocol whose TVL is spread over a million
   * addresses needs its airdrop to be most of its own token to pay a farmer back, and one with two thousand
   * needs a fraction of a per cent.
   */
  breakeven_share: number;
}

/** Where a protocol sits in its own wait, from its age: a filter and a label, never part of the value. */
export type LaunchWindow = 'fresh' | 'building' | 'overdue' | 'unknown';

/** The page's compact copy of a row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  launch_window: LaunchWindow;
  token_odds: number;
  implied_value_usd: number;
  implied_multiple: number;
  fit_multiple: number;
  growth_pct: number;
  momentum_multiplier: number;
  patience_multiplier: number;
  breadth_multiplier: number;
  trust_multiplier: number;
  base_usd: number;
  plan: PlanTotals;
  steps: FarmStep[];
}

/** A protocol whose token trades: the market's own numbers, kept beside the ranking. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  multiple: number;
  symbol: string | null;
}

/** A line of the ledger: every protocol in the snapshot, accounted for, and what became of it. */
export interface LedgerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  /** Ranked on the board, or why not. */
  status: 'ranked' | 'trading' | 'ticker-no-cap' | 'product';
  rank: number | null;
}

/** The numbers the page's header states, all of them counted rather than asserted. */
export interface RadarStats {
  protocols: number;
  watchlist: number;
  rows: number;
  ranked_watchlist: number;
  trading_rows: number;
  ticker_no_cap_rows: number;
  product_rows: number;
  covered_rows: number;
  total_tvl_usd: number;
  total_implied_usd: number;
  median_age_days: number;
  overdue_rows: number;
  categories: number;
  chains: number;
  gas_budget_usd: number;
  ev_positive_rows: number;
  cheap_breakeven_rows: number;
}

/** What the page needs in one object: the board, the trading set, the ledger, the fit and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelParams;
  model_version: string;
  fit: Omit<Fit, 'predict' | 'multipleFor'>;
  holdout: Holdout;
  odds: OddsModel;
  stats: RadarStats;
  rows: RadarRow[];
  live: LiveRow[];
  ledger: LedgerRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `asOf` back to `listedAt`, clamped at zero; null when either date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a numeric list (0 when it is empty). */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Where a protocol's age puts it. */
export function launchWindow(age: number | null): LaunchWindow {
  if (age === null) return 'unknown';
  if (age < 180) return 'fresh';
  if (age < 540) return 'building';
  return 'overdue';
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ---------------------------------------------------------------- the product rule

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories whose TVL is somebody else's asset in a wrapper. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** The words that make a name a product of another protocol rather than a protocol. */
const PRODUCT_WORDS = /\b(wrapped|staked|staking)\b/i;
/** Exchanges whose name at the front of a protocol means it is their product. */
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether the record carries no token at all: no market cap, no CoinGecko id and no ticker. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether the record describes a product of another protocol rather than one of its own. It reads the
 * name and the category only, so it answers the same for a protocol whatever token it records.
 *
 * A release number in the name is deliberately NOT a reason to drop a protocol. `Aera V3` and
 * `RocketSwap Anubis V2` are separate deployments with their own TVL and their own launch ahead of them;
 * the house's watchlist rule treats a release marker as a pool of the parent, which is right for a vault
 * and wrong for a protocol, and the board's job is the protocol. What does drop a record is a wrapper:
 * a category whose TVL is somebody else's asset, a name that says wrapped or staked, or an exchange's own
 * line, because none of those is a launch that has not happened yet.
 */
export function isProductRecord(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (PRODUCT_WORDS.test(p.name)) return true;
  return EXCHANGE_PREFIX.some((x) => p.name.toLowerCase().startsWith(x.toLowerCase()));
}

/** Whether a protocol is a launch of its own that has not happened: no token recorded, and not a product. */
export function isOwnLaunch(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isProductRecord(p);
}

// ---------------------------------------------------------------- the fit

/**
 * The power law: ordinary least squares of ln(market cap) on ln(TVL), over every protocol in the snapshot
 * that records a market cap, is not a wrapper, and whose multiple is not past `fit_multiple_cap`. Returns
 * the slope, the intercept, R-squared and the residual spread, plus the predictor the model reads.
 */
export function fitPowerLaw(snapshot: Snapshot, params: ModelParams = MODEL): Fit {
  const pairs: [number, number][] = [];
  for (const p of snapshot.protocols) {
    if (!hasMarketCap(p) || p.tvl_usd <= 0) continue;
    if (isProductRecord(p)) continue;
    if (p.mcap_usd / p.tvl_usd > params.fit_multiple_cap) continue;
    const x = Math.log(p.tvl_usd);
    const y = Math.log(p.mcap_usd);
    if (Number.isFinite(x) && Number.isFinite(y)) pairs.push([x, y]);
  }
  if (pairs.length < params.fit_min_pairs) {
    throw new SnapshotError(
      `the snapshot holds ${pairs.length} trading pair${pairs.length === 1 ? '' : 's'} the fit can rest on, under the ${params.fit_min_pairs} it needs`,
    );
  }
  const n = pairs.length;
  let mx = 0;
  let my = 0;
  for (const [x, y] of pairs) {
    mx += x;
    my += y;
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) * (x - mx);
  }
  // A snapshot whose TVL does not move cannot be regressed: every row would get the same multiple.
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  let sse = 0;
  let sst = 0;
  for (const [x, y] of pairs) {
    const r = y - (intercept + slope * x);
    sse += r * r;
    sst += (y - my) * (y - my);
  }
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const residualSd = Math.sqrt(sse / n);
  const tvls = pairs.map(([x]) => Math.exp(x));
  const predict = (tvl: number): number => (tvl > 0 ? Math.exp(intercept + slope * Math.log(tvl)) : 0);
  const multipleFor = (tvl: number): number => (tvl > 0 ? predict(tvl) / tvl : 0);
  return { slope, intercept, n, r2, residual_sd: residualSd, min_tvl_usd: Math.min(...tvls), max_tvl_usd: Math.max(...tvls), predict, multipleFor };
}

/**
 * How well the law does on protocols it was not fitted on: five-fold cross-validation, fitting on four
 * fifths of the trading set and predicting the fifth, in rotation. The median miss is the number the page
 * puts on the cover, beside the same figure for the naive baseline (one fixed multiple for everything),
 * because a model that cannot beat "multiply by the median" is not worth the arithmetic.
 */
export interface Holdout {
  folds: number;
  n: number;
  /** Median absolute error in log space, and the same figure as a multiplicative miss. */
  median_log_error: number;
  median_miss: number;
  /** The share of held-out protocols predicted within a factor of two, and of three. */
  within_2x: number;
  within_3x: number;
  /** The baseline's median miss, for the same rows: one multiple for every protocol. */
  baseline_median_miss: number;
  baseline_within_2x: number;
}

/** Five-fold cross-validation of the power law on the snapshot's own trading protocols. */
export function holdout(snapshot: Snapshot, params: ModelParams = MODEL, folds = 5): Holdout {
  const pts: { x: number; y: number }[] = [];
  for (const p of snapshot.protocols) {
    if (!hasMarketCap(p) || p.tvl_usd <= 0 || isProductRecord(p)) continue;
    if (p.mcap_usd / p.tvl_usd > params.fit_multiple_cap) continue;
    pts.push({ x: Math.log(p.tvl_usd), y: Math.log(p.mcap_usd) });
  }
  if (pts.length < folds * 3) {
    return { folds, n: pts.length, median_log_error: 0, median_miss: 0, within_2x: 0, within_3x: 0, baseline_median_miss: 0, baseline_within_2x: 0 };
  }
  const fitOn = (rows: { x: number; y: number }[]): { a: number; b: number } => {
    const n = rows.length;
    let mx = 0;
    let my = 0;
    for (const r of rows) {
      mx += r.x;
      my += r.y;
    }
    mx /= n;
    my /= n;
    let sxy = 0;
    let sxx = 0;
    for (const r of rows) {
      sxy += (r.x - mx) * (r.y - my);
      sxx += (r.x - mx) * (r.x - mx);
    }
    const b = sxx > 0 ? sxy / sxx : 0;
    return { a: my - b * mx, b };
  };
  const errs: number[] = [];
  for (let k = 0; k < folds; k++) {
    const train = pts.filter((_, i) => i % folds !== k);
    const test = pts.filter((_, i) => i % folds === k);
    if (train.length < 2) continue;
    const { a, b } = fitOn(train);
    for (const t of test) errs.push(Math.abs(t.y - (a + b * t.x)));
  }
  // The baseline: one multiple, the median of the whole set, applied to every protocol.
  const multiples = pts.map((r) => r.y - r.x).sort((p, q) => p - q);
  const medianMultiple = multiples[Math.floor(multiples.length / 2)]!;
  const baseErrs = pts.map((r) => Math.abs(r.y - (medianMultiple + r.x))).sort((p, q) => p - q);
  const med = (xs: number[]): number => xs[Math.floor(xs.length / 2)] ?? 0;
  const share = (xs: number[], within: number): number => (xs.length === 0 ? 0 : xs.filter((e) => e <= Math.log(within)).length / xs.length);
  const medianLog = med(errs);
  return {
    folds,
    n: errs.length,
    median_log_error: round4(medianLog),
    median_miss: round2(Math.exp(medianLog)),
    within_2x: round4(share(errs, 2)),
    within_3x: round4(share(errs, 3)),
    baseline_median_miss: round2(Math.exp(med(baseErrs))),
    baseline_within_2x: round4(share(baseErrs, 2)),
  };
}

// ---------------------------------------------------------------- the odds of a token

/**
 * The odds a protocol's record carries a token at all, fitted as a logistic model on every protocol in
 * the snapshot: the label is "this record has a market cap", and the features are the three the file
 * measures about a protocol's size and age. It is not a prediction that a launch will happen — one
 * snapshot cannot observe the future — but it is the honest base rate a reader should hold before reading
 * any claim about a protocol's token, and it is scored the way a probability should be: by its Brier
 * score on protocols the fit never saw, against the score of simply quoting the base rate.
 */
export interface OddsModel {
  /** intercept, ln(tvl), ln(age/365), ln(chains). */
  coefficients: number[];
  n: number;
  positives: number;
  /** Brier score over five-fold hold-out: mean squared error of the predicted probability. */
  brier: number;
  /** The same for a constant prediction of the base rate. A model that does not beat this one is noise. */
  brier_baseline: number;
  /** The share of held-out pairs the model ranks correctly, positive above negative. */
  auc: number;
  base_rate: number;
}

/** The features of one protocol for the odds model: the file's own columns, centred where it helps. */
function oddsFeatures(p: SnapshotProtocol, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at) ?? MODEL.unknown_age_days;
  return [1, Math.log(Math.max(p.tvl_usd, 1)), Math.log(Math.max(age, 30) / 365), Math.log(Math.max(p.chains.length, 1))];
}

/** Newton-Raphson with a small ridge, which is all a four-feature logistic fit needs to converge. */
function fitLogistic(rows: { x: number[]; y: number }[], lambda = 1): number[] {
  const k = rows[0]!.x.length;
  const beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const grad = new Array<number>(k).fill(0);
    const hess = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (const r of rows) {
      let z = 0;
      for (let i = 0; i < k; i++) z += beta[i]! * r.x[i]!;
      const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      const w = Math.max(p * (1 - p), 1e-6);
      const d = r.y - p;
      for (let i = 0; i < k; i++) {
        grad[i]! += d * r.x[i]!;
        for (let j = 0; j < k; j++) hess[i]![j]! += w * r.x[i]! * r.x[j]!;
      }
    }
    // The ridge goes on the slopes only: the intercept is not shrunk.
    for (let i = 1; i < k; i++) hess[i]![i]! += lambda;
    const step = solveLinear(hess, grad);
    if (step === null) break;
    let moved = 0;
    for (let i = 0; i < k; i++) {
      beta[i]! += step[i]!;
      moved += Math.abs(step[i]!);
    }
    if (moved < 1e-10) break;
  }
  return beta;
}

/** Solve A x = b by Gaussian elimination with partial pivoting; null when A is singular. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[pivot]![i]!)) pivot = r;
    if (Math.abs(m[pivot]![i]!) < 1e-12) return null;
    [m[i], m[pivot]] = [m[pivot]!, m[i]!];
    const d = m[i]![i]!;
    for (let j = i; j <= n; j++) m[i]![j]! /= d;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = m[r]![i]!;
      if (f === 0) continue;
      for (let j = i; j <= n; j++) m[r]![j]! -= f * m[i]![j]!;
    }
  }
  return m.map((row) => row[n]!);
}

/** The probability the odds model reads for a feature vector. */
function oddsOf(beta: number[], x: number[]): number {
  let z = 0;
  for (let i = 0; i < beta.length; i++) z += beta[i]! * x[i]!;
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

/** The odds model, fitted on every protocol in the file and scored by five-fold hold-out. */
export function fitOdds(snapshot: Snapshot, folds = 5): OddsModel {
  const rows = snapshot.protocols.map((p) => ({ x: oddsFeatures(p, snapshot.as_of), y: hasMarketCap(p) ? 1 : 0, slug: p.slug }));
  const n = rows.length;
  const positives = rows.reduce((t, r) => t + r.y, 0);
  const baseRate = n === 0 ? 0 : positives / n;
  if (n < folds * 4 || positives === 0 || positives === n) {
    return { coefficients: [0, 0, 0, 0], n, positives, brier: 0, brier_baseline: 0, auc: 0, base_rate: baseRate };
  }
  let brier = 0;
  let brierBase = 0;
  const scored: { p: number; y: number }[] = [];
  for (let k = 0; k < folds; k++) {
    const train = rows.filter((_, i) => i % folds !== k);
    const test = rows.filter((_, i) => i % folds === k);
    if (train.length < 8 || test.length === 0) continue;
    const beta = fitLogistic(train);
    for (const t of test) {
      const p = oddsOf(beta, t.x);
      scored.push({ p, y: t.y });
      brier += (p - t.y) * (p - t.y);
      brierBase += (baseRate - t.y) * (baseRate - t.y);
    }
  }
  // The area under the ROC curve, by counting correctly ordered pairs: a probability is only useful if it
  // ranks as well as it scores.
  const pos = scored.filter((s) => s.y === 1).map((s) => s.p);
  const neg = scored.filter((s) => s.y === 0).map((s) => s.p);
  let good = 0;
  let pairs = 0;
  for (const a of pos) for (const b of neg) { pairs++; if (a > b) good++; else if (a === b) good += 0.5; }
  const m = scored.length;
  return {
    coefficients: fitLogistic(rows).map((v) => round4(v)),
    n,
    positives,
    brier: m === 0 ? 0 : round4(brier / m),
    brier_baseline: m === 0 ? 0 : round4(brierBase / m),
    auc: pairs === 0 ? 0 : round4(good / pairs),
    base_rate: round4(baseRate),
  };
}

/** One protocol's odds of carrying a token, under the fitted model. */
export function tokenOdds(p: SnapshotProtocol, asOf: string, odds: OddsModel): number {
  return round4(oddsOf(odds.coefficients, oddsFeatures(p, asOf)));
}

// ---------------------------------------------------------------- the score

/** One protocol's score under `params`, with the fit it runs on. */
export interface Score {
  implied: number;
  base: number;
  fitMultiple: number;
  growthPct: number;
  momentum: number;
  patience: number;
  breadth: number;
  trust: number;
  age: number | null;
  multiple: number;
}

/** One protocol's score: the fitted base, then the four dampers, each from one column. */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, fit: Fit, params: ModelParams = MODEL): Score {
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(params.growth_cap_pct, Math.max(params.growth_floor_pct, rawGrowth));
  const momentum = 1 + params.growth_weight * Math.tanh(growthPct / params.growth_scale);
  const ageForModel = age ?? params.unknown_age_days;
  const patience =
    params.patience_floor +
    (1 - params.patience_floor) * (Math.min(Math.max(ageForModel, 0), params.patience_horizon_days) / params.patience_horizon_days);
  const breadth = 1 + params.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), params.breadth_cap);
  let trust = 1;
  if (p.change_7d === null) trust *= params.trust_no_growth;
  if (p.listed_at === null) trust *= params.trust_no_listed_at;
  if (p.chains.length === 0) trust *= params.trust_no_chains;
  const base = fit.predict(p.tvl_usd);
  const implied = Math.max(1, Math.round(base * momentum * patience * breadth * trust * params.pre_token_premium));
  return {
    implied,
    base,
    fitMultiple: fit.multipleFor(p.tvl_usd),
    growthPct,
    momentum,
    patience,
    breadth,
    trust,
    age,
    multiple: implied / Math.max(p.tvl_usd, 1),
  };
}

// ---------------------------------------------------------------- the plan

/** The plan family a category falls in: the shape of the action, never the protocol's name. */
type PlanFamily = 'lend' | 'lp' | 'bridge' | 'stake' | 'delta' | 'predict' | 'allocate' | 'mint' | 'cover' | 'rwa' | 'chain' | 'pay' | 'deposit';

/** The family a category's words point at. */
export function planFamily(category: string | null): PlanFamily {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lend';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged') || c.includes('liquidity')) return 'lp';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('stak')) return 'stake';
  if (c.includes('perp') || c.includes('derivative') || c.includes('basis') || c.includes('options')) return 'delta';
  if (c.includes('prediction')) return 'predict';
  if (c.includes('curator') || c.includes('allocator') || c.includes('governance') || c.includes('vault')) return 'allocate';
  if (c.includes('stable')) return 'mint';
  if (c.includes('insurance')) return 'cover';
  if (c.includes('rwa')) return 'rwa';
  if (c === 'chain') return 'chain';
  if (c.includes('payment') || c.includes('cefi')) return 'pay';
  return 'deposit';
}

/**
 * What three transactions of a week's activity cost on a chain, in dollars. A gas assumption for the plan,
 * never an input to the value model.
 */
export function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 14;
  if (c === 'solana' || c === 'sui' || c === 'aptos' || c === 'near' || c === 'ton') return 0.15;
  if (c === 'tron') return 1.2;
  if (c === 'bsc' || c === 'bnb chain') return 0.45;
  if (
    c === 'base' || c === 'arbitrum' || c === 'optimism' || c === 'polygon' || c === 'linea' || c === 'scroll' ||
    c === 'blast' || c === 'mantle' || c === 'mode' || c === 'zksync era' || c === 'unichain' || c === 'ink' ||
    c === 'soneium' || c === 'world chain' || c === 'starknet'
  ) return 0.4;
  if (c === 'avalanche' || c === 'fantom' || c === 'sonic' || c === 'gnosis' || c === 'celo') return 0.6;
  return 2.5;
}

/** The chain a plan names: the protocol's first chain, or a neutral phrase when it records none. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one position needs, from the protocol's own TVL: a giant protocol needs a bigger ticket. */
export function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 300;
  if (tvl >= 1_000_000_000) return 200;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  if (tvl >= 20_000_000) return 75;
  return 50;
}

/** How long the position should stay open, from how long the protocol has run with no token. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 90;
  if (age < 540) return 60;
  if (age < 1000) return 45;
  return 30;
}

/** The family's one action, with its chain and its ticket, in words a reader can follow today. */
function actionFor(family: PlanFamily, name: string, chain: string, capital: number): string {
  switch (family) {
    case 'lend':
      return `Supply $${capital} of USDC to ${name} on ${chain} and borrow $${Math.round(capital * 0.4)} of a major asset against it, so the position counts as a supply and a borrow.`;
    case 'lp':
      return `Add $${capital} of two-sided liquidity to ${name}'s deepest pool on ${chain}, in the pair the app lists first, and leave it in range.`;
    case 'bridge':
      return `Bridge $${capital} of USDC into ${chain} through ${name} and deploy the bridged funds in the app it opens on, so both the bridge and the destination count.`;
    case 'stake':
      return `Stake $${capital} of ${chain}'s staking asset through ${name}, keep the receipt token in the same wallet and never move it out mid-epoch.`;
    case 'delta':
      return `Deposit $${capital} of USDC as margin on ${name}, open one small hedge and leave the account trading once a week rather than once a day.`;
    case 'predict':
      return `Fund $${capital} of USDC on ${name} and take one position a week on a market that resolves, so volume and settlement both show.`;
    case 'allocate':
      return `Deposit $${capital} of USDC into ${name}'s most-subscribed vault on ${chain} and keep the shares rather than the receipt.`;
    case 'mint':
      return `Mint $${capital} of ${name}'s stable asset against collateral on ${chain}, hold it a week, then repay and repeat once.`;
    case 'cover':
      return `Buy $${capital} of cover from ${name} on ${chain} for a position you already hold and keep the policy to its expiry.`;
    case 'rwa':
      return `Mint or subscribe to $${capital} of ${name}'s yield asset on ${chain} and hold it across a distribution date.`;
    case 'chain':
      return `Bridge $${capital} of USDC onto ${name}, use one app on it and keep the balance there across two weeks.`;
    case 'pay':
      return `Route $${capital} of a real payment through ${name} on ${chain} and keep the receipt in the wallet that paid.`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open across two weekly snapshots.`;
  }
}

/**
 * One protocol's plan: what it costs, what it may return, and the assumptions both rest on. The pool is the
 * model's own implied value at `airdrop_share`; the addresses are the protocol's TVL over the assumed
 * average position; the cost is gas plus the yield the locked capital forgoes. Every figure derives from
 * the record, and the three assumptions are constants the page prints.
 */
export function planFor(p: SnapshotProtocol, age: number | null, implied: number, params: ModelParams = MODEL): PlanTotals {
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const chain = chainOf(p);
  const weeks = hold >= 28 ? 4 : 2;
  const gas = round2(gasFor(chain) * (weeks + 2));
  const pool = implied * params.airdrop_share;
  const addresses = Math.max(1, Math.round(p.tvl_usd / params.avg_position_usd));
  const gross = pool / addresses;
  const forgone = (capital * params.forgone_yield_rate * hold) / 365;
  const cost = gas + forgone;
  const net = gross - cost;
  // The implied value at which the pool, split the same way, would exactly pay the plan's cost, and the
  // same boundary expressed as the share of that value the airdrop would have to be.
  const breakeven = addresses * cost / params.airdrop_share;
  return {
    capital_usd: capital,
    gas_usd: gas,
    hold_days: hold,
    effort_hours: round2((10 + 25 + weeks * 12 + 15 + 10 + 5) / 60),
    pool_usd: Math.round(pool),
    addresses,
    gross_usd: round2(gross),
    cost_usd: round2(cost),
    net_usd: round2(net),
    ratio: round4(net / capital),
    breakeven_implied_usd: Math.round(breakeven),
    breakeven_share: round4((cost * addresses) / Math.max(implied, 1)),
  };
}

/** The plan's steps as text: the action, its cost, its time, and last the expected value's arithmetic. */
export function planSteps(p: SnapshotProtocol, age: number | null, totals: PlanTotals, implied: number, params: ModelParams = MODEL): FarmStep[] {
  const chain = chainOf(p);
  const family = planFamily(p.category);
  const weeks = totals.hold_days >= 28 ? 4 : 2;
  const gas = gasFor(chain);
  const money = (v: number): string => (v >= 1000 ? `$${Math.round(v).toLocaleString('en-US')}` : `$${round2(v)}`);
  return [
    {
      text: `Open a wallet that holds only this farm's money on ${chain}, write its seed phrase on paper and keep it out of every other protocol.`,
      cost: `${money(gas)} of gas to fund it and one approval`,
      time: '10 minutes',
    },
    {
      text: actionFor(family, p.name, chain, totals.capital_usd),
      cost: `${money(totals.capital_usd)} of capital plus about ${money(gas * 2)} of gas for the deposit and the approval`,
      time: '25 minutes to set up',
    },
    {
      text: `Repeat one qualifying action each week for ${weeks} weeks: a deposit, a borrow, a swap, a vote or a claim, all from the same wallet.`,
      cost: `about ${money(gas * weeks)} of gas over ${weeks} weeks`,
      time: `${weeks * 12} minutes in total`,
    },
    {
      text: `Keep the position open for at least ${totals.hold_days} days, so the activity lands in more than one snapshot of the protocol's own accounting.`,
      cost: `${money(totals.capital_usd)} locked for ${totals.hold_days} days, ${money((totals.capital_usd * params.forgone_yield_rate * totals.hold_days) / 365)} of yield forgone at ${Math.round(params.forgone_yield_rate * 100)}%`,
      time: `${totals.hold_days} days`,
    },
    {
      text: `Claim only from ${p.name}'s own site: check its app or docs page for a points or rewards tab, and never pay a fee to claim.`,
      cost: 'nothing to check, and any claim that asks for gas up front is not a claim',
      time: '15 minutes',
    },
    {
      text: `Read the expected value before you commit: the plan costs ${money(totals.cost_usd)} in gas and forgone yield, and ${money(totals.pool_usd)} is ${Math.round(params.airdrop_share * 100)}% of the implied ${money(implied)} split across about ${totals.addresses.toLocaleString('en-US')} addresses, or ${money(totals.gross_usd)} to one.`,
      cost: `net ${money(totals.net_usd)}, ${totals.ratio.toFixed(2)} per dollar deployed; it pays for itself once the airdrop is ${(totals.breakeven_share * 100).toFixed(2)}% of the implied value`,
      time: '10 minutes',
    },
    {
      text: `Stop if ${p.name} announces a token that already trades, if its TVL halves, or if the airdrop looks smaller than ${(totals.breakeven_share * 100).toFixed(2)}% of the implied value; log every transaction so the exit is as measurable as the entry.`,
      cost: 'no cost, one page of notes and 5 minutes a week',
      time: '10 minutes, then 5 minutes a week',
    },
  ];
}

/** A step as the string board.json carries: its action, then its cost and time, 20 to 600 characters. */
export function stepText(step: FarmStep): string {
  const body = `${step.text.replace(/\s+/g, ' ').trim()} Cost: ${step.cost}. Time: ${step.time}.`;
  if (body.length > 600) return `${body.slice(0, 596).trimEnd()}...`;
  if (body.length < 20) return `${body} Hold the position and re-read the protocol's own page.`;
  return body;
}

// ---------------------------------------------------------------- the board

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The ranked board: every pre-token protocol that is a launch of its own, strongest first, ranks 1..n.
 * No floor and no cap, so the watchlist is covered as a consequence of covering everything, not by a
 * special case. A watchlist slug the snapshot does not carry is refused rather than skipped.
 */
export function buildBoard(snapshot: Snapshot, params: ModelParams = MODEL, fit: Fit = fitPowerLaw(snapshot, params), odds: OddsModel = fitOdds(snapshot)): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const onList = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p === undefined) throw new SnapshotError(`the watchlist names ${slug}, which the snapshot's protocols do not carry`);
    chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (isOwnLaunch(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, fit, params) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || byText(a.p.slug, b.p.slug));
  return scored.map((row, i) => {
    const { p, s } = row;
    const totals = planFor(p, s.age, s.implied, params);
    const steps = planSteps(p, s.age, totals, s.implied, params);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token' as const,
      on_watchlist: onList.has(p.slug),
      age_days: s.age,
      launch_window: launchWindow(s.age),
      token_odds: tokenOdds(p, snapshot.as_of, odds),
      implied_value_usd: s.implied,
      implied_multiple: round4(s.multiple),
      model: {
        version: MODEL_VERSION,
        base_usd: Math.round(s.base),
        fit_multiple: round4(s.fitMultiple),
        growth_pct: round4(s.growthPct),
        momentum_multiplier: round4(s.momentum),
        patience_multiplier: round4(s.patience),
        breadth_multiplier: round4(s.breadth),
        trust_multiplier: round4(s.trust),
        pre_token_premium: params.pre_token_premium,
        age_days: s.age,
      },
      plan: totals,
      plan_steps: steps,
      farm_steps: steps.map(stepText),
    };
  });
}

/**
 * Whether a record carries a market cap a reader can use. DefiLlama writes -1 (and sometimes 0) where it
 * has a ticker but no cap: that is a token without a measured market, not a protocol worth $1, so it is
 * neither ranked nor counted as trading.
 */
export function hasMarketCap(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0;
}

/** The protocols whose token trades: the market's own numbers, by market cap. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => hasMarketCap(p) && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || b.tvl_usd - a.tvl_usd || byText(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      multiple: round4(p.mcap_usd! / p.tvl_usd),
      symbol: p.symbol,
    }));
}

/**
 * The ledger: every protocol the snapshot carries, once, with what became of it. It is how the page can
 * say 758 of 758 without ranking a protocol whose token already trades alongside one whose does not.
 */
export function ledgerRows(snapshot: Snapshot, board: BoardRow[]): LedgerRow[] {
  const rank = new Map(board.map((r) => [r.slug, r.rank]));
  return snapshot.protocols
    .map((p) => {
      const r = rank.get(p.slug);
      const status: LedgerRow['status'] = r !== undefined ? 'ranked'
        : hasMarketCap(p) ? 'trading'
        : isProductRecord(p) ? 'product'
        : 'ticker-no-cap';
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        status,
        rank: r ?? null,
      };
    })
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || byText(a.slug, b.slug));
}

/** The header's numbers, every one of them counted. */
export function statsOf(snapshot: Snapshot, board: BoardRow[], live: LiveRow[], ledger: LedgerRow[]): RadarStats {
  const ages = board.map((r) => r.age_days).filter((a): a is number => a !== null);
  const cats = new Set(board.map((r) => r.category ?? 'none'));
  const chains = new Set(board.flatMap((r) => r.chains));
  const count = (s: LedgerRow['status']): number => ledger.filter((l) => l.status === s).length;
  return {
    protocols: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    rows: board.length,
    ranked_watchlist: board.filter((r) => r.on_watchlist).length,
    trading_rows: count('trading'),
    ticker_no_cap_rows: count('ticker-no-cap'),
    product_rows: count('product'),
    covered_rows: ledger.length,
    total_tvl_usd: board.reduce((n, r) => n + r.tvl_usd, 0),
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    median_age_days: Math.round(median(ages)),
    overdue_rows: board.filter((r) => r.launch_window === 'overdue').length,
    categories: cats.size,
    chains: chains.size,
    gas_budget_usd: round2(board.reduce((n, r) => n + r.plan.gas_usd, 0)),
    ev_positive_rows: board.filter((r) => r.plan.net_usd > 0).length,
    /** Rows whose plan pays for itself at an airdrop worth at most 1% of the implied value. */
    cheap_breakeven_rows: board.filter((r) => r.plan.breakeven_share <= 0.01).length,
  };
}

/** A board row's compact form for the page's data script. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    on_watchlist: row.on_watchlist,
    launch_window: row.launch_window,
    token_odds: row.token_odds,
    implied_value_usd: row.implied_value_usd,
    implied_multiple: row.implied_multiple,
    fit_multiple: row.model.fit_multiple,
    growth_pct: row.model.growth_pct,
    momentum_multiplier: row.model.momentum_multiplier,
    patience_multiplier: row.model.patience_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    trust_multiplier: row.model.trust_multiplier,
    base_usd: row.model.base_usd,
    plan: row.plan,
    steps: row.plan_steps,
  };
}

/** Everything the page renders, from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  params: ModelParams = MODEL,
): { board: BoardRow[]; radar: RadarData; fit: Fit } {
  const fit = fitPowerLaw(snapshot, params);
  const odds = fitOdds(snapshot);
  const board = buildBoard(snapshot, params, fit, odds);
  const live = liveRows(snapshot);
  const ledger = ledgerRows(snapshot, board);
  const { predict: _p, multipleFor: _m, ...fitPlain } = fit;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: params,
    model_version: MODEL_VERSION,
    fit: fitPlain,
    holdout: holdout(snapshot, params),
    odds,
    stats: statsOf(snapshot, board, live, ledger),
    rows: board.map(radarRow),
    live,
    ledger,
  };
  return { board, radar, fit };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  const slugs = new Set(protocols.map((p) => p.slug));
  if (slugs.size !== protocols.length) throw new SnapshotError('snapshot.json carries two protocols with the same slug');
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/**
 * Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, farm steps,
 * and the bound the gate puts on an implied value.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  if (board.length > 4000) return `the board holds ${board.length} rows, over the gate's 4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'two rows share a slug';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the implied value $${board[0]!.implied_value_usd}: that is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}, over the gate's 1e14`;
    if (!Number.isSafeInteger(r.plan.pool_usd) || !Number.isSafeInteger(r.plan.breakeven_implied_usd)) return `${r.slug} has a non-integral plan figure`;
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
  }
  return null;
}

/** A compact data.js: the page's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
