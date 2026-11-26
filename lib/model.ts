// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every protocol the snapshot records as having no token, that is not a
// wrapped, staked or bridged product of a token that already trades, not an exchange product
// and not a versioned pool of another protocol. The snapshot's watchlist is the floor: all
// 40 of its slugs are on the board, and the radar adds every other rankable pre-token protocol it
// can score, so the board finds early protocols below the floor instead of stopping at it. The
// live-token protocols are kept apart and shown with the market's own values, never mixed into the
// ranked board.
//
// Implied value is priced off the snapshot's own comparables, not off a fixed multiple and never
// off a list of names. For each category, the model takes the live-token protocols of that
// category and reads their median market-cap-to-TVL ratio: that is what the market already pays
// for a dollar of TVL in this kind of protocol. A thin category borrows strength from the whole
// market (shrinkage toward the global median), and the ratio is clamped to a sane band, so one
// outlier cannot set the price. Then:
//
//   base         = tvl_usd x category_ratio
//   growth       = clamp(change_7d, -50, 100) per cent
//   growthMult   = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity     = 0.7 + min(age_days, 1095) / 1095 x 0.3   (age_days unknown: 365)
//   chainMult    = 1 + min(chains - 1, 6) x 0.02
//   implied      = max(1, round(base x growthMult x maturity x chainMult))
//
// A peer's market-cap-to-TVL ratio is winsorized to 0.01–3.0 before the median, so one thin
// token's noise cannot set a category's price.
//
// TVL is the size, the category ratio is the market's price for it, seven-day growth is the
// direction, age with no token is the pent-up time, and chain breadth is the distribution. The
// same function scores every row; no protocol name is ever special-cased.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string; // DefiLlama's key for the protocol
  name: string; // display name
  category: string | null; // DefiLlama category, or null when uncategorised
  chains: string[]; // chains the protocol runs on
  tvl_usd: number; // total value locked, in dollars
  change_7d: number | null; // seven-day TVL change in per cent, or null
  mcap_usd: number | null; // market cap in dollars, or null before a token
  listed_at: string | null; // first listing date (YYYY-MM-DD), or null
  gecko_id: string | null; // CoinGecko id, or null before a token
  symbol: string | null; // token symbol, or null before a token
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string; // snapshot date (YYYY-MM-DD)
  source: string; // where the snapshot came from
  floor_usd: number; // watchlist TVL floor in dollars
  protocols: SnapshotProtocol[]; // every protocol the snapshot records
  watchlist: string[]; // slugs the board must cover
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  growth_weight: number; // weight of seven-day growth in the multiplier
  growth_floor: number; // lowest growth, per cent, the model credits
  growth_cap: number; // highest growth, per cent, the model credits
  maturity_floor: number; // multiplier at zero days with no token
  maturity_range: number; // multiplier gained over the maturity window
  maturity_days: number; // days over which maturity is earned
  unknown_age_days: number; // age assumed when no listing date is known
  ratio_floor: number; // lowest category ratio the model will use
  ratio_cap: number; // highest category ratio the model will use
  shrinkage_n: number; // peers a category needs before it trusts its own median
  peer_ratio_floor: number; // lowest peer ratio kept before the median
  peer_ratio_cap: number; // highest peer ratio kept before the median
  chain_step: number; // multiplier gained per extra chain
  chain_max_extra: number; // extra chains counted, at most
  implied_cap: number; // highest implied value in dollars
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.7,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 365,
  ratio_floor: 0.05,
  ratio_cap: 1.0,
  shrinkage_n: 4,
  peer_ratio_floor: 0.01,
  peer_ratio_cap: 3.0,
  chain_step: 0.02,
  chain_max_extra: 6,
  implied_cap: 50_000_000_000,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's comparables: the live-token peers the model priced it from. */
