// Value model and farm plans. Every number comes from the snapshot; no protocol is named here.
export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; mcap_usd: number | null; listed_at: string | null;
  gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[] }

// Categories that wrap or custody another asset: the underlying already trades.
const WRAPPERS = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const VERSIONED = /\s([Vv]\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_NAME = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const PRIOR_WEIGHT = 5; // a category with few trading peers leans on the whole market's ratio

export const hasToken = (p: Protocol): boolean => p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
const isCandidate = (p: Protocol): boolean =>
  !hasToken(p) && !WRAPPERS.has(p.category ?? '') && !VERSIONED.test(p.name) && !WRAPPED_NAME.test(p.name) && !EXCHANGE.test(p.name);

/** The q-th quantile of a sorted list, interpolated. */
function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low]! + ((sorted[Math.min(low + 1, sorted.length - 1)]! - sorted[low]!) * (at - low));
}
const sortedRatios = (ps: Protocol[]): number[] => ps.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);

export interface Multiple { low: number; mid: number; high: number; peers: number; examples: { name: string; ratio: number; mcap: number }[] }

/** Market cap / TVL for one category's trading protocols, shrunk toward the whole market's ratio. */
export function categoryMultiple(category: string | null, trading: Protocol[]): Multiple {
  const all = sortedRatios(trading);
  const peers = trading.filter((p) => p.category === category);
  const own = sortedRatios(peers);
  const blend = (q: number): number => {
    const market = quantile(all, q);
    // Geometric blend: ratios span orders of magnitude, so one extreme peer must not set the price.
    return own.length === 0 ? market : Math.exp((Math.log(quantile(own, q)) * own.length + Math.log(market) * PRIOR_WEIGHT) / (own.length + PRIOR_WEIGHT));
  };
  const examples = [...peers].sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 4)
    .map((p) => ({ name: p.name, ratio: p.mcap_usd! / p.tvl_usd, mcap: p.mcap_usd! }));
  return { low: blend(0.25), mid: blend(0.5), high: blend(0.75), peers: own.length, examples };
}

const daysBetween = (to: string, from: string | null): number | null =>
  from === null ? null : Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));

/** Seven-day growth, clamped to +/-50% and half weighted: one week is a noisy signal. */
export const momentumFactor = (change: number | null): number => 1 + Math.min(50, Math.max(-50, change ?? 0)) / 200;
/** Time running with no token: from 0.6 for a new protocol to 1.0 after three years. */
export const trackFactor = (age: number | null): number => 0.6 + 0.4 * Math.min(age ?? 365, 1095) / 1095;

const GAS: Record<string, number> = { Ethereum: 8, Bitcoin: 4, Solana: 0.1, Base: 0.2, Arbitrum: 0.3, 'OP Mainnet': 0.2, BSC: 0.4, Avalanche: 0.3, Polygon: 0.1, Sui: 0.1, Aptos: 0.1, Hyperliquid: 0.1 };

/** The cheapest chain the protocol runs on, among those with a known typical cost per transaction. */
function cheapestChain(p: Protocol): { chain: string; gas: number } {
  const known = p.chains.filter((c) => c in GAS).sort((a, b) => GAS[a]! - GAS[b]!);
  const chain = known[0] ?? p.chains[0] ?? 'its own network';
  return { chain, gas: GAS[chain] ?? 0.5 };
}

interface Play { asset: string; enter: string; weekly: string; risk: string; exit: string }
const play = (asset: string, enter: string, weekly: string, risk: string, exit: string): Play => ({ asset, enter, weekly, risk, exit });
/** What farming means in each category: {name}, {chain} and {cap} are filled per protocol. */
const PLAYS: [RegExp, Play][] = [
  [/Lending|Collateral/, play('USDC', 'Supply ${cap} of USDC on {name} ({chain}), then borrow at most 30% of it against the deposit', 'Repay part of the loan and borrow it again once, so both supply and borrow history grow', 'liquidation: keep the health factor above 2 and never loop', 'repay the loan first, then withdraw the supply')],
  [/CDP|Stable/, play('collateral', 'Lock ${cap} of collateral on {name} ({chain}), mint no more than 40% of it, and hold the minted asset in its savings pool', 'Check the collateral ratio, then add or repay a small amount', 'liquidation or a depeg: stay under 40% minted', 'repay the minted asset, then unlock the collateral')],
  [/Risk Curators|Allocator|Yield|Basis|CeDeFi/, play('USDC', 'Deposit ${cap} of USDC into one {name} vault on {chain}; pick the vault with the longest history, not the highest rate', 'Add a small top-up and note the vault share price', 'a bad market inside the vault: read its holdings and withdrawal queue before depositing', 'request the withdrawal early, as vaults may queue it for days')],
  [/Dex|Liquidity/, play('a token pair', 'Add ${cap} of liquidity on {name} ({chain}) in a stable or closely correlated pair', 'Make one swap on the same venue and check that the position is still in range', 'impermanent loss: prefer correlated pairs', 'remove the liquidity and revoke the token approvals')],
  [/Derivatives|Perp|Options|Synthetics/, play('USDC margin', 'Deposit ${cap} of USDC margin on {name} ({chain}) and open a position at 2x or less, hedged on another venue', 'Close and reopen the hedged position once to record volume', 'funding costs and liquidation: keep leverage at 2x or less', 'close both legs together, then withdraw the margin')],
  [/RWA/, play('USDC', 'Check eligibility and any KYC on {name}, then mint or deposit ${cap} of its on-chain asset on {chain}', 'Hold, and record the accrued yield', 'issuer and redemption risk: read the redemption terms before minting', 'redeem through the issuer, allowing for its notice period')],
  [/Insurance/, play('USDC', 'Buy a small cover, or deposit ${cap} into an underwriting pool on {name} ({chain})', 'Renew or adjust the cover and vote if a claim is open', 'underwriting capital pays claims: only stake what you can lose', 'unstake after the lock period ends')],
  [/Restaking|Staking/, play('the staking asset', 'Stake ${cap} of the supported asset through {name} on {chain} and keep the receipt', 'Claim nothing early; delegate or vote once if the app offers it', 'slashing and unbonding delay: check both before staking', 'start unbonding two weeks before you need the funds')],
  [/Chain|Payments/, play('the native asset', 'Fund a wallet with ${cap} on {name} and use two of its largest apps (on a payments network, open a channel or make small payments)', 'Make two transactions on different apps', 'young infrastructure and bridge risk: move only what you need', 'bridge or close channels back to your main wallet')],
];
const FALLBACK = play('USDC', 'Deposit ${cap} into {name} on {chain} through the app linked from its official site', 'Use one core feature of the app', 'smart contract risk: check for a published audit first', 'withdraw and revoke the token approvals');

