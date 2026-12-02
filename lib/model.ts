// lib/model.ts: the token radar's model.
//
// One snapshot of DefiLlama's protocol universe goes in; one ranked board comes out. The board covers
// every slug in the snapshot's watchlist (a floor, never a ceiling) and adds the pre-token protocols
// below that floor that score best, because a protocol under $50M of TVL is no worse a subject than one
// above it.
//
// "Pre-token" is a claim about the record, never about the world: a protocol is pre-token here when
// DefiLlama carries no market cap, no CoinGecko id and no ticker for it. The protocols that do trade are
// kept out of the ranking and shown beside it, at the market's own numbers, so a reader can check the
// model's multiples against the market's.
//
// The implied value is a claim about a token that does not exist yet, so it is built out of nothing but
// the snapshot's own columns, and every step is a named function a reader can follow:
//
//   marketMultiple(tvl)   the median "market cap / TVL" multiple that the protocols whose token ALREADY
//                         trades achieve in the same size band of this same file. Calibrated, never
//                         hardcoded: bands are re-measured from the live half of every snapshot.
//   base      = tvl_usd x marketMultiple(tvl)          what the same size of protocol is worth once it trades
//   momentum  = 1 + growth_weight x tanh(growth / 35)  the week's direction, damped so a +300% week is not
//                                                      worth four times a +75% one
//   patience  = patience_floor + (1 - patience_floor) x min(age, horizon) / horizon
//                                                      how long it has run with no token: a protocol that
//                                                      survived years without selling one is the rarer find
//   breadth   = 1 + breadth_step x min(chains - 1, breadth_cap)   TVL spread over more than one chain
//   trust     = the product of this record's own gaps (an unmeasured 7d change, no listing date, no chain)
//   implied   = round(base x momentum x patience x breadth x trust x pre_token_premium)
//
// No protocol is named anywhere in this file. The same function scores every row, the constants are
// exported as MODEL, the page states them, and the page's what-if panel re-runs the same arithmetic in
// the browser so a reader can see which constants the ranking is sensitive to.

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

/** The model's constants. Exported, stated on the page, and re-runnable in the page's what-if panel. */
export interface ModelParams {
  /** How much of the week's move reaches the value; the tanh damps it. */
  growth_weight: number;
  /** The move is measured as tanh(growth / growth_scale) so the tails are compressed. */
  growth_scale: number;
  /** A change_7d below this is read as this, in per cent. */
  growth_floor_pct: number;
  /** A change_7d above this is read as this, in per cent. */
  growth_cap_pct: number;
  /** Patience at age 0: even a brand-new protocol keeps most of its base. */
  patience_floor: number;
  /** The age at which patience stops growing, in days. */
  patience_horizon_days: number;
  /** The age the model assumes when the record carries no listing date. */
  unknown_age_days: number;
  /** The bonus for each extra chain, up to breadth_cap chains. */
  breadth_step: number;
  breadth_cap: number;
  /** A protocol with no token has sold no supply yet; the whole pie is still whole. */
  pre_token_premium: number;
  /** The lowest multiple a band may calibrate to, so a thin band cannot zero a row out. */
  multiple_floor: number;
  /** TVL band edges for the calibration, in whole dollars; the last band is open-ended. */
  band_edges_usd: number[];
  /** A band with fewer samples than this borrows the pooled median instead of its own. */
  min_band_samples: number;
  /**
   * The highest market-cap/TVL ratio the calibration reads. A protocol with a few thousand dollars of
   * TVL can show a four-figure ratio that means nothing about what a token is worth, so the calibration
   * drops that tail while the page still lists it in the trading table.
   */
  multiple_outlier_cap: number;
  /** The dampers for a record that does not measure a column. */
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
  multiple_floor: 0.008,
  band_edges_usd: [5e6, 2.5e7, 1e8, 4e8, 1.6e9],
  min_band_samples: 3,
  multiple_outlier_cap: 25,
  trust_no_growth: 0.93,
  trust_no_listed_at: 0.96,
  trust_no_chains: 0.98,
};

/** The model's version label: the page names it and the board carries it. */
export const MODEL_VERSION = 'radar-2 / calibrate-1';

/** How many protocols below the floor the early radar adds, strongest first. */
export const EARLY_ROWS = 160;

/** How many trading protocols the live comparison view carries, by market cap. */
export const LIVE_ROWS = 30;