export interface CategoryComparable {
  category: string; // the category these peers belong to
  peers: number; // live-token protocols priced in this category
  median_ratio: number; // median peer market-cap-to-TVL ratio
  ratio: number; // ratio the model actually uses, after shrinkage and clamping
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string; // what to do
  cost: string; // what it costs
  time: string; // how long it takes
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number; // position in the ranking, 1..n
  slug: string; // DefiLlama's key for the protocol
  name: string; // display name
  category: string | null; // DefiLlama category, or null when uncategorised
  chains: string[]; // chains the protocol runs on
  tvl_usd: number; // total value locked, in dollars
  change_7d: number | null; // seven-day TVL change in per cent, or null
  mcap_usd: number | null; // market cap in dollars, or null before a token
  listed_at: string | null; // first listing date (YYYY-MM-DD), or null
  gecko_id: string | null; // CoinGecko id, or null before a token
  symbol: string | null; // token symbol, or null before a token
  token_status: 'pre-token'; // every board row is pre-token by construction
  age_days: number | null; // days listed with no token, or null
  implied_value_usd: number; // the model's implied token value, in dollars
  model: {
    category_ratio: number; // ratio used for this row's category
    ratio_peers: number; // live peers behind that ratio
    growth_pct: number; // seven-day growth credited, per cent
    growth_multiplier: number; // multiplier from growth
    maturity_multiplier: number; // multiplier from age with no token
    chain_multiplier: number; // multiplier from chain breadth
    age_days: number | null; // age used for maturity, or null
  };
  farm_steps: string[]; // the six-step farm plan, each step a single string
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number; // position in the ranking, 1..n
  slug: string; // DefiLlama's key for the protocol
  name: string; // display name
  category: string | null; // DefiLlama category, or null when uncategorised
  chains: string[]; // chains the protocol runs on
  tvl_usd: number; // total value locked, in dollars
  change_7d: number | null; // seven-day TVL change in per cent, or null
  mcap_usd: number | null; // market cap in dollars, or null before a token
  listed_at: string | null; // first listing date (YYYY-MM-DD), or null
  age_days: number | null; // days listed with no token, or null
  implied_value_usd: number; // the model's implied token value, in dollars
  category_ratio: number; // ratio used for this row's category
  ratio_peers: number; // live peers behind that ratio
  growth_multiplier: number; // multiplier from growth
  maturity_multiplier: number; // multiplier from age with no token
  chain_multiplier: number; // multiplier from chain breadth
  farm_steps: string[]; // the six-step farm plan, each step a single string
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string; // DefiLlama's key for the protocol
  name: string; // display name
  category: string | null; // DefiLlama category, or null when uncategorised
  chains: string[]; // chains the protocol runs on
  tvl_usd: number; // total value locked, in dollars
  mcap_usd: number | null; // market cap in dollars
  change_7d: number | null; // seven-day TVL change in per cent, or null
}