const hours = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${minutes / 60} h`);

export interface Plan { capital: number; days: number; cost: number; minutesWeek: number; chain: string; effort: string; steps: string[] }

/** Six concrete steps, each with what it costs and how long it takes. */
export function farmPlan(p: Protocol, age: number | null): Plan {
  const { chain, gas } = cheapestChain(p);
  const chosen = PLAYS.find(([re]) => re.test(p.category ?? ''))?.[1] ?? FALLBACK;
  const capital = p.tvl_usd >= 1e9 ? 1000 : p.tvl_usd >= 2e8 ? 500 : p.tvl_usd >= 5e7 ? 300 : 150;
  const days = age === null || age < 180 ? 90 : age < 540 ? 60 : 45;
  const weeks = Math.round(days / 7);
  const cost = Math.round(gas * (weeks + 4) + 1);
  const minutesWeek = /Dex|Derivatives|Lending|CDP/.test(p.category ?? '') ? 15 : 8;
  const fill = (s: string): string => s.replace('{name}', p.name).replace('{chain}', chain).replace('{cap}', String(capital));
  const gasText = `about $${gas} a transaction`;
  const steps = [
    `Open ${p.name} from the link on its DefiLlama page, read its docs and any audit, and use a new wallet holding only this farm's funds. Cost: $0. Time: ${hours(30)}.`,
    `${fill(chosen.enter)}. Cost: $${capital} of ${chosen.asset} plus ${gasText}. Time: ${hours(20)}.`,
    `${chosen.weekly}. Do it on a different day each week for ${weeks} weeks. Cost: ${gasText}. Time: ${minutesWeek} min a week.`,
    `Join the official points, referral or season programme if one is published, and screenshot your balance monthly. Never pay or sign to "claim" from a message. Cost: $0. Time: 10 min a month.`,
    `Main risk here is ${chosen.risk}. Set a stop: leave if TVL falls 30% from today's $${Math.round(p.tvl_usd / 1e6)}M. Cost: $0. Time: 5 min a week.`,
    `After ${days} days, or once a token is announced and its snapshot has passed, ${chosen.exit}. Cost: ${gasText}. Time: ${hours(20)}.`,
  ];
  const effort = minutesWeek > 10 ? 'Active' : 'Passive';
  return { capital, days, cost, minutesWeek, chain, effort, steps };
}

export interface BoardRow {
  rank: number; slug: string; name: string; category: string; chains: string[]; tvl_usd: number; change_7d: number | null;
  age_days: number | null; watch: boolean; implied_value_usd: number; low_usd: number; high_usd: number;
  multiple: number; momentum: number; track: number; plan: Plan; farm_steps: string[];
}

export function buildRadar(snapshot: Snapshot) {
  const trading = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
  const watch = new Set(snapshot.watchlist);
  const multiples: Record<string, Multiple> = {};
  const board: BoardRow[] = snapshot.protocols.filter((p) => watch.has(p.slug) || isCandidate(p)).map((p) => {
    const category = p.category ?? 'Other';
    const m = (multiples[category] ??= categoryMultiple(p.category, trading));
    const age = daysBetween(snapshot.as_of, p.listed_at);
    const momentum = momentumFactor(p.change_7d);
    const track = trackFactor(age);
    const value = (ratio: number): number => Math.max(1, Math.round(p.tvl_usd * ratio * momentum * track));
    const plan = farmPlan(p, age);
    return {
      rank: 0, slug: p.slug, name: p.name, category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d,
      age_days: age, watch: watch.has(p.slug), implied_value_usd: value(m.mid), low_usd: value(m.low), high_usd: value(m.high),
      multiple: m.mid, momentum, track, plan, farm_steps: plan.steps,
    };
  });
  board.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  board.forEach((row, i) => (row.rank = i + 1));
  const live = [...trading].sort((a, b) => b.mcap_usd! - a.mcap_usd!).slice(0, 80)
    .map((p) => ({ name: p.name, category: p.category ?? 'Other', symbol: p.symbol, tvl: p.tvl_usd, mcap: p.mcap_usd!, ratio: p.mcap_usd! / p.tvl_usd }));
  const data = {
    as_of: snapshot.as_of, floor: snapshot.floor_usd, total: snapshot.protocols.length, trading: trading.length,
    multiples, live, rows: board.map(({ farm_steps, ...row }) => row),
  };
  return { board, data };
}