/** A farm step: what to do, what it costs, how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One measured TVL band of the calibration: what the market pays for TVL of this size. */
export interface Band {
  lo_usd: number;
  hi_usd: number | null;
  n: number;
  median_multiple: number;
  /** `band` when the band's own samples set it, `pooled` when it was too thin and borrowed the median. */
  source: 'band' | 'pooled';
}

/** The calibration the model runs on, as measured from the trading half of the snapshot. */
export interface Calibration {
  bands: Band[];
  pooled_n: number;
  pooled_median: number;
  /** The multiple the model attaches to `tvl`, interpolated between band centres. */
  multipleFor: (tvl: number) => number;
}

/** One row of board.json: a ranked pre-token protocol with its model breakdown and its farm plan. */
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
  implied_value_usd: number;
  implied_multiple: number;
  model: {
    version: string;
    base_usd: number;
    tvl_multiple: number;
    growth_pct: number;
    momentum_multiplier: number;
    patience_multiplier: number;
    breadth_multiplier: number;
    trust_multiplier: number;
    pre_token_premium: number;
    age_days: number | null;
  };
  plan: {
    capital_usd: number;
    gas_usd: number;
    hold_days: number;
    steps: FarmStep[];
    effort_days: number;
  };
  farm_steps: string[];
}

/** Where a protocol sits in its own wait, from its age: a filter and a label, never part of the value. */
export type LaunchWindow = 'fresh' | 'building' | 'overdue' | 'unknown';

/** The page's compact copy of a row: enough to render the board, the detail view and the plan. */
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
  implied_value_usd: number;
  implied_multiple: number;
  tvl_multiple: number;
  /** The week's move as the model read it, in per cent, already clamped: the page's what-if re-runs it. */
  growth_pct: number;
  momentum_multiplier: number;
  patience_multiplier: number;
  breadth_multiplier: number;
  trust_multiplier: number;
  base_usd: number;
  capital_usd: number;
  gas_usd: number;
  hold_days: number;
  effort_days: number;
  plan: FarmStep[];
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
  band: string;
  symbol: string | null;
}