/** Everything the dashboard needs: the board, the live set, the comparables and the model. */
export interface RadarData {
  as_of: string; // snapshot date (YYYY-MM-DD)
  source: string; // where the snapshot came from
  floor_usd: number; // watchlist TVL floor in dollars
  model: ModelConstants; // the constants the board was priced with
  model_version: string; // the model's version label
  watchlist_size: number; // protocols on the watchlist
  board_size: number; // rows on the ranked board
  early_size: number; // board rows off the watchlist
  live_size: number; // live-token protocols set aside
  global_ratio: number; // median market-cap-to-TVL ratio across all live peers
  comparables: CategoryComparable[]; // one entry per priced category
  watchlist: string[]; // slugs the board must cover
  rows: RadarRow[]; // the ranked board, compact form
  live: LiveRow[]; // the live-token set, by market cap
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
function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a sorted array, or `fallback` when it is empty. */
function medianOf(values: number[], fallback: number): number {
  const count = values.length;
  if (count === 0) return fallback;
  const half = Math.floor(count / 2);
  if (count % 2 === 1) return values[half]!;
  return (values[half - 1]! + values[half]!) / 2;
}

/** Days from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function listedAge(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const endMs = Date.parse(`${asOf}T00:00:00Z`);
  const startMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(endMs) || !Number.isFinite(startMs)) return null;
  return Math.max(0, Math.floor((endMs - startMs) / DAY_MS));
}

/**
 * The comparables: for every category, the median market-cap-to-TVL ratio of its live-token
 * protocols, shrunk toward the global median when the category has few peers, then clamped.
 * A peer's ratio is winsorized to 0.01–3.0 first: a market cap 400 times its TVL is a thin
 * token's noise, not a price, and one such peer must not set a whole category. A category with
 * no live peers at all is priced at the global median.
 */
export function comparables(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, CategoryComparable>; global: number } {
  const perCategory = new Map<string, number[]>();
  const everyRatio: number[] = [];
  for (const entry of snapshot.protocols) {
    if (entry.mcap_usd === null || entry.gecko_id === null) continue;
    if (!(entry.mcap_usd > 0) || !(entry.tvl_usd > 0)) continue;
    const rawRatio = entry.mcap_usd / entry.tvl_usd;
    if (!Number.isFinite(rawRatio)) continue;
    const kept = Math.min(model.peer_ratio_cap, Math.max(model.peer_ratio_floor, rawRatio));
    everyRatio.push(kept);
    const key = entry.category ?? 'Other';
    const bucket = perCategory.get(key) ?? [];
    bucket.push(kept);
    perCategory.set(key, bucket);
  }
  everyRatio.sort((a, b) => a - b);
  const globalMedian = medianOf(everyRatio, 0.2);
  const priced = new Map<string, CategoryComparable>();
  for (const [category, ratios] of perCategory) {
    ratios.sort((a, b) => a - b);
    const categoryMedian = medianOf(ratios, globalMedian);
    const weight = ratios.length / (ratios.length + model.shrinkage_n);
    const blended = weight * categoryMedian + (1 - weight) * globalMedian;
    const ratio = Math.min(model.ratio_cap, Math.max(model.ratio_floor, blended));
    priced.set(category, { category, peers: ratios.length, median_ratio: roundTo4(categoryMedian), ratio: roundTo4(ratio) });
  }
  return { byCategory: priced, global: roundTo4(globalMedian) };
}

/** The ratio the model prices one protocol's category at, or the global median. */
export function ratioFor(category: string | null, comps: Map<string, CategoryComparable>, global: number, model: ModelConstants = MODEL): { ratio: number; peers: number } {
  const found = comps.get(category ?? 'Other');
  if (found !== undefined) return { ratio: found.ratio, peers: found.peers };
  return { ratio: Math.min(model.ratio_cap, Math.max(model.ratio_floor, global)), peers: 0 };
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: Map<string, CategoryComparable>,
  global: number,
  model: ModelConstants = MODEL,
): { implied: number; base: number; ratio: number; peers: number; growth: number; growthFactor: number; maturityFactor: number; chainFactor: number; age: number | null } {
  const age = listedAge(asOf, protocol.listed_at);
  const { ratio, peers } = ratioFor(protocol.category, comps, global, model);
  const base = protocol.tvl_usd * ratio;
  const growthRaw = finiteOr(protocol.change_7d, 0);
  const growth = Math.min(model.growth_cap, Math.max(model.growth_floor, growthRaw));
  const growthFactor = 1 + (growth / 100) * model.growth_weight;
  const ageUsed = age ?? model.unknown_age_days;
  const maturityFactor = model.maturity_floor + (Math.min(Math.max(ageUsed, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_max_extra);
  const chainFactor = 1 + extraChains * model.chain_step;
  const implied = Math.max(1, Math.min(model.implied_cap, Math.round(base * growthFactor * maturityFactor * chainFactor)));
  return { implied, base, ratio, peers, growth, growthFactor, maturityFactor, chainFactor, age };
}

/** Name patterns that mark a protocol as something else's product, not a farmable one. */
const NAME_PATTERNS = {
  /** A name ending in a release is a versioned pool of another protocol (DefiLlama's rule). */
  versioned: /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/,
  /** A name that begins with an exchange's name is that exchange's product. */
  exchangeOwned: /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i,
  /** A name carrying wrapped, staked or staking is a wrapped or staked product. */
  wrappedWord: /\b(wrapped|staked|staking)\b/i,
} as const;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories that are wrapped, staked or bridged products of a token that already trades.
 * WBTC, Binance staked ETH and USDT0 are off the watchlist for exactly this reason, and they
 * stay off this board too: ranking one as "pre-token" would price a token that already trades. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Whether a protocol is one the board may rank: pre-token, not a wrapped, staked or bridged
 * product of a token that trades, not an exchange product, and not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (EXCLUDED_CATEGORIES.has(p.category ?? '')) return false;
  if (NAME_PATTERNS.versioned.test(p.name)) return false;
  if (NAME_PATTERNS.exchangeOwned.test(p.name)) return false;
  if (NAME_PATTERNS.wrappedWord.test(p.name)) return false;
  return true;
}

/** The snapshot's protocols, keyed by slug. */
function indexBySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  const lookup = new Map<string, SnapshotProtocol>();
  for (const entry of protocols) lookup.set(entry.slug, entry);
  return lookup;
}

/** A number rounded to four decimals, for the model's own figures. */
const roundTo4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Strongest implied value first; ties break by slug so the order is stable. */
function compareValued(a: { implied: number; p: SnapshotProtocol }, b: { implied: number; p: SnapshotProtocol }): number {
  if (b.implied !== a.implied) return b.implied - a.implied;
  return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { byCategory, global } = comparables(snapshot, model);
  const lookup = indexBySlug(snapshot.protocols);
  const picked = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names is on the board, whatever the model says.
  for (const slug of snapshot.watchlist) {
    const found = lookup.get(slug);
    if (found !== undefined) picked.set(slug, found);
  }
  // The early radar: every other rankable pre-token protocol, at any TVL. A protocol the
  // watchlist leaves out is no worse a subject, and the radar exists to find it early.
  for (const entry of snapshot.protocols) {
    if (!picked.has(entry.slug) && isRankable(entry)) picked.set(entry.slug, entry);
  }

  const valued = [...picked.values()].map((entry) => {
    const priced = impliedValue(entry, snapshot.as_of, byCategory, global, model);
    return { p: entry, ...priced };
  });
  valued.sort(compareValued);
  return valued.map((v, i) => ({
    rank: i + 1, // 1..n in value order
    slug: v.p.slug, // DefiLlama's key
    name: v.p.name, // display name
    category: v.p.category, // DefiLlama category, or null
    chains: v.p.chains, // chains the protocol runs on
    tvl_usd: v.p.tvl_usd, // total value locked, in dollars
    change_7d: v.p.change_7d, // seven-day TVL change in per cent, or null
    mcap_usd: v.p.mcap_usd, // market cap in dollars, or null before a token
    listed_at: v.p.listed_at, // first listing date, or null
    gecko_id: v.p.gecko_id, // CoinGecko id, or null before a token
    symbol: v.p.symbol, // token symbol, or null before a token
    token_status: 'pre-token', // every board row is pre-token by construction
    age_days: v.age, // days listed with no token, or null
    implied_value_usd: v.implied, // the model's implied token value, in dollars
    model: {
      category_ratio: roundTo4(v.ratio), // ratio used for this row's category
      ratio_peers: v.peers, // live peers behind that ratio
      growth_pct: v.growth, // seven-day growth credited, per cent
      growth_multiplier: roundTo4(v.growthFactor), // multiplier from growth
      maturity_multiplier: roundTo4(v.maturityFactor), // multiplier from age with no token
      chain_multiplier: roundTo4(v.chainFactor), // multiplier from chain breadth
      age_days: v.age, // age used for maturity, or null
    },
    farm_steps: farmSteps(v.p, v.age).map(stepText), // the six-step farm plan
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let joined = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (joined.length > 600) joined = `${joined.slice(0, 596)}...`;
  if (joined.length < 20) joined = `${joined} Hold the position and check the protocol's own page.`;
  return joined;
}

/** The first chain a protocol names, or a neutral phrase when it names none. */
function firstChain(p: SnapshotProtocol): string {
  const named = p.chains[0];
  return named === undefined ? 'its main chain' : named;
}

/** Capital bands: how much one farm position needs, from the protocol's own TVL. */
const CAPITAL_BANDS: Array<[number, number]> = [
  [5_000_000_000, 250],
  [1_000_000_000, 150],
  [100_000_000, 100],
];

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  for (const [floor, capital] of CAPITAL_BANDS) {
    if (p.tvl_usd >= floor) return capital;
  }
  return 50;
}

/** Hold windows: how long to hold, from the protocol's age. Younger protocols get a longer qualifying window. */
const HOLD_WINDOWS: Array<[number, number]> = [
  [180, 60],
  [365, 45],
];

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  for (const [under, days] of HOLD_WINDOWS) {
    if (age < under) return days;
  }
  return 30;
}

/** Chains where a transaction costs well under a dollar. */
const CHEAP_GAS_CHAINS = new Set(['solana', 'sui', 'aptos', 'near', 'tron']);

/** Gas on the protocol's first chain, in the words a farmer budgets with. */
function gasFor(chain: string): { perTx: string; weekly: string } {
  const lowered = chain.toLowerCase();
  if (lowered === 'ethereum') return { perTx: 'about $12 of gas per transaction', weekly: 'about $25 of gas a week' };
  if (CHEAP_GAS_CHAINS.has(lowered)) return { perTx: 'under $0.10 of gas per transaction', weekly: 'under $1 of gas a week' };
  return { perTx: 'about $1 of gas per transaction', weekly: 'about $2 of gas a week' };
}

/** One category's first action: when the category matches, this is what the farmer does. */
interface ActionRule {
  matches: (category: string) => boolean;
  write: (name: string, capital: number, chain: string) => string;
}

/** The category's one action, in the words a farmer can follow. First matching rule wins. */
const ACTION_RULES: ActionRule[] = [
  { matches: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'), write: (name, capital, chain) => `Supply $${capital} of USDC to ${name} on ${chain}, then borrow $20 of the same asset against it and repay the loan in the same week.` },
  { matches: (c) => c.includes('dex') || c.includes('leveraged farm'), write: (name, capital, chain) => `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.` },
  { matches: (c) => c.includes('yield aggregator'), write: (name, capital, chain) => `Deposit $${capital} of USDC into ${name}'s top vault on ${chain} and keep the shares.` },
  { matches: (c) => c.includes('yield'), write: (name, capital, chain) => `Deposit $${capital} of USDC into ${name}'s highest-yield vault on ${chain} and keep the shares.` },
  { matches: (c) => c.includes('bridge') || c.includes('cross chain'), write: (name, capital, chain) => `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds once in its app.` },
  { matches: (c) => c.includes('staking') || c.includes('restak'), write: (name, capital, chain) => `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.` },
  { matches: (c) => c.includes('perpetual') || c.includes('derivative'), write: (name, capital, chain) => `Deposit $${capital} of USDC as margin on ${name}, open one small hedge, and close it the same week.` },
  { matches: (c) => c.includes('prediction'), write: (name, capital, chain) => `Fund $${capital} and place one market position on ${name}.` },
  { matches: (c) => c.includes('curator') || c.includes('allocator'), write: (name, capital, chain) => `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.` },
  { matches: (c) => c.includes('stable'), write: (name, capital, chain) => `Mint $${capital} of the stable asset through ${name} on ${chain} and hold it in your wallet.` },
  { matches: (c) => c.includes('rwa'), write: (name, capital, chain) => `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.` },
  { matches: (c) => c.includes('insurance'), write: (name, capital, chain) => `Buy $${capital} of cover from ${name} on ${chain} and keep the policy open.` },
  { matches: (c) => c.includes('basis'), write: (name, capital, chain) => `Deposit $${capital} of USDC into ${name}'s basis vault on ${chain} and keep the position open.` },
  { matches: (c) => c.includes('index'), write: (name, capital, chain) => `Buy $${capital} of ${name}'s index token on ${chain} and hold it.` },
  { matches: (c) => c.includes('privacy'), write: (name, capital, chain) => `Deposit $${capital} through ${name}'s shielded pool on ${chain} and keep the note.` },
];

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const lowered = (p.category ?? '').toLowerCase();
  for (const rule of ACTION_RULES) {
    if (rule.matches(lowered)) return rule.write(p.name, capital, chain);
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open.`;
}

/** One category's weekly action: the phrase the plan repeats every week. */
interface WeeklyRule {
  matches: (category: string) => boolean;
  action: string;
}

/** The category's weekly qualifying action, so the plan repeats instead of going quiet. */
const WEEKLY_RULES: WeeklyRule[] = [
  { matches: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'), action: 'a supply, a borrow or a repayment' },
  { matches: (c) => c.includes('dex') || c.includes('leveraged farm'), action: 'a swap, adding or removing a little liquidity' },
  { matches: (c) => c.includes('yield'), action: 'a deposit, a withdrawal or a claim of the vault rewards' },
  { matches: (c) => c.includes('bridge') || c.includes('cross chain'), action: 'one bridge, in either direction' },
  { matches: (c) => c.includes('staking') || c.includes('restak'), action: 'a stake, a restake or a claim of the staking rewards' },
  { matches: (c) => c.includes('perpetual') || c.includes('derivative'), action: 'opening and closing one small position' },
  { matches: (c) => c.includes('prediction'), action: 'one market position, win or lose' },
  { matches: (c) => c.includes('curator') || c.includes('allocator'), action: 'a deposit into a vault, or moving between two vaults' },
  { matches: (c) => c.includes('stable'), action: 'a mint, a redeem or a transfer of the stable asset' },
  { matches: (c) => c.includes('rwa'), action: 'a mint or a transfer of the yield asset' },
  { matches: (c) => c.includes('insurance'), action: 'a cover purchase or a policy renewal check' },
  { matches: (c) => c.includes('basis'), action: 'a deposit or a withdrawal from the basis vault' },
  { matches: (c) => c.includes('index'), action: 'a buy or a rebalance of the index token' },
  { matches: (c) => c.includes('privacy'), action: 'one shielded deposit or withdrawal' },
];

function weeklyFor(p: SnapshotProtocol): string {
  const lowered = (p.category ?? '').toLowerCase();
  for (const rule of WEEKLY_RULES) {
    if (rule.matches(lowered)) return rule.action;
  }
  return 'a deposit, a swap or a vote';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = firstChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyFor(p);
  const step = (text: string, cost: string, time: string): FarmStep => ({ text, cost, time });
  return [
    step('Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', 'nothing but the wallet', '5 minutes'),
    step(action, `$${capital} of capital and ${gas.perTx}`, '15 minutes to set up'),
    step(`Make one qualifying action each week, such as ${weekly}, so the activity stays regular.`, gas.weekly, '10 minutes a week'),
    step(`Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, `the $${capital} stays in the position`, `${hold} days`),
    step(`Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, 'no fee to check, and never pay to claim', '10 minutes'),
    step('Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes'),
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const trading = snapshot.protocols.filter((entry) => !isPreToken(entry) && entry.category !== 'CEX');
  trading.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);
  return trading.slice(0, LIVE_ROWS).map((entry) => ({
    slug: entry.slug, // DefiLlama's key
    name: entry.name, // display name
    category: entry.category, // DefiLlama category, or null
    chains: entry.chains, // chains the protocol runs on
    tvl_usd: entry.tvl_usd, // total value locked, in dollars
    mcap_usd: entry.mcap_usd, // market cap in dollars
    change_7d: entry.change_7d, // seven-day TVL change in per cent, or null
  }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank, // position in the ranking, 1..n
    slug: row.slug, // DefiLlama's key
    name: row.name, // display name
    category: row.category, // DefiLlama category, or null
    chains: row.chains, // chains the protocol runs on
    tvl_usd: row.tvl_usd, // total value locked, in dollars
    change_7d: row.change_7d, // seven-day TVL change in per cent, or null
    mcap_usd: row.mcap_usd, // market cap in dollars, or null before a token
    listed_at: row.listed_at, // first listing date, or null
    age_days: row.age_days, // days listed with no token, or null
    implied_value_usd: row.implied_value_usd, // the model's implied token value, in dollars
    category_ratio: row.model.category_ratio, // ratio used for this row's category
    ratio_peers: row.model.ratio_peers, // live peers behind that ratio
    growth_multiplier: row.model.growth_multiplier, // multiplier from growth
    maturity_multiplier: row.model.maturity_multiplier, // multiplier from age with no token
    chain_multiplier: row.model.chain_multiplier, // multiplier from chain breadth
    farm_steps: row.farm_steps, // the six-step farm plan
  };
}

/** Categories in name order, for the dashboard's comparables table. */
function compareCategory(a: CategoryComparable, b: CategoryComparable): number {
  return a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const { byCategory, global } = comparables(snapshot, model);
  const sortedComps = [...byCategory.values()].sort(compareCategory);
  const earlyCount = board.filter((row) => !snapshot.watchlist.includes(row.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of, // snapshot date
    source: snapshot.source, // where the snapshot came from
    floor_usd: snapshot.floor_usd, // watchlist TVL floor in dollars
    model, // the constants the board was priced with
    model_version: MODEL_VERSION, // the model's version label
    watchlist_size: snapshot.watchlist.length, // protocols on the watchlist
    board_size: board.length, // rows on the ranked board
    early_size: earlyCount, // board rows off the watchlist
    live_size: live.length, // live-token protocols set aside
    global_ratio: global, // median market-cap-to-TVL ratio across all live peers
    comparables: sortedComps, // one entry per priced category
    watchlist: [...snapshot.watchlist], // slugs the board must cover
    rows: board.map(radarRow), // the ranked board, compact form
    live, // the live-token set, by market cap
  };
  return { board, radar };
}

/** A JSON object, or a SnapshotError naming what it is not. */
function asObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new SnapshotError(`${what} is not an object`);
  return value as Record<string, unknown>;
}

/** A string field, or a SnapshotError with `message`. */
function needString(doc: Record<string, unknown>, key: string, message: string): string {
  const value = doc[key];
  if (typeof value !== 'string') throw new SnapshotError(message);
  return value;
}

/** A finite number field, or null when it is absent or not finite. */
function optionalNumber(doc: Record<string, unknown>, key: string): number | null {
  const value = doc[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A string field, or null when it is absent or not a string. */
function optionalString(doc: Record<string, unknown>, key: string): string | null {
  const value = doc[key];
  return typeof value === 'string' ? value : null;
}

/** One protocol entry out of its raw JSON, refused unless it has a slug, a name and a TVL. */
function parseProtocol(value: unknown, index: number): SnapshotProtocol {
  const entry = asObject(value, `snapshot.json's protocol ${index}`);
  if (typeof entry.slug !== 'string' || typeof entry.name !== 'string' || typeof entry.tvl_usd !== 'number' || !Number.isFinite(entry.tvl_usd)) {
    throw new SnapshotError(`snapshot.json's protocol ${index} lacks a slug, a name or a TVL`);
  }
  return {
    slug: entry.slug, // DefiLlama's key
    name: entry.name, // display name
    category: optionalString(entry, 'category'), // DefiLlama category, or null
    chains: Array.isArray(entry.chains) ? entry.chains.filter((c): c is string => typeof c === 'string') : [], // chains, strings only
    tvl_usd: entry.tvl_usd, // total value locked, in dollars
    change_7d: optionalNumber(entry, 'change_7d'), // seven-day change, or null
    mcap_usd: optionalNumber(entry, 'mcap_usd'), // market cap, or null before a token
    listed_at: optionalString(entry, 'listed_at'), // first listing date, or null
    gecko_id: optionalString(entry, 'gecko_id'), // CoinGecko id, or null
    symbol: optionalString(entry, 'symbol'), // token symbol, or null
  };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  const doc = asObject(raw, 'snapshot.json');
  const asOf = needString(doc, 'as_of', 'snapshot.json has no as_of date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new SnapshotError('snapshot.json has no as_of date');
  const source = needString(doc, 'source', 'snapshot.json has no source');
  const floor = doc.floor_usd;
  if (typeof floor !== 'number' || !Number.isSafeInteger(floor) || floor <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(doc.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(doc.watchlist) || doc.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  return {
    as_of: asOf, // snapshot date
    source, // where the snapshot came from
    floor_usd: floor, // watchlist TVL floor in dollars
    protocols: doc.protocols.map((v, i) => parseProtocol(v, i)), // every protocol, validated
    watchlist: doc.watchlist as string[], // slugs the board must cover
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const checks: Array<() => string | null> = [
    () => {
      const slugs = new Set(board.map((row) => row.slug));
      const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
      if (missing.length === 0) return null;
      return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
    },
    () => {
      const ranks = board.map((row) => row.rank).sort((a, b) => a - b);
      for (let i = 0; i < ranks.length; i++) {
        if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
      }
      return null;
    },
    () => {
      for (let i = 1; i < board.length; i++) {
        if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
      }
      return null;
    },
    () => {
      if (board.length < 2 || board[0]!.implied_value_usd !== board[board.length - 1]!.implied_value_usd) return null;
      return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
    },
    () => {
      for (const row of board) {
        const steps = row.farm_steps;
        if (steps.length < 3 || steps.length > 12) return `${row.slug} has ${steps.length} farm steps`;
        for (const step of steps) {
          if (step.trim().length < 20 || step.trim().length > 600) return `${row.slug} has a farm step of ${step.trim().length} characters`;
        }
        if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `${row.slug} has implied value ${row.implied_value_usd}`;
      }
      return null;
    },
  ];
  for (const check of checks) {
    const issue = check();
    if (issue !== null) return issue;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}