/** What the page needs in one object: the board, the live set, the calibration and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelParams;
  model_version: string;
  calibration: { bands: Band[]; pooled_n: number; pooled_median: number };
  stats: RadarStats;
  rows: RadarRow[];
  live: LiveRow[];
}

/** The numbers the page's header states, all of them counted rather than asserted. */
export interface RadarStats {
  protocols: number;
  watchlist: number;
  rows: number;
  early_rows: number;
  live_rows: number;
  total_tvl_usd: number;
  total_implied_usd: number;
  median_age_days: number;
  overdue_rows: number;
  categories: number;
  chains: number;
  gas_budget_usd: number;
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

/** The median of a numeric list (0 when it is empty); the mean of the middle pair for an even count. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Where a protocol's age puts it: under half a year it is young, past eighteen months it is overdue. */
export function launchWindow(age: number | null): LaunchWindow {
  if (age === null) return 'unknown';
  if (age < 180) return 'fresh';
  if (age < 540) return 'building';
  return 'overdue';
}

/**
 * The band a TVL falls in. There is one band per edge and the last one is open-ended: band 0 is
 * [edges[0], edges[1]) and band n-1 is [edges[n-1], infinity). Nothing in the snapshot sits under
 * edges[0] (the file's own floor is where the first edge starts), and a record that did would be read
 * with band 0, which is the smallest size the file measures.
 */
function bandIndex(tvl: number, edges: number[]): number {
  for (let i = 1; i < edges.length; i++) if (tvl < edges[i]!) return i - 1;
  return edges.length - 1;
}

/** A band's label for the page, in millions: "25M to 100M", "$1.6B and up". */
export function bandLabel(lo: number, hi: number | null): string {
  const m = (v: number): string => (v >= 1e9 ? `${round2(v / 1e9)}B` : v >= 1e6 ? `${round2(v / 1e6)}M` : `${Math.round(v)}`);
  return hi === null ? `$${m(lo)} and up` : `$${m(lo)} to $${m(hi)}`;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * The calibration: for every TVL band, the median market-cap/TVL multiple of the protocols in that band
 * whose token already trades. Measured from this snapshot's own live records, so nothing about it is
 * hardcoded except the band edges and the floor a thin band may not fall under.
 *
 * The multiple attached to a TVL inside a band is interpolated in log space between the centres of that
 * band and the next, so the curve moves smoothly instead of stepping at an edge.
 */
export function calibrate(snapshot: Snapshot, params: ModelParams = MODEL): Calibration {
  // The comparison set is the protocols whose token trades AND that launched it themselves: a bridge or
  // a staked receipt holds somebody else's asset as its TVL, so its ratio measures the wrapper, not a
  // launch. The same product rule that keeps them off the board keeps them out of the calibration.
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.tvl_usd > 0 && !isProductRecord(p) && p.mcap_usd / p.tvl_usd <= params.multiple_outlier_cap,
  );
  const multiples = live.map((p) => p.mcap_usd! / p.tvl_usd);
  const pooledMedian = Math.max(params.multiple_floor, median(multiples));
  const edges = params.band_edges_usd;
  const buckets: number[][] = edges.map(() => []);
  for (const p of live) {
    const m = p.mcap_usd! / p.tvl_usd;
    if (!Number.isFinite(m) || m <= 0) continue;
    buckets[bandIndex(p.tvl_usd, edges)]!.push(m);
  }
  const bands: Band[] = buckets.map((bucket, i) => {
    const own = median(bucket);
    const thin = bucket.length < params.min_band_samples || own <= 0;
    return {
      lo_usd: edges[i]!,
      hi_usd: i + 1 < edges.length ? edges[i + 1]! : null,
      n: bucket.length,
      median_multiple: thin ? pooledMedian : Math.max(params.multiple_floor, own),
      source: thin ? 'pooled' : 'band',
    };
  });
  // A band centre: the geometric middle of its edges, and for the open band four times its floor, which
  // is where the largest protocol in the file sits.
  const centre = (b: Band): number => (b.hi_usd === null ? b.lo_usd * 4 : Math.sqrt(Math.max(b.lo_usd, 1) * b.hi_usd));
  const multipleFor = (tvl: number): number => {
    const i = bandIndex(tvl, edges);
    const here = bands[i]!;
    const next = bands[i + 1];
    if (next === undefined || tvl <= centre(here)) {
      const prev = bands[i - 1];
      if (prev === undefined) return here.median_multiple;
      const a = centre(prev);
      const b = centre(here);
      if (tvl <= a) return prev.median_multiple;
      const t = (Math.log(tvl) - Math.log(a)) / (Math.log(b) - Math.log(a));
      return prev.median_multiple + (here.median_multiple - prev.median_multiple) * t;
    }
    const a = centre(here);
    const b = centre(next);
    if (tvl >= b) return next.median_multiple;
    const t = (Math.log(tvl) - Math.log(a)) / (Math.log(b) - Math.log(a));
    return here.median_multiple + (next.median_multiple - here.median_multiple) * t;
  };
  return { bands, pooled_n: live.length, pooled_median: pooledMedian, multipleFor };
}

/** The three multipliers the model applies on top of the base, and the value they make. */
export interface Score {
  implied: number;
  base: number;
  tvlMultiple: number;
  growthPct: number;
  momentum: number;
  patience: number;
  breadth: number;
  trust: number;
  age: number | null;
  multiple: number;
}

/**
 * One protocol's score under `params`, with the calibration it runs on. Every term is a function of the
 * record alone, so two rows with the same numbers always score the same, and no row can special-case.
 */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, cal: Calibration, params: ModelParams = MODEL): Score {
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
  const tvlMultiple = cal.multipleFor(p.tvl_usd);
  const base = p.tvl_usd * tvlMultiple;
  const implied = Math.max(1, Math.round(base * momentum * patience * breadth * trust * params.pre_token_premium));
  return { implied, base, tvlMultiple, growthPct, momentum, patience, breadth, trust, age, multiple: implied / Math.max(p.tvl_usd, 1) };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories whose TVL is somebody else's asset in a wrapper, so the protocol is not a launch of its own. */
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
 * Whether the record says this is a product of another protocol rather than a protocol of its own: a
 * wrapped, staked or bridged wrapper, a versioned pool, or an exchange's own line. It reads only the
 * name and the category, so it holds for a protocol whatever token it records.
 */
export function isProductRecord(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (PRODUCT_WORDS.test(p.name)) return true;
  return EXCHANGE_PREFIX.some((x) => p.name.toLowerCase().startsWith(x.toLowerCase()));
}

/**
 * Whether a pre-token protocol is a launch of its own: no token recorded, and not a product of one that
 * trades. The house's rule, re-checked here rather than trusted, so a board never ranks a wrapper.
 */
export function isOwnLaunch(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isProductRecord(p);
}

// ------------------------------------------------------------------ the plan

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
 * What one qualification transaction costs on a chain, in dollars: three transactions of a week's
 * activity at a moderate gas price. A gas assumption for the plan, never an input to the value model.
 */
export function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 14;
  if (c === 'solana' || c === 'sui' || c === 'aptos' || c === 'near' || c === 'ton') return 0.15;
  if (c === 'tron') return 1.2;
  if (c === 'bsc' || c === 'bnb chain') return 0.45;
  if (c === 'base' || c === 'arbitrum' || c === 'optimism' || c === 'polygon' || c === 'linea' || c === 'scroll' || c === 'blast' || c === 'mantle' || c === 'mode' || c === 'zksync era' || c === 'unichain' || c === 'ink' || c === 'soneium' || c === 'world chain') return 0.4;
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
      return `Supply $${capital} of USDC to ${name} on ${chain} and borrow $${Math.round(capital * 0.4)} of a major asset against it, so the position counts as both a supply and a borrow.`;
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
 * A protocol's farm plan: six steps, each with a cost and a time, every number derived from the record.
 * The plan is a plan, not a promise: the last step says what would make a reader stop.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): { steps: FarmStep[]; capital: number; gas: number; hold: number; effort: number } {
  const chain = chainOf(p);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const family = planFamily(p.category);
  const weeks = Math.max(2, Math.round(hold / 7) >= 4 ? 4 : 2);
  const overhead = round2(gas * (weeks + 2));
  const steps: FarmStep[] = [
    {
      text: `Open a wallet that holds only this farm's money on ${chain}, write its seed phrase on paper, and keep it out of every other protocol.`,
      cost: `$${round2(gas)} of gas to fund it and one approval`,
      time: '10 minutes',
    },
    {
      text: actionFor(family, p.name, chain, capital),
      cost: `$${capital} of capital plus about $${round2(gas * 2)} of gas for the deposit and the approval`,
      time: '25 minutes to set up',
    },
    {
      text: `Repeat one qualifying action each week for ${weeks} weeks: a deposit, a borrow, a swap, a vote or a claim, all from the same wallet.`,
      cost: `about $${round2(gas * weeks)} of gas over ${weeks} weeks`,
      time: `${weeks * 12} minutes in total`,
    },
    {
      text: `Keep the position open for at least ${hold} days, so the activity lands in more than one snapshot of the protocol's own accounting.`,
      cost: `$${capital} stays locked for ${hold} days, about $${round2((capital * 0.06 * hold) / 365)} of forgone yield at 6%`,
      time: `${hold} days`,
    },
    {
      text: `Claim only from ${p.name}'s own site: check its app or docs page for a points or rewards tab, and never pay a fee to claim.`,
      cost: 'nothing to check, and any claim that asks for gas up front is not a claim',
      time: '15 minutes',
    },
    {
      text: `Log the wallet, the dates, every transaction hash and the exit price, and stop if ${p.name} announces a token that is already trading or its TVL halves.`,
      cost: 'no cost, one page of notes',
      time: '10 minutes, then 5 minutes a week',
    },
  ];
  const effort = (10 + 25 + weeks * 12 + 15 + 10 + 5) / 60;
  return { steps, capital, gas: overhead, hold, effort: round2(effort) };
}

/** A step as the string board.json carries: its action, then its cost and time, 20 to 600 characters. */
export function stepText(step: FarmStep): string {
  const body = `${step.text.replace(/\s+/g, ' ').trim()} Cost: ${step.cost}. Time: ${step.time}.`;
  if (body.length > 600) return `${body.slice(0, 596).trimEnd()}...`;
  if (body.length < 20) return `${body} Hold the position and re-read the protocol's own page.`;
  return body;
}

// ------------------------------------------------------------------ the board

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, params: ModelParams = MODEL, cal: Calibration = calibrate(snapshot, params)): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  const onList = new Set(snapshot.watchlist);
  // The watchlist is the floor: every slug named, whether or not the record still carries it, so the
  // board's coverage is never gambled on a missing row.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols under the floor that the model itself likes best, not merely the
  // largest, so the extra rows are a ranking too.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isOwnLaunch(p) && p.tvl_usd < snapshot.floor_usd)
    .map((p) => ({ p, implied: scoreProtocol(p, snapshot.as_of, cal, params).implied }))
    .sort((a, b) => b.implied - a.implied || byText(a.p.slug, b.p.slug))
    .slice(0, EARLY_ROWS);
  for (const e of early) chosen.set(e.p.slug, e.p);

  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, cal, params) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || byText(a.p.slug, b.p.slug));
  return scored.map((row, i) => {
    const { p, s } = row;
    const plan = farmPlan(p, s.age);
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
      implied_value_usd: s.implied,
      implied_multiple: Math.round(s.multiple * 1e4) / 1e4,
      model: {
        version: MODEL_VERSION,
        base_usd: Math.round(s.base),
        tvl_multiple: Math.round(s.tvlMultiple * 1e4) / 1e4,
        growth_pct: Math.round(s.growthPct * 1e4) / 1e4,
        momentum_multiplier: Math.round(s.momentum * 1e4) / 1e4,
        patience_multiplier: Math.round(s.patience * 1e4) / 1e4,
        breadth_multiplier: Math.round(s.breadth * 1e4) / 1e4,
        trust_multiplier: Math.round(s.trust * 1e4) / 1e4,
        pre_token_premium: params.pre_token_premium,
        age_days: s.age,
      },
      plan: {
        capital_usd: plan.capital,
        gas_usd: plan.gas,
        hold_days: plan.hold,
        steps: plan.steps,
        effort_days: plan.effort,
      },
      farm_steps: plan.steps.map(stepText),
    };
  });
}

/** The protocols whose token trades, by market cap, with the multiple the market gives them. */
export function liveRows(snapshot: Snapshot, params: ModelParams = MODEL): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.tvl_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || b.tvl_usd - a.tvl_usd || byText(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => {
      const edges = params.band_edges_usd;
      const i = bandIndex(p.tvl_usd, edges);
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        change_7d: p.change_7d,
        multiple: Math.round((p.mcap_usd! / p.tvl_usd) * 1e4) / 1e4,
        band: bandLabel(edges[i]!, i + 1 < edges.length ? edges[i + 1]! : null),
        symbol: p.symbol,
      };
    });
}

/** The header's numbers, every one of them counted from the board. */
export function statsOf(snapshot: Snapshot, board: BoardRow[], live: LiveRow[]): RadarStats {
  const ages = board.map((r) => r.age_days).filter((a): a is number => a !== null);
  const cats = new Set(snapshot.watchlist.map((s) => board.find((r) => r.slug === s)?.category ?? 'none'));
  const chains = new Set(board.flatMap((r) => r.chains));
  return {
    protocols: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    rows: board.length,
    early_rows: board.filter((r) => !r.on_watchlist).length,
    live_rows: live.length,
    total_tvl_usd: board.reduce((n, r) => n + r.tvl_usd, 0),
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    median_age_days: Math.round(median(ages)),
    overdue_rows: board.filter((r) => r.launch_window === 'overdue').length,
    categories: cats.size,
    chains: chains.size,
    gas_budget_usd: round2(board.reduce((n, r) => n + r.plan.gas_usd, 0)),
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
    implied_value_usd: row.implied_value_usd,
    implied_multiple: row.implied_multiple,
    tvl_multiple: row.model.tvl_multiple,
    growth_pct: row.model.growth_pct,
    momentum_multiplier: row.model.momentum_multiplier,
    patience_multiplier: row.model.patience_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    trust_multiplier: row.model.trust_multiplier,
    base_usd: row.model.base_usd,
    capital_usd: row.plan.capital_usd,
    gas_usd: row.plan.gas_usd,
    hold_days: row.plan.hold_days,
    effort_days: row.plan.effort_days,
    plan: row.plan.steps,
  };
}

/** Everything the page renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, params: ModelParams = MODEL): { board: BoardRow[]; radar: RadarData; calibration: Calibration } {
  const calibration = calibrate(snapshot, params);
  const board = buildBoard(snapshot, params, calibration);
  const live = liveRows(snapshot, params);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: params,
    model_version: MODEL_VERSION,
    calibration: { bands: calibration.bands, pooled_n: calibration.pooled_n, pooled_median: Math.round(calibration.pooled_median * 1e4) / 1e4 },
    stats: statsOf(snapshot, board, live),
    rows: board.map(radarRow),
    live,
  };
  return { board, radar, calibration };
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/**
 * Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, farm
 * steps, and the bound the gate puts on an implied value.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  if (board.length > 4000) return `the board holds ${board.length} rows, over the gate's 4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'two rows share a slug';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = [...board.map((r) => r.rank)].sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the implied value $${board[0]!.implied_value_usd}: that is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}, over the gate's 1e14`;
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
