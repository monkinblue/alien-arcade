import type { BtcOracleDataState, BtcStationId } from './types';

export type IntelTone = 'bull' | 'neutral' | 'caution' | 'bear';

export type BtcIntelPanelId =
  // Tab 1: Command Center
  | 't1_composite'
  | 't1_scope'
  | 't1_pillars'
  // Tab 2: Risk & Volatility
  | 't2_cowen_risk'
  | 't2_sharpe_flags'
  | 't2_rainbow'
  | 't2_funding'
  | 't2_oi_mcap'
  | 't2_skew25d'
  | 't2_iv_term'
  // Tab 3: Blockchain & Supply Absorption
  | 't3_sth_scope'
  | 't3_mvrv'
  | 't3_lth_net'
  | 't3_hash_ribbons'
  | 't3_etf_flows'
  | 't3_coinbase_prem'
  | 't3_stablecoins'
  // Tab 4: Macro Plumbing
  | 't4_net_liq'
  | 't4_g3_yoy'
  | 't4_tips_usd'
  | 't4_bank_reserves'
  | 't4_sofr_iorb'
  // Tab 5: Cross-Asset Regimes & Risk Contagion
  | 't5_hy_oas'
  | 't5_fx_carry'
  | 't5_btc_xau'
  | 't5_btc_ndx'
  | 't5_corr_matrix';

export interface IntelKeyLevel {
  range: string;
  label: string;
  tone: IntelTone;
  meaning: string;
}

export interface LiveIntelVerdict {
  badge: string;
  tone: IntelTone;
  readingNow: string;
  bullishFlip: string;
  /** Optional 0-based index into PanelIntelSpec.keyLevels currently active */
  activeLevelIndex?: number;
}

export interface PanelIntelSpec {
  id: BtcIntelPanelId;
  tab: BtcStationId;
  shortLabel: string;
  title: string;
  nickname: string;
  whatItIs: string;
  whyItMatters: string;
  keyLevels: readonly IntelKeyLevel[];
  getLiveVerdict(state: BtcOracleDataState): LiveIntelVerdict;
}

export interface TabLiveStory {
  tab: BtcStationId;
  tabTitle: string;
  subtitle: string;
  headlineTone: IntelTone;
  headlineBadge: string;
  storyNow: string;
  allClearChecklist: readonly string[];
  panelIds: readonly BtcIntelPanelId[];
}

// =============================================================================
// SAFE FORMATTERS (ZERO NaN / UNDEFINED GUARANTEED)
// =============================================================================

function okNum(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function fmtUsd(v: number | null | undefined): string {
  if (!okNum(v) || v <= 0) return '--';
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `$${Math.round(v).toLocaleString('en-US')}`;
  return `$${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}`;
}

function fmtBillions(b: number | null | undefined, signed = false): string {
  if (!okNum(b)) return '--';
  const sign = signed && b > 0 ? '+' : b < 0 ? '-' : '';
  const abs = Math.abs(b);
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(2)}T`;
  if (abs >= 10) return `${sign}$${Math.round(abs).toLocaleString('en-US')}B`;
  return `${sign}$${abs.toFixed(2)}B`;
}

function fmtPct(v: number | null | undefined, digits = 1, signed = true): string {
  if (!okNum(v)) return '--';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

function fmtBps(v: number | null | undefined, digits = 0, signed = false): string {
  if (!okNum(v)) return '--';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)} bps`;
}

function fmtBtc(v: number | null | undefined, signed = false): string {
  if (!okNum(v)) return '--';
  const sign = signed && v > 0 ? '+' : v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}K BTC`;
  return `${sign}${Math.round(abs).toLocaleString('en-US')} BTC`;
}

function toneFromStance(stance: 'BULLISH' | 'NEUTRAL' | 'BEARISH'): IntelTone {
  return stance === 'BULLISH' ? 'bull' : stance === 'BEARISH' ? 'bear' : 'neutral';
}

// =============================================================================
// ALL 27 PANEL INTEL SPECIFICATIONS (TABS 1 - 5)
// =============================================================================

const ALL_PANELS: readonly PanelIntelSpec[] = [
  // ---------------------------------------------------------------------------
  // TAB 1: COMMAND CENTER
  // ---------------------------------------------------------------------------
  {
    id: 't1_composite',
    tab: 'COMMAND',
    shortLabel: 'REGIME',
    title: 'COMPOSITE REGIME SCORE',
    nickname: 'THE BIG-PICTURE WEATHER REPORT',
    whatItIs:
      'A single 0-to-100 market health score blending four pillars: Macro Liquidity (30%), Cross-Asset Stress (25%), On-Chain & ETF Flows (25%), and Derivatives Positioning (20%).',
    whyItMatters:
      'Instead of guessing from one noisy chart, this dial tells you if the broad wind is at Bitcoin\'s back or blowing straight in its face.',
    keyLevels: [
      { range: '72 - 100', label: 'RISK-ON EXPANSION', tone: 'bull', meaning: 'Liquidity, flows, and credit all support strong uptrends.' },
      { range: '60 - 71', label: 'CONSTRUCTIVE', tone: 'bull', meaning: 'Healthy tailwinds; pullbacks tend to find buyers.' },
      { range: '41 - 59', label: 'NEUTRAL / CHOP', tone: 'neutral', meaning: 'Mixed signals across pillars; expect sideways range.' },
      { range: '29 - 40', label: 'DEFENSIVE STRESS', tone: 'caution', meaning: 'Liquidity or credit headwinds outweigh positive signals.' },
      { range: '0 - 28', label: 'SYSTEMIC RISK-OFF', tone: 'bear', meaning: 'Broad financial stress; protect capital and wait for stabilization.' },
    ],
    getLiveVerdict(state) {
      const r = state.regime;
      const bullCount = r.pillars.filter((p) => p.stance === 'BULLISH').length;
      const bearCount = r.pillars.filter((p) => p.stance === 'BEARISH').length;
      const idx = r.score >= 72 ? 0 : r.score >= 60 ? 1 : r.score > 40 ? 2 : r.score > 28 ? 3 : 4;
      const tone: IntelTone = r.score >= 60 ? 'bull' : r.score > 40 ? 'neutral' : r.score > 28 ? 'caution' : 'bear';
      return {
        badge: `${Math.round(r.score)}/100 · ${r.stance}`,
        tone,
        readingNow: `The overall weather score is ${r.score.toFixed(1)}/100 (${r.regimeLabel}) with ${bullCount} bullish and ${bearCount} bearish pillars.`,
        bullishFlip:
          'Watch for the score to climb back above 60/100 as credit stress cools and ETF or macro liquidity turns positive.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't1_scope',
    tab: 'COMMAND',
    shortLabel: 'PRICE SCOPE',
    title: 'BTC REGIME PRICE SCOPE',
    nickname: 'PRICE VS. LONG-TERM GRAVITY',
    whatItIs:
      'Bitcoin\'s daily price chart overlaid with its long-term growth rainbow, the 200-Day Average (trend line), the 200-Week Average (cycle floor), and the Bull Market Support Band.',
    whyItMatters:
      'Price alone can be misleading. Comparing today\'s price against multi-month and multi-year averages shows whether Bitcoin is stretched high or sitting near historical value.',
    keyLevels: [
      { range: 'ABOVE BMSB', label: 'BULL TREND', tone: 'bull', meaning: 'Price above 20W/21W support band favors trend continuation.' },
      { range: 'AT 200D SMA', label: 'TREND BATTLE', tone: 'neutral', meaning: 'Long-term bull vs. bear dividing line watched by institutions.' },
      { range: 'NEAR 200W MA', label: 'DEEP VALUE FLOOR', tone: 'bull', meaning: 'Historically marks generational accumulation zones.' },
      { range: 'UPPER RAINBOW', label: 'OVERHEATED', tone: 'bear', meaning: 'Price far above long-term trend; rising crash risk.' },
    ],
    getLiveVerdict(state) {
      const price = state.spot.price;
      const bmsb = state.metrics.bmsb;
      const wma200 = state.metrics.wma200;
      const aboveBmsb = bmsb.status === 'ABOVE_SUPPORT';
      const nearFloor = wma200.multiple <= 1.15;
      const tone: IntelTone = aboveBmsb ? 'bull' : nearFloor ? 'caution' : 'bear';
      const activeLevelIndex = aboveBmsb ? 0 : nearFloor ? 2 : 1;
      return {
        badge: aboveBmsb ? 'ABOVE SUPPORT' : nearFloor ? 'DEEP VALUE ZONE' : 'BELOW SUPPORT',
        tone,
        readingNow: `Bitcoin is at ${fmtUsd(price)} (${fmtPct(state.spot.change7dPct)} 7D), trading ${fmtPct(bmsb.distancePct)} vs. its Bull Market Support Band and ${wma200.multiple.toFixed(2)}x its 200-Week average (${fmtUsd(wma200.value)}).`,
        bullishFlip:
          bmsb.bandHigh
            ? `Reclaiming and holding above the Bull Market Support Band (~${fmtUsd(bmsb.bandHigh)}) confirms buyers have regained trend control.`
            : 'Holding above the 200-Day moving average restores a bullish uptrend.',
        activeLevelIndex,
      };
    },
  },
  {
    id: 't1_pillars',
    tab: 'COMMAND',
    shortLabel: '4 PILLARS',
    title: '4 INSTITUTIONAL PILLARS',
    nickname: 'THE FOUR ENGINES OF BITCOIN',
    whatItIs:
      'Live status cards summarizing each of the four analytical tabs: Macro Plumbing, Cross-Asset Stress, On-Chain & Flows, and Derivatives. Click any card to inspect that tab.',
    whyItMatters:
      'Bitcoin rallies are strongest when multiple engines agree. When one engine flashes bullish while three flash bearish, bounces are often short-lived until the other engines turn.',
    keyLevels: [
      { range: '60 - 100', label: 'BULLISH ENGINE', tone: 'bull', meaning: 'Active tailwind supporting higher prices.' },
      { range: '41 - 59', label: 'NEUTRAL ENGINE', tone: 'neutral', meaning: 'Balanced conditions; waiting for a catalyst.' },
      { range: '0 - 40', label: 'BEARISH ENGINE', tone: 'bear', meaning: 'Headwind or stress warning that caps rallies.' },
    ],
    getLiveVerdict(state) {
      const pillars = state.regime.pillars;
      const strongest = [...pillars].sort((a, b) => b.score - a.score)[0];
      const weakest = [...pillars].sort((a, b) => a.score - b.score)[0];
      const activeAlerts = state.regime.alerts.filter((a) => a.active);
      return {
        badge: `${activeAlerts.length} ACTIVE FLAG${activeAlerts.length === 1 ? '' : 'S'}`,
        tone: toneFromStance(state.regime.stance),
        readingNow: `Strongest pillar: ${strongest.shortLabel} (${Math.round(strongest.score)}/100 · ${strongest.headlineTrigger}). Weakest: ${weakest.shortLabel} (${Math.round(weakest.score)}/100 · ${weakest.headlineTrigger}).`,
        bullishFlip:
          'A durable trend shift usually starts with Derivatives washing out first, followed by On-Chain Flows and Macro Liquidity turning above 60.',
        activeLevelIndex: state.regime.score >= 60 ? 0 : state.regime.score > 40 ? 1 : 2,
      };
    },
  },

  // ---------------------------------------------------------------------------
  // TAB 2: RISK & VOLATILITY CENTER
  // ---------------------------------------------------------------------------
  {
    id: 't2_cowen_risk',
    tab: 'RISK',
    shortLabel: 'COWEN RISK',
    title: 'COWEN LOG RISK METRIC',
    nickname: 'THE CYCLE THERMOMETER (0 TO 1)',
    whatItIs:
      'A 0.00-to-1.00 valuation gauge combining Bitcoin\'s position in its long-term growth curve with the 200-Day average, 200-Week average, and miner revenue (Puell Multiple).',
    whyItMatters:
      'Lower scores mean historically favorable long-term buying odds with lower downside; high scores above 0.75 have historically signaled late-stage euphoria where taking profits pays off.',
    keyLevels: [
      { range: '0.00 - 0.20', label: 'DEEP VALUE', tone: 'bull', meaning: 'Rare bear-market bottom territory; highest long-term reward/risk.' },
      { range: '0.20 - 0.40', label: 'ACCUMULATE', tone: 'bull', meaning: 'Discounted zone where disciplined dollar-cost averaging excels.' },
      { range: '0.40 - 0.65', label: 'EQUILIBRIUM / EXPAND', tone: 'neutral', meaning: 'Mid-cycle healthy growth; hold core trend.' },
      { range: '0.65 - 0.75', label: 'HEATING UP', tone: 'caution', meaning: 'Momentum is strong, but late buyers face sharper pullbacks.' },
      { range: '0.75 - 1.00', label: 'EUPHORIA / BUBBLE', tone: 'bear', meaning: 'Historically dangerous blow-off zone; tighten risk.' },
    ],
    getLiveVerdict(state) {
      const risk = state.metrics.risk;
      const idx = risk.score < 0.2 ? 0 : risk.score < 0.4 ? 1 : risk.score < 0.65 ? 2 : risk.score < 0.75 ? 3 : 4;
      const tone: IntelTone = risk.score < 0.4 ? 'bull' : risk.score < 0.65 ? 'neutral' : risk.score < 0.75 ? 'caution' : 'bear';
      return {
        badge: `${risk.score.toFixed(3)} · ${risk.zone}`,
        tone,
        readingNow: `Risk reads ${risk.score.toFixed(3)} (${risk.zone}), with spot at ${(risk.fairValueRatio * 100).toFixed(0)}% of the long-term fair value model (${fmtUsd(risk.logFairValue)}).`,
        bullishFlip:
          risk.score < 0.4
            ? 'Long-term valuation is already deeply discounted — watch for 7-day risk momentum to turn upward as buyers step in.'
            : 'Cool-offs back toward the 0.30-0.45 band reset overheated conditions for healthier rallies.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't2_sharpe_flags',
    tab: 'RISK',
    shortLabel: 'SHARPE & FLAGS',
    title: 'ROLLING SHARPE & LEVERAGE FLAGS',
    nickname: 'REWARD PER UNIT OF RISK + LEVERAGE ALARMS',
    whatItIs:
      'The Sharpe Ratio measures whether Bitcoin\'s return over the last 90 days and 1 year beats safe Treasury bills after accounting for price swings. The flag lamps detect leverage extremes.',
    whyItMatters:
      'High Sharpe means smooth, rewarding gains; negative Sharpe means investors suffered heavy volatility for losses — often right near major exhaustion bottoms when Flush Buy lights up.',
    keyLevels: [
      { range: 'SHARPE > +1.0', label: 'STRONG RISK-ADJ', tone: 'bull', meaning: 'Price gains are cleanly compensating investors for volatility.' },
      { range: '0.0 TO +1.0', label: 'MODEST', tone: 'neutral', meaning: 'Positive trend, though bumpy relative to safe yields.' },
      { range: 'SHARPE < 0.0', label: 'DRAWDOWN PAIN', tone: 'bear', meaning: 'Recent returns trail cash; typical during corrections.' },
      { range: 'FLUSH BUY ON', label: 'CONTRARIAN RESET', tone: 'bull', meaning: 'Leveraged panic or option fear spike often marks local lows.' },
    ],
    getLiveVerdict(state) {
      const v = state.metrics.volatility;
      const d = state.derivatives;
      const tone: IntelTone = d.crowdedLeverageFlag
        ? 'bear'
        : d.capitulationFlushFlag
          ? 'bull'
          : v.sharpe90d >= 1
            ? 'bull'
            : v.sharpe90d < 0
              ? 'caution'
              : 'neutral';
      const flagText = d.crowdedLeverageFlag
        ? 'CROWDED LEVERAGE ALARM ACTIVE.'
        : d.capitulationFlushFlag
          ? `CAPITULATION / FLUSH BUY ACTIVE (${d.capitulationReason ?? 'STRESS RESET'}).`
          : 'No leverage extreme flag active.';
      return {
        badge: `90D SHARPE ${v.sharpe90d >= 0 ? '+' : ''}${v.sharpe90d.toFixed(2)}`,
        tone,
        readingNow: `90D Sharpe is ${v.sharpe90d.toFixed(2)} (1Y: ${v.sharpe1y.toFixed(2)}) with ${v.vol30dPct.toFixed(0)}% annualized volatility. ${flagText}`,
        bullishFlip:
          'When Sharpe stops falling and crosses back above 0.0 after a Flush Buy signal, institutional momentum funds typically re-enter.',
        activeLevelIndex: d.capitulationFlushFlag ? 3 : v.sharpe90d >= 1 ? 0 : v.sharpe90d >= 0 ? 1 : 2,
      };
    },
  },
  {
    id: 't2_rainbow',
    tab: 'RISK',
    shortLabel: 'RAINBOW',
    title: 'COWEN LOG REGRESSION RAINBOW',
    nickname: 'BITCOIN\'S LONG-TERM GROWTH CORRIDOR',
    whatItIs:
      'Seven curved bands fitted statistically to Bitcoin\'s full price history since 2010, accounting for slower percentage gains as the asset matures into a multi-trillion-dollar market.',
    whyItMatters:
      'Zooming out on a logarithmic scale stops you from panicking during normal dips or chasing near the red top band. Cool cyan/green bands represent value; amber/red bands mean euphoria.',
    keyLevels: [
      { range: 'BANDS 0 - 1', label: 'CYAN FLOOR', tone: 'bull', meaning: 'Deep undervaluation near historical cycle bottoms.' },
      { range: 'BANDS 2 - 3', label: 'GREEN FAIR VALUE', tone: 'bull', meaning: 'Healthy core growth trajectory around statistical fair value.' },
      { range: 'BAND 4', label: 'AMBER EXPANSION', tone: 'caution', meaning: 'Strong bull-market markup above fair value.' },
      { range: 'BANDS 5 - 6', label: 'RED BUBBLE PEAK', tone: 'bear', meaning: 'Extreme speculative overshoot; high risk of 50%+ pullback.' },
    ],
    getLiveVerdict(state) {
      const r = state.metrics.risk;
      const lb = r.logBandScore;
      const idx = lb < 0.25 ? 0 : lb < 0.55 ? 1 : lb < 0.78 ? 2 : 3;
      const tone: IntelTone = idx <= 1 ? 'bull' : idx === 2 ? 'caution' : 'bear';
      return {
        badge: `FAIR VALUE ${fmtUsd(r.logFairValue)}`,
        tone,
        readingNow: `Spot (${fmtUsd(state.spot.price)}) sits in the ${(lb * 100).toFixed(0)}th percentile of the rainbow corridor — ${r.fairValueRatio < 1 ? `${((1 - r.fairValueRatio) * 100).toFixed(0)}% below` : `${((r.fairValueRatio - 1) * 100).toFixed(0)}% above`} fair value.`,
        bullishFlip:
          'Holding above the lower cyan floor band and curling higher toward fair value historically launches multi-quarter expansions.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't2_funding',
    tab: 'RISK',
    shortLabel: 'FUNDING',
    title: 'OI-WEIGHTED PERP FUNDING RATE',
    nickname: 'THE CROWDED-BET METER',
    whatItIs:
      'The annualized fee traders pay every 1-8 hours to hold leveraged futures bets across 5 major exchanges (Hyperliquid, Gate, Bitget, OKX, Deribit), weighted by Open Interest.',
    whyItMatters:
      'When everyone piles into leveraged long bets, funding spikes above +25%/yr and even a tiny dip triggers cascading liquidations. Negative funding means bears are crowded, fueling short squeezes.',
    keyLevels: [
      { range: '< 0% ANN', label: 'SHORTS PAYING', tone: 'bull', meaning: 'Traders are heavily bearish; ripe for contrarian short squeezes.' },
      { range: '0% TO +15%', label: 'HEALTHY BASELINE', tone: 'bull', meaning: 'Balanced leverage; spot buyers can push price up cleanly.' },
      { range: '+15% TO +25%', label: 'GETTING FROTHY', tone: 'caution', meaning: 'Bullish leverage building; watch for shakeouts.' },
      { range: '> +25% ANN', label: 'CROWDED LEVERAGE', tone: 'bear', meaning: 'Red alert! Overleveraged longs vulnerable to sharp flush.' },
    ],
    getLiveVerdict(state) {
      const d = state.derivatives;
      if (!d.isLive) {
        return {
          badge: 'SYNCING VENUES',
          tone: 'neutral',
          readingNow: 'Connecting to 5 live perpetual futures exchanges to compute OI-weighted funding.',
          bullishFlip: 'Healthy rallies run best when funding stays calmly between 0% and +15% annualized.',
        };
      }
      const f = d.oiWeightedFundingAnnPct;
      const idx = f < 0 ? 0 : f <= 15 ? 1 : f <= 25 ? 2 : 3;
      const tone: IntelTone = f > 25 ? 'bear' : f > 15 ? 'caution' : 'bull';
      return {
        badge: `${fmtPct(f, 1)} ANN (${d.venues.length} VENUES)`,
        tone,
        readingNow: `Leveraged traders are paying ${fmtPct(f, 1)} annualized across ${d.venues.length} exchanges. ${f > 25 ? 'Longs are dangerously crowded.' : f < 0 ? 'Shorts are paying longs — bearish positioning is crowded.' : 'Leverage cost is calm and not overheated.'}`,
        bullishFlip:
          'A flush into negative funding followed by a calm reset back into +2% to +12% is the cleanest launchpad for rallies.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't2_oi_mcap',
    tab: 'RISK',
    shortLabel: 'OI / MCAP',
    title: 'AGGREGATED OI / BTC MCAP',
    nickname: 'HOW MUCH BORROWED MONEY IS IN THE ROOM',
    whatItIs:
      'Total dollar value of active Bitcoin futures contracts (Open Interest) across a 5-venue CORS-accessible subset (Hyperliquid, Gate, Bitget, OKX, Deribit — excluding US geo-blocked Binance & Bybit), divided by Bitcoin\'s Market Cap, plus 7D/30D wipeout tracking.',
    whyItMatters:
      'Rising Open Interest with high funding acts like dry firewood — any spark causes a liquidation cascade. A sudden >=15% OI wipeout clears weak leverage and resets the market.',
    keyLevels: [
      { range: 'OI DROP >= 15%', label: 'LEVERAGE FLUSH', tone: 'bull', meaning: 'Forced liquidations cleared excess debt; cleaner upside.' },
      { range: '< 1.0% MCAP', label: 'LIGHT LEVERAGE', tone: 'bull', meaning: 'Spot-driven market with lower liquidation fragility.' },
      { range: '1.0% - 1.5%', label: 'NORMAL SPECULATION', tone: 'neutral', meaning: 'Active institutional hedging and futures participation.' },
      { range: 'RISING + >25% FUND', label: 'FRAGILE CROWDING', tone: 'bear', meaning: 'High risk of a violent long squeeze.' },
    ],
    getLiveVerdict(state) {
      const d = state.derivatives;
      if (!d.isLive) {
        return {
          badge: 'SYNCING OI',
          tone: 'neutral',
          readingNow: 'Aggregating live Open Interest across the 5-venue perpetual futures subset.',
          bullishFlip: 'A >=15% leverage wipeout with negative funding clears weak hands for healthier climbs.',
        };
      }
      const wipeout =
        (okNum(d.oiDrawdown30dPct) && d.oiDrawdown30dPct <= -15) ||
        (okNum(d.oiChange7dPct) && d.oiChange7dPct <= -15);
      const tone: IntelTone = d.crowdedLeverageFlag ? 'bear' : wipeout ? 'bull' : 'neutral';
      const idx = d.crowdedLeverageFlag ? 3 : wipeout ? 0 : d.oiToMcapPct < 1.0 ? 1 : 2;
      const venueCount = d.venues.length || 5;
      return {
        badge: `${fmtBillions(d.aggregatedOiUsd / 1e9)} (${venueCount}-VENUE) · ${d.oiToMcapPct.toFixed(2)}% MCAP`,
        tone,
        readingNow: `Our ${venueCount}-venue CORS subset (excluding geo-blocked Binance/Bybit) tracks ${fmtBillions(d.aggregatedOiUsd / 1e9)} of active futures (${d.oiToMcapPct.toFixed(2)}% of BTC market cap), down ${okNum(d.oiDrawdown30dPct) ? `${Math.abs(d.oiDrawdown30dPct).toFixed(1)}%` : '--'} from its 30-day peak.`,
        bullishFlip:
          wipeout
            ? 'Excess leverage has already been flushed out — spot buying now has much less liquidation overhang.'
            : 'Watch for Open Interest to rebuild gradually with low funding, signaling healthy institutional demand.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't2_skew25d',
    tab: 'RISK',
    shortLabel: '25D SKEW',
    title: 'DERIBIT 25-DELTA PUT-CALL SKEW',
    nickname: 'CRASH INSURANCE VS. FOMO LOTTERY TICKETS',
    whatItIs:
      'Measures how much more expensive downside crash-protection options (25-Delta Puts) are compared to upside breakout bets (25-Delta Calls) on Deribit for a 30-day horizon.',
    whyItMatters:
      'Options desks price real institutional fear. Huge positive skew means traders are paying steep premiums for crash insurance (often near fear bottoms); negative skew means euphoric upside chasing.',
    keyLevels: [
      { range: '> +10 VOL PTS', label: 'HEAVY FEAR HEDGING', tone: 'bull', meaning: 'Institutions are paying up for crash protection; contrarian floor zone.' },
      { range: '+2 TO +10', label: 'CAUTIOUS', tone: 'neutral', meaning: 'Normal mild preference for downside protection.' },
      { range: '-5 TO +2', label: 'BALANCED', tone: 'neutral', meaning: 'Even demand for upside calls and downside puts.' },
      { range: '< -5 VOL PTS', label: 'CALL FOMO / GREED', tone: 'bear', meaning: 'Traders chasing upside calls aggressively; elevated pullback risk.' },
    ],
    getLiveVerdict(state) {
      const skew = state.derivatives.deribitSkew25d;
      if (!okNum(skew)) {
        return {
          badge: 'SYNCING DERIBIT',
          tone: 'neutral',
          readingNow: 'Computing Black-76 option deltas across Deribit\'s live BTC options book.',
          bullishFlip: 'Extreme put fear (> +10) that starts cooling off often signals panic selling is exhausted.',
        };
      }
      const idx = skew > 10 ? 0 : skew >= 2 ? 1 : skew >= -5 ? 2 : 3;
      const tone: IntelTone = skew > 10 ? 'bull' : skew < -5 ? 'bear' : 'neutral';
      return {
        badge: `${skew >= 0 ? '+' : ''}${skew.toFixed(1)} VOL PTS`,
        tone,
        readingNow: `30-day downside puts cost ${skew >= 0 ? `${skew.toFixed(1)} vol pts MORE` : `${Math.abs(skew).toFixed(1)} vol pts LESS`} than upside calls (${state.derivatives.optionsParsedCount} options priced). ${skew > 10 ? 'Fear hedging is heavily elevated.' : skew < -5 ? 'Upside call FOMO is elevated.' : 'Options sentiment is balanced.'}`,
        bullishFlip:
          skew > 10
            ? 'Watch for skew to ease back down from extreme fear levels as hedges get unwound and spot stabilizes.'
            : 'Balanced skew near 0 to +5 supports steady, sustainable upside.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't2_iv_term',
    tab: 'RISK',
    shortLabel: 'IV TERM',
    title: 'DERIBIT IV TERM STRUCTURE (7D - 30D)',
    nickname: 'PANIC THIS WEEK VS. NEXT MONTH',
    whatItIs:
      'Compares how big a price swing options traders expect over the next 7 days versus the next 30 days (Implied Volatility). Normally 30-day risk is higher than 7-day risk.',
    whyItMatters:
      'When 7-day Implied Volatility spikes ABOVE 30-day IV ("Backwardation"), traders are bracing for immediate panic right now — historically one of the strongest contrarian flush-bottom signals.',
    keyLevels: [
      { range: '> +2.0 PTS', label: 'ACUTE BACKWARDATION', tone: 'bull', meaning: 'Immediate panic spike! Historically aligns with capitulation lows.' },
      { range: '0.0 TO +2.0', label: 'MILD BACKWARDATION', tone: 'caution', meaning: 'Short-term event stress or nervous hedging this week.' },
      { range: '-6.0 TO 0.0', label: 'NORMAL CONTANGO', tone: 'neutral', meaning: 'Calm market structure; 30-day uncertainty exceeds 7-day.' },
      { range: '< -6.0 PTS', label: 'COMPLACENT CALM', tone: 'neutral', meaning: 'Very quiet near-term pricing; watch for sudden volatility expansion.' },
    ],
    getLiveVerdict(state) {
      const d = state.derivatives;
      if (!okNum(d.ivTermSpreadPct) || !okNum(d.deribitIv7d) || !okNum(d.deribitIv30d)) {
        return {
          badge: 'SYNCING IV CURVE',
          tone: 'neutral',
          readingNow: 'Interpolating constant-maturity 7D and 30D ATM implied volatility from Deribit.',
          bullishFlip: 'Spikes into backwardation (7D > 30D) followed by normalization often mark washed-out bottoms.',
        };
      }
      const sp = d.ivTermSpreadPct;
      const idx = sp > 2 ? 0 : sp > 0 ? 1 : sp >= -6 ? 2 : 3;
      const tone: IntelTone = sp > 2 ? 'bull' : sp > 0 ? 'caution' : 'neutral';
      return {
        badge: `${sp >= 0 ? '+' : ''}${sp.toFixed(1)} PTS (${sp > 0 ? 'BACKWARDATION' : 'CONTANGO'})`,
        tone,
        readingNow: `7D IV is ${d.deribitIv7d.toFixed(1)}% vs. 30D IV at ${d.deribitIv30d.toFixed(1)}% (spread ${sp >= 0 ? '+' : ''}${sp.toFixed(1)} pts). ${sp > 0 ? 'Near-term panic is elevated — activating our Flush Buy watch.' : 'Volatility curve is in calm contango.'}`,
        bullishFlip:
          sp > 0
            ? 'Backwardation signals peak short-term stress; once spot holds support and 7D IV cools below 30D IV, rebounds accelerate.'
            : 'Calm contango supports steady accumulation without panic shocks.',
        activeLevelIndex: idx,
      };
    },
  },

  // ---------------------------------------------------------------------------
  // TAB 3: BLOCKCHAIN & SUPPLY ABSORPTION
  // ---------------------------------------------------------------------------
  {
    id: 't3_sth_scope',
    tab: 'ONCHAIN',
    shortLabel: 'STH-RP / SOPR',
    title: 'STH REALIZED PRICE & STH-SOPR',
    nickname: 'RECENT BUYERS\' BREAKEVEN LINE',
    whatItIs:
      'Short-Term Holder Realized Price (STH-RP) is the average cost basis of buyers from the past ~5 months, while STH-SOPR tracks whether they sell at a profit (>1.0) or loss (<1.0). Free mode uses BGeometrics (7-day free-tier lag) or falls back to a live 155-day cost-basis proxy.',
    whyItMatters:
      'In bull markets, dips down to recent buyers\' breakeven line (STH-RP) with STH-SOPR resetting near 1.0 are classic dip-buying zones. When spot stays far below STH-RP, recent buyers are underwater and often sell bounces.',
    keyLevels: [
      { range: 'AT STH-RP + SOPR ~1', label: 'BULL DIP-BUY TEST', tone: 'bull', meaning: 'Recent buyers defending breakeven — classic bull pullback entry.' },
      { range: 'PRICE > STH-RP', label: 'RECENT BUYERS GREEN', tone: 'bull', meaning: 'Short-term holders in profit; bullish momentum intact.' },
      { range: 'SOPR < 0.95', label: 'PANIC LOSS SELLING', tone: 'caution', meaning: 'Recent buyers capitulating at a loss; watch for seller exhaustion.' },
      { range: 'FAR BELOW STH-RP', label: 'OVERHEAD RESISTANCE', tone: 'bear', meaning: 'Underwater buyers may sell rallies as price nears breakeven.' },
    ],
    getLiveVerdict(state) {
      const sth = state.onchainFlows.sth;
      const soprStr = okNum(sth.sopr) ? sth.sopr.toFixed(3) : '--';
      const idx = sth.dipBuySignal ? 0 : sth.distancePct > 4 ? 1 : okNum(sth.sopr) && sth.sopr < 0.95 ? 2 : 3;
      const tone: IntelTone = sth.dipBuySignal || sth.distancePct > 4 ? 'bull' : sth.distancePct < -10 ? 'bear' : 'caution';
      const sourceNote = sth.isProxy
        ? `Source: live 155D cost-basis proxy (${sth.asOfDate}).`
        : sth.isDelayedFreeTier
          ? `Source: BGeometrics free tier (${sth.lagDays}D lag, data as of ${sth.asOfDate}; live 155D proxy is ${fmtUsd(sth.liveProxyPrice)}).`
          : `Source: ${sth.sourceLabel} (as of ${sth.asOfDate}).`;
      return {
        badge: sth.dipBuySignal ? 'STH DIP-BUY TEST' : `STH-RP ${fmtUsd(sth.realizedPrice)}`,
        tone,
        readingNow: `Recent buyers\' average cost is ~${fmtUsd(sth.realizedPrice)} (${fmtPct(sth.distancePct)} from spot), with STH-SOPR at ${soprStr}. ${sth.distancePct < -5 ? 'Recent buyers are underwater on average.' : sth.dipBuySignal ? 'Spot is testing breakeven right as profit-taking cools!' : 'Recent buyers sit comfortably in profit.'} ${sourceNote}`,
        bullishFlip: `Reclaiming ${fmtUsd(sth.realizedPrice)} and pushing STH-SOPR back above 1.00 confirms recent buyers are back in profit and holding.`,
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't3_mvrv',
    tab: 'ONCHAIN',
    shortLabel: 'MVRV',
    title: 'MVRV VALUATION RATIO',
    nickname: 'HOW MUCH PROFIT THE AVERAGE HOLDER HAS',
    whatItIs:
      'Compares Bitcoin\'s current Market Value against its "Realized Value" — the aggregate price every coin on the blockchain last moved at. Free mode tracks Network MVRV (CoinMetrics T-1, not entity-adjusted); paid Glassnode unlocks Entity-Adjusted MVRV.',
    whyItMatters:
      'An MVRV of 2.0 means the average Bitcoin holder sits on a 2x gain. Below 1.0 means the entire network is underwater on average — historically rare deep-value buying zones. Above 3.0 signals cycle-top profit-taking risk.',
    keyLevels: [
      { range: '< 1.0', label: 'DEEP VALUE', tone: 'bull', meaning: 'Network underwater on average — rare generational buy zone.' },
      { range: '1.0 - 1.5', label: 'UNDERVALUED', tone: 'bull', meaning: 'Early recovery / strong long-term accumulation value.' },
      { range: '1.5 - 2.4', label: 'FAIR EXPANSION', tone: 'neutral', meaning: 'Healthy bull-market profit levels.' },
      { range: '2.4 - 3.0', label: 'HEATED', tone: 'caution', meaning: 'Large unrealized profits increase profit-taking pressure.' },
      { range: '> 3.0', label: 'CYCLE TOP ZONE', tone: 'bear', meaning: 'Historically marks major market tops where long-term holders sell.' },
    ],
    getLiveVerdict(state) {
      const m = state.onchainFlows.mvrv;
      const idx = m.value < 1 ? 0 : m.value < 1.5 ? 1 : m.value < 2.4 ? 2 : m.value <= 3 ? 3 : 4;
      const tone: IntelTone = idx <= 1 ? 'bull' : idx === 2 ? 'neutral' : idx === 3 ? 'caution' : 'bear';
      const mvrvKind = m.isEntityAdjusted
        ? `Entity-Adjusted MVRV (${m.source}, as of ${m.asOfDate})`
        : `free Network MVRV (${m.source}, as of ${m.asOfDate} — not entity-adjusted)`;
      return {
        badge: `${m.value.toFixed(2)}x · ${m.sourceLabel}`,
        tone,
        readingNow: `MVRV is ${m.value.toFixed(2)} (${m.zone}) using ${mvrvKind}. ${m.value < 1 ? 'The average coin on the network is below its last on-chain purchase price — historically rare deep value!' : m.value > 3 ? 'Average holders are sitting on huge gains, creating top risk.' : 'Network unrealized profits sit at moderate levels.'}`,
        bullishFlip:
          m.value < 1.0
            ? 'MVRV below 1.0 already flags deep historical value — a rebound back above 1.00 signals the recovery has started.'
            : 'Holding MVRV cleanly above 1.2 without overheating past 3.0 sustains healthy bull trends.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't3_lth_net',
    tab: 'ONCHAIN',
    shortLabel: 'LTH 30D',
    title: 'LTH 30D NET POSITION CHANGE',
    nickname: 'ARE VETERAN HOLDERS BUYING OR SELLING?',
    whatItIs:
      'Tracks 30-day net accumulation or distribution by strong hands. Paid feeds track exact >155-day UTXO Long-Term Holders; free mode transparently uses CoinMetrics Off-Exchange Cold Storage 30D net flow (circulating minus exchange supply, T-1) as a smart-money proxy.',
    whyItMatters:
      'Veteran holders are Bitcoin\'s "smart money": they quietly accumulate during fear and sell into retail euphoria. Heavy positive accumulation shrinks the supply available on exchanges.',
    keyLevels: [
      { range: '> +15K BTC', label: 'ACCUMULATING', tone: 'bull', meaning: 'Strong hands absorbing supply off the market.' },
      { range: '-15K TO +15K', label: 'NEUTRAL / HOLDING', tone: 'neutral', meaning: 'Balanced conviction with light net rotation.' },
      { range: '< -15K BTC', label: 'DISTRIBUTING', tone: 'caution', meaning: 'Veterans selling into strength (normal mid-bull, risky late-cycle).' },
    ],
    getLiveVerdict(state) {
      const lth = state.onchainFlows.lthNetPosition30d;
      if (!okNum(lth.btcChange30d)) {
        return {
          badge: 'SYNCING LTH',
          tone: 'neutral',
          readingNow: 'Awaiting 30-day holder/cold-storage net position data from the on-chain feed.',
          bullishFlip: 'Positive 30-day accumulation (> +15K BTC) tightens liquid supply.',
        };
      }
      const val = lth.btcChange30d;
      const idx = val > 15_000 ? 0 : val < -15_000 ? 2 : 1;
      const tone: IntelTone = idx === 0 ? 'bull' : idx === 1 ? 'neutral' : 'caution';
      const provenanceLead = lth.isProxy
        ? `Free-tier proxy (CoinMetrics Off-Exchange Cold Storage, T-1 as of ${lth.asOfDate}, not exact >155D UTXO age): ${fmtBtc(val, true)} net flow over 30 days (${lth.stance}).`
        : lth.isDelayedFreeTier
          ? `BGeometrics >155D Long-Term Holders shifted ${fmtBtc(val, true)} over 30 days (${lth.stance}, ${lth.lagDays}D free lag as of ${lth.asOfDate}).`
          : `On-chain >155D Long-Term Holders shifted ${fmtBtc(val, true)} over 30 days (${lth.stance}, as of ${lth.asOfDate}).`;
      return {
        badge: lth.isProxy
          ? `${fmtBtc(val, true)} · COLD STORAGE PROXY`
          : `${fmtBtc(val, true)} · ${lth.stance}`,
        tone,
        readingNow: `${provenanceLead} ${val > 15_000 ? 'Strong hands are absorbing coins into cold storage despite weak price action.' : val < -15_000 ? 'Coins are rotating back into liquid supply.' : 'Holders are mostly sitting tight.'}`,
        bullishFlip:
          'Sustained positive accumulation (> +15K BTC/30d) starves exchanges of coins so new demand moves price faster.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't3_hash_ribbons',
    tab: 'ONCHAIN',
    shortLabel: 'HASH RIBBONS',
    title: 'MINER HASH RIBBONS (30D vs 60D)',
    nickname: 'MINER HEALTH & SURRENDER DETECTOR',
    whatItIs:
      'Compares the 30-day and 60-day moving averages of Bitcoin\'s total mining computing power (Hashrate in EH/s) from mempool.space.',
    whyItMatters:
      'When Bitcoin falls sharply, inefficient miners unplug machines (30D drops below 60D = "Capitulation") and sell reserves to pay power bills. When 30D crosses back ABOVE 60D ("Recovery"), forced miner selling is over — a famous buy signal.',
    keyLevels: [
      { range: '30D CROSS > 60D', label: 'RECOVERY BUY', tone: 'bull', meaning: 'Miners plugging back in! Historically marks major cycle bottoms.' },
      { range: '30D > 60D', label: 'HEALTHY NETWORK', tone: 'bull', meaning: 'Miners profitable and expanding security.' },
      { range: '30D < 60D', label: 'MINER CAPITULATION', tone: 'caution', meaning: 'Unprofitable miners unplugging & selling BTC; watch for crossover.' },
    ],
    getLiveVerdict(state) {
      const m = state.mempool;
      const st = m.hashrateRibbonStatus;
      const idx = st === 'RECOVERY' ? 0 : st === 'HEALTHY' ? 1 : 2;
      const tone: IntelTone = st === 'CAPITULATION' ? 'caution' : 'bull';
      return {
        badge: `${Math.round(m.hashrateEh)} EH/s · ${st}`,
        tone,
        readingNow: `Network computing power is ~${Math.round(m.hashrateEh)} EH/s with Hash Ribbons in ${st}. ${st === 'CAPITULATION' ? 'Short-term mining power dipped below the 60-day trend as stressed miners unplug.' : st === 'RECOVERY' ? 'Miners just crossed back into recovery — a classic post-capitulation signal!' : 'Mining power is healthy and steadily growing.'}`,
        bullishFlip:
          st === 'CAPITULATION'
            ? 'Watch for the 30-day green line to cross back ABOVE the 60-day amber line — that Recovery crossover ends miner selling pressure.'
            : 'Keeping the 30D line above the 60D line confirms healthy miner margins.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't3_etf_flows',
    tab: 'ONCHAIN',
    shortLabel: 'ETF FLOWS',
    title: '5D SPOT BTC ETF NET FLOWS',
    nickname: 'WALL STREET DEMAND VS. NEW SUPPLY',
    whatItIs:
      'Tracks net money flowing into or out of US Spot Bitcoin ETFs (IBIT, FBTC, etc.) via Bitbo T-1 end-of-day institutional tables averaged over the last 5 US market days, compared to ~450 new BTC mined daily.',
    whyItMatters:
      'Only ~450 new bitcoins are mined each day. When ETFs buy more than 2x daily new supply (>900 BTC/day), Wall Street creates a structural supply squeeze. Heavy ETF outflows drain bid support.',
    keyLevels: [
      { range: '> 2.0x ISSUANCE', label: 'BULLISH ABSORPTION', tone: 'bull', meaning: 'ETFs buying >900 BTC/day — soaking up over double new supply!' },
      { range: '0.5x TO 2.0x', label: 'STEADY DEMAND', tone: 'bull', meaning: 'Positive institutional inflows absorbing new mined coins.' },
      { range: '-0.5x TO +0.5x', label: 'QUIET / FLAT', tone: 'neutral', meaning: 'Minimal net institutional flow either direction.' },
      { range: '< -0.5x ISSUANCE', label: 'NET OUTFLOWS', tone: 'bear', meaning: 'ETF investors redeeming shares, adding direct sell pressure.' },
    ],
    getLiveVerdict(state) {
      const etf = state.onchainFlows.etfFlows;
      if (!etf.isLive) {
        return {
          badge: 'SYNCING ETF FLOWS',
          tone: 'neutral',
          readingNow: 'Loading recent US Spot Bitcoin ETF daily flow history.',
          bullishFlip: 'Five-day average ETF inflows exceeding 2x daily issuance (>900 BTC/day) signal strong institutional demand.',
        };
      }
      const mult = etf.absorptionMultiple;
      const idx = mult > 2 ? 0 : mult > 0.5 ? 1 : mult >= -0.5 ? 2 : 3;
      const tone: IntelTone = idx <= 1 ? 'bull' : idx === 2 ? 'neutral' : 'bear';
      return {
        badge: `${mult.toFixed(1)}x ISSUANCE (${fmtBtc(etf.rolling5dNetBtc, true)} 5D)`,
        tone,
        readingNow: `Over the last 5 US trading days (Bitbo T-1 EOD tables through ${etf.asOfDateStr}), Spot ETFs saw ${fmtBtc(etf.rolling5dNetBtc, true)} (${etf.rolling5dNetUsdM >= 0 ? '+' : '-'}$${Math.abs(etf.rolling5dNetUsdM).toFixed(0)}M) — averaging ${fmtBtc(etf.avgDaily5dBtc, true)}/day vs. ~${Math.round(etf.dailyIssuanceBtc)} BTC/day mined.`,
        bullishFlip:
          'Watch for red outflow bars to flip green and cross above the 2x BULL line (+900 BTC/day) for sustained institutional momentum.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't3_coinbase_prem',
    tab: 'ONCHAIN',
    shortLabel: 'CB PREMIUM',
    title: 'COINBASE VS. OFFSHORE PREMIUM',
    nickname: 'ARE US INSTITUTIONS BIDDING HIGHER?',
    whatItIs:
      'Compares the live Bitcoin USD price on Coinbase (used by US institutions, corporations, and ETF custodians) against a live 3-venue offshore USDT spot cluster (OKX, Bitget, Gate.io — since Binance/Bybit are US geo-blocked).',
    whyItMatters:
      'Because US institutions buy heavily on Coinbase, a sustained positive premium (> +0.05%) reveals aggressive American spot demand. A negative discount shows US sellers are leading the tape.',
    keyLevels: [
      { range: '> +0.05%', label: 'US INSTITUTIONAL BID', tone: 'bull', meaning: 'US buyers actively paying up above global exchanges.' },
      { range: '-0.05% TO +0.05%', label: 'GLOBAL PARITY', tone: 'neutral', meaning: 'US and offshore markets moving in balanced lockstep.' },
      { range: '< -0.05%', label: 'US SELLING DISCOUNT', tone: 'bear', meaning: 'Coinbase trading cheaper; US spot/ETF selling pressure.' },
    ],
    getLiveVerdict(state) {
      const cb = state.onchainFlows.coinbasePremium;
      if (!cb.isLive || !okNum(cb.premiumPct)) {
        return {
          badge: 'SYNCING SPREAD',
          tone: 'neutral',
          readingNow: 'Synchronizing live Coinbase USD and 3-venue offshore USDT quotes.',
          bullishFlip: 'Sustained premiums above +0.05% confirm strong US institutional spot bidding.',
        };
      }
      const p = cb.premiumPct;
      const idx = p > 0.05 ? 0 : p < -0.05 ? 2 : 1;
      const tone: IntelTone = idx === 0 ? 'bull' : idx === 1 ? 'neutral' : 'bear';
      return {
        badge: `${fmtPct(p, 3)} VS ${cb.offshoreVenueLabel}`,
        tone,
        readingNow: `Coinbase USD is trading at ${fmtPct(p, 3)} vs. the 3-venue offshore USDT cluster (${cb.offshoreVenueLabel}: ${fmtUsd(cb.coinbasePrice)} vs. ${fmtUsd(cb.offshorePrice)}). ${p > 0.05 ? 'US institutional buyers are bidding aggressively!' : p < -0.05 ? 'US sellers are pushing Coinbase below global prices.' : 'US and offshore pricing are balanced.'}`,
        bullishFlip:
          'Wait for the needle to swing back right of 0% and hold above +0.05%, confirming US institutional dip-buying has returned.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't3_stablecoins',
    tab: 'ONCHAIN',
    shortLabel: 'STABLECOINS',
    title: '30D TOTAL STABLECOIN MCAP CHANGE',
    nickname: 'CASH WAITING ON THE SIDELINES',
    whatItIs:
      'Measures the total supply of digital dollars (USDT, USDC, etc.) across all blockchains via DefiLlama and how much that cash pool grew or shrank over the past 30 days.',
    whyItMatters:
      'Stablecoins are crypto\'s native buying power. When new stablecoins are minted (positive 30D growth), fresh capital is entering crypto; shrinking supply means money is leaving back to traditional banks.',
    keyLevels: [
      { range: '> +2.0% (30D)', label: 'FRESH CAPITAL INFLOW', tone: 'bull', meaning: 'Billions of new digital dollars entering crypto liquidity.' },
      { range: '0% TO +2.0%', label: 'MILD EXPANSION', tone: 'bull', meaning: 'Steady liquidity growth supporting crypto markets.' },
      { range: '-1.5% TO 0%', label: 'STAGNANT / DRIFT', tone: 'caution', meaning: 'Dry powder flattening out; harder to fuel broad rallies.' },
      { range: '< -1.5% (30D)', label: 'CAPITAL OUTFLOW', tone: 'bear', meaning: 'Digital dollars being redeemed back to fiat; liquidity tightening.' },
    ],
    getLiveVerdict(state) {
      const sc = state.onchainFlows.stablecoins;
      if (!sc.isLive) {
        return {
          badge: 'SYNCING DEFILLAMA',
          tone: 'neutral',
          readingNow: 'Fetching global stablecoin circulating supply from DefiLlama.',
          bullishFlip: 'Positive 30-day stablecoin minting (> +1-2%) brings fresh buying power onto exchanges.',
        };
      }
      const chg = sc.change30dPct;
      const idx = chg > 2 ? 0 : chg > 0 ? 1 : chg >= -1.5 ? 2 : 3;
      const tone: IntelTone = idx <= 1 ? 'bull' : idx === 2 ? 'caution' : 'bear';
      return {
        badge: `${fmtBillions(sc.totalMcapUsdB)} (${fmtPct(chg, 2)} 30D)`,
        tone,
        readingNow: `Total stablecoin supply sits at ${fmtBillions(sc.totalMcapUsdB)}, changing by ${fmtBillions(sc.change30dUsdB, true)} (${fmtPct(chg, 2)}) over the last 30 days. ${chg > 0 ? 'Fresh crypto cash is expanding.' : 'Crypto cash reserves are contracting.'}`,
        bullishFlip:
          'A reversal back into positive 30-day stablecoin growth (+$3B or more) confirms fresh cash is flowing back into the ecosystem.',
        activeLevelIndex: idx,
      };
    },
  },

  // ---------------------------------------------------------------------------
  // TAB 4: MACRO PLUMBING
  // ---------------------------------------------------------------------------
  {
    id: 't4_net_liq',
    tab: 'MACRO',
    shortLabel: 'US NET LIQ',
    title: 'US NET LIQUIDITY (WALCL - TGA - RRP)',
    nickname: 'THE FED LIQUIDITY FAUCET',
    whatItIs:
      'Calculates the actual spendable dollars sloshing through US markets: Federal Reserve Assets (WALCL) minus the US Treasury\'s checking account (TGA) minus idle Reverse Repo cash (RRP).',
    whyItMatters:
      'When the Fed expands assets or the Treasury spends down its TGA checking account, cash floods into markets and lifts risk assets like Bitcoin. When TGA fills up (e.g., tax season) or the Fed shrinks its balance sheet, liquidity drains.',
    keyLevels: [
      { range: '13W RoC > +2%', label: 'FAUCET WIDE OPEN', tone: 'bull', meaning: 'Rising US dollar liquidity strongly tailwinds Bitcoin.' },
      { range: '-1.5% TO +2%', label: 'STEADY PLUMBING', tone: 'neutral', meaning: 'Neutral liquidity flow; crypto drivers take the lead.' },
      { range: '13W RoC < -1.5%', label: 'LIQUIDITY DRAIN', tone: 'bear', meaning: 'Dollars being pulled out of markets — headwind for risk assets.' },
    ],
    getLiveVerdict(state) {
      const nl = state.macroPlumbing.usNetLiquidity;
      if (!state.macroPlumbing.isLive || nl.latestB <= 0) {
        return {
          badge: 'SYNCING FRED',
          tone: 'neutral',
          readingNow: 'Loading Federal Reserve H.4.1 balance sheet and daily US Treasury TGA cash balances.',
          bullishFlip: 'Both 4-week and 13-week Net Liquidity impulses turning positive fuel broad risk rallies.',
        };
      }
      const idx = nl.roc13wPct > 2 ? 0 : nl.roc13wPct >= -1.5 ? 1 : 2;
      const tone: IntelTone = idx === 0 ? 'bull' : idx === 1 ? 'neutral' : 'bear';
      return {
        badge: `${fmtBillions(nl.latestB)} · 13W ${fmtPct(nl.roc13wPct, 1)}`,
        tone,
        readingNow: `US Net Liquidity is ${fmtBillions(nl.latestB)} (Fed ${fmtBillions(nl.walclB)} minus Treasury TGA ${fmtBillions(nl.tgaB)} minus RRP ${fmtBillions(nl.rrpB)}). 4W impulse is ${fmtPct(nl.roc4wPct, 1)} (${fmtBillions(nl.roc4wDeltaB, true)}), 13W is ${fmtPct(nl.roc13wPct, 1)}.`,
        bullishFlip:
          'Watch for the Treasury to spend down its TGA balance or the Fed to halt balance-sheet runoff, driving 13W Net Liquidity cleanly above +2%.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't4_g3_yoy',
    tab: 'MACRO',
    shortLabel: 'G3 YoY%',
    title: 'GLOBAL G3 BALANCE SHEET (YoY%)',
    nickname: 'GLOBAL CENTRAL BANK MONEY PRINTING',
    whatItIs:
      'Adds together the balance sheets of the world\'s three biggest central banks — the US Federal Reserve, European Central Bank (ECB), and Bank of Japan (BoJ) — all converted into US dollars, then tracks year-over-year growth.',
    whyItMatters:
      'Bitcoin is a global liquidity sponge. Historically, Bitcoin\'s biggest bull runs occurred when global G3 central bank liquidity was expanding (>0% YoY), while contractions (<0%) create heavy macro drag.',
    keyLevels: [
      { range: '> +4% YoY', label: 'GLOBAL EXPANSION', tone: 'bull', meaning: 'Major central banks adding global liquidity — prime BTC tailwind.' },
      { range: '0% TO +4%', label: 'MILD GROWTH', tone: 'bull', meaning: 'Gently rising global money base.' },
      { range: '-3% TO 0%', label: 'MILD CONTRACTION', tone: 'caution', meaning: 'Quantitative tightening slowing down global risk appetite.' },
      { range: '< -3% YoY', label: 'DEEP QT TIGHTENING', tone: 'bear', meaning: 'Shrinking global central bank assets — heavy macro headwind.' },
    ],
    getLiveVerdict(state) {
      const g3 = state.macroPlumbing.g3BalanceSheet;
      if (!state.macroPlumbing.isLive || g3.totalUsdB <= 0) {
        return {
          badge: 'SYNCING G3',
          tone: 'neutral',
          readingNow: 'Converting Fed, ECB, and Bank of Japan assets into USD using live FX rates.',
          bullishFlip: 'Global G3 YoY% curving back above 0% removes a major macro ceiling on Bitcoin.',
        };
      }
      const yoy = g3.yoyPct;
      const idx = yoy > 4 ? 0 : yoy >= 0 ? 1 : yoy >= -3 ? 2 : 3;
      const tone: IntelTone = idx <= 1 ? 'bull' : idx === 2 ? 'caution' : 'bear';
      return {
        badge: `${fmtPct(yoy, 1)} YoY (${fmtBillions(g3.totalUsdB)})`,
        tone,
        readingNow: `Combined Fed (${fmtBillions(g3.fedUsdB)}), ECB (${fmtBillions(g3.ecbUsdB)}), and BoJ (${fmtBillions(g3.bojUsdB)}) assets total ${fmtBillions(g3.totalUsdB)}, ${yoy >= 0 ? 'up' : 'down'} ${Math.abs(yoy).toFixed(1)}% year-over-year.`,
        bullishFlip:
          'When G3 YoY% stops falling and inflects back above 0% (via easing or a softer US dollar), global liquidity turns supportive.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't4_tips_usd',
    tab: 'MACRO',
    shortLabel: 'TIPS & USD',
    title: '10Y TIPS REAL YIELD & BROAD USD',
    nickname: 'THE GRAVITY PULLING AGAINST BITCOIN',
    whatItIs:
      '10-Year TIPS Real Yield (DFII10) is what US government bonds pay ABOVE inflation. The Broad USD Index (DTWEXBGS) tracks the strength of the US dollar against major trading partners.',
    whyItMatters:
      'Think of real yields and a surging dollar as financial gravity. When safe bonds pay >2% above inflation, big funds can earn risk-free return without touching Bitcoin. Falling real yields and a weaker dollar lift Bitcoin.',
    keyLevels: [
      { range: 'TIPS < 1.5%', label: 'EASY REAL RATES', tone: 'bull', meaning: 'Low inflation-adjusted bond returns push investors toward scarce assets.' },
      { range: '1.5% - 2.0%', label: 'MODERATE GRAVITY', tone: 'neutral', meaning: 'Manageable yields; Bitcoin can climb if flows are strong.' },
      { range: 'TIPS > 2.0%', label: 'TIGHT REAL RATES', tone: 'bear', meaning: 'High risk-free real yield competes aggressively against Bitcoin & gold.' },
    ],
    getLiveVerdict(state) {
      const m = state.macroPlumbing;
      if (!m.isLive) {
        return {
          badge: 'SYNCING RATES',
          tone: 'neutral',
          readingNow: 'Fetching 10Y TIPS real yields and Broad US Dollar index from FRED.',
          bullishFlip: '10Y real yields rolling down below 2.0% alongside a softening dollar ease pressure on Bitcoin.',
        };
      }
      const tips = m.realYield10y.latestPct;
      const usd = m.broadUsd.latestIndex;
      const idx = tips < 1.5 ? 0 : tips <= 2.0 ? 1 : 2;
      const tone: IntelTone = idx === 0 ? 'bull' : idx === 1 ? 'neutral' : 'bear';
      return {
        badge: `TIPS ${tips.toFixed(2)}% · USD ${usd.toFixed(1)}`,
        tone,
        readingNow: `10Y real yields sit at ${tips.toFixed(2)}% (${fmtBps(m.realYield10y.change4wBps, 0, true)} 4W) and Broad USD is ${usd.toFixed(1)} (${fmtPct(m.broadUsd.change4wPct, 1)} 4W). ${tips > 2.0 ? 'High real yields are exerting strong downward gravity.' : 'Real rate gravity is manageable.'}`,
        bullishFlip:
          'Watch for 10Y TIPS to drop back below 2.0% and the Broad USD index to trend downward over 4 weeks.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't4_bank_reserves',
    tab: 'MACRO',
    shortLabel: 'RESERVES',
    title: 'US BANK RESERVES (WRESBAL)',
    nickname: 'BANKING SYSTEM SHOCK ABSORBER',
    whatItIs:
      'Total cash reserves US commercial banks hold at the Federal Reserve. Economists treat roughly $3.0 Trillion as the banking system\'s "ample reserves" comfort floor.',
    whyItMatters:
      'When reserves fall below $3.0T, banks hoard cash instead of lending, causing sudden overnight funding squeezes — which historically forces the Fed to stop tightening or inject emergency liquidity.',
    keyLevels: [
      { range: '> $3.20T', label: 'AMPLE CUSHION', tone: 'bull', meaning: 'Plenty of cash in the banking system; low plumbing risk.' },
      { range: '$3.00T - $3.20T', label: 'APPROACHING FLOOR', tone: 'caution', meaning: 'Buffer getting thin; watch overnight SOFR funding rates closely.' },
      { range: '< $3.00T', label: 'BELOW $3T FLOOR', tone: 'bear', meaning: 'Scarce reserves! High risk of repo spikes (and eventual Fed pivot).' },
    ],
    getLiveVerdict(state) {
      const br = state.macroPlumbing.bankReserves;
      if (!state.macroPlumbing.isLive || br.latestB <= 0) {
        return {
          badge: 'SYNCING WRESBAL',
          tone: 'neutral',
          readingNow: 'Fetching weekly Federal Reserve bank reserve balances.',
          bullishFlip: 'Reserves stabilizing comfortably above $3.0T keep banking plumbing calm.',
        };
      }
      const b = br.latestB;
      const idx = b >= 3200 ? 0 : b >= 3000 ? 1 : 2;
      const tone: IntelTone = idx === 0 ? 'bull' : idx === 1 ? 'caution' : 'bear';
      return {
        badge: `${fmtBillions(b)} (${fmtBillions(br.change4wB, true)} 4W)`,
        tone,
        readingNow: `US bank reserves stand at ${fmtBillions(b)} — ${b < 3000 ? `$${Math.round(3000 - b)}B BELOW` : `$${Math.round(b - 3000)}B above`} the $3.0T comfort floor. ${b < 3000 ? 'Banking liquidity buffer is stretched thin.' : 'Banking reserves remain adequate.'}`,
        bullishFlip:
          b < 3000
            ? 'Watch for reserves to climb back above $3.0T or for the Fed to announce balance-sheet relief.'
            : 'Holding safely above $3.0T avoids funding accidents.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't4_sofr_iorb',
    tab: 'MACRO',
    shortLabel: 'SOFR-IORB',
    title: 'FUNDING STRESS (SOFR - IORB)',
    nickname: 'OVERNIGHT BANK PLUMBING PRESSURE',
    whatItIs:
      'Compares SOFR (what Wall Street actually pays to borrow cash overnight against Treasuries) minus IORB (the baseline interest rate the Fed pays banks). Measured in basis points (100 bps = 1%).',
    whyItMatters:
      'Normally SOFR stays at or below IORB (<= 0 bps). If SOFR spikes more than +5 bps above IORB, it means overnight cash is suddenly scarce — an early warning sign of market plumbing stress like Sept 2019.',
    keyLevels: [
      { range: '<= 0 BPS', label: 'CALM PLUMBING', tone: 'bull', meaning: 'Overnight cash flows smoothly with zero funding friction.' },
      { range: '+1 TO +5 BPS', label: 'ELEVATED WATCH', tone: 'caution', meaning: 'Tightening around quarter-end or heavy Treasury issuance.' },
      { range: '> +5 BPS', label: 'FUNDING STRESS ALARM', tone: 'bear', meaning: 'Danger zone! Overnight cash squeeze can force hedge funds to de-risk.' },
    ],
    getLiveVerdict(state) {
      const fs = state.macroPlumbing.fundingStress;
      if (!state.macroPlumbing.isLive) {
        return {
          badge: 'SYNCING NY FED',
          tone: 'neutral',
          readingNow: 'Loading daily NY Fed SOFR and Federal Reserve IORB interest rates.',
          bullishFlip: 'SOFR settling back at or below IORB (<= 0 bps) confirms stress-free overnight funding.',
        };
      }
      const sp = fs.spreadBps;
      const idx = sp <= 0 ? 0 : sp <= 5 ? 1 : 2;
      const tone: IntelTone = idx === 0 ? 'bull' : idx === 1 ? 'caution' : 'bear';
      return {
        badge: `${fmtBps(sp, 1, true)} (${fs.dangerFlag ? 'STRESS' : sp > 0 ? 'TIGHT' : 'CALM'})`,
        tone,
        readingNow: `SOFR is ${fs.sofrPct.toFixed(2)}% vs. IORB at ${fs.iorbPct.toFixed(2)}%, a spread of ${fmtBps(sp, 1, true)}. ${fs.dangerFlag ? 'RED ALARM: Overnight borrowing costs broke above the +5 bps stress tripwire!' : sp >= 3 ? 'Plumbing is right near the +5 bps warning line — keep a close eye on it.' : 'Overnight money markets are functioning smoothly.'}`,
        bullishFlip:
          'A drop in SOFR-IORB back to 0 bps or lower confirms overnight dollar scarcity has cleared.',
        activeLevelIndex: idx,
      };
    },
  },

  // ---------------------------------------------------------------------------
  // TAB 5: CROSS-ASSET REGIMES & RISK CONTAGION
  // ---------------------------------------------------------------------------
  {
    id: 't5_hy_oas',
    tab: 'CROSS_ASSET',
    shortLabel: 'HY OAS',
    title: 'US HIGH-YIELD CREDIT SPREAD (HY OAS)',
    nickname: 'THE CORPORATE FEAR METER',
    whatItIs:
      'Measures the extra interest ("spread") risky junk-rated corporations must pay above safe US Treasuries to borrow money (FRED BAMLH0A0HYM2, converted to basis points where 100 bps = 1%).',
    whyItMatters:
      'Bond investors are the sharpest risk detectors on Wall Street. Even if stocks look okay, a fast jump in junk-bond spreads (+50 bps in 4 weeks or >450 bps) means credit is freezing up — and funds sell liquid assets like Bitcoin first.',
    keyLevels: [
      { range: '< 300 BPS', label: 'CALM CREDIT', tone: 'bull', meaning: 'Easy corporate borrowing; green light for risk assets.' },
      { range: '300 - 400 BPS', label: 'NORMAL / CAUTIOUS', tone: 'neutral', meaning: 'Routine credit pricing unless jumping rapidly.' },
      { range: '+50 BPS (4W)', label: 'FAST WIDENING', tone: 'caution', meaning: 'Rapid jump in corporate fear triggers our contagion warning.' },
      { range: '> 450 BPS', label: 'CREDIT CONTAGION', tone: 'bear', meaning: 'Systemic corporate stress; high danger of cross-asset selloffs.' },
    ],
    getLiveVerdict(state) {
      const hy = state.crossAsset.hyOas;
      if (!state.crossAsset.isLive || hy.latestBps <= 0) {
        return {
          badge: 'SYNCING HY OAS',
          tone: 'neutral',
          readingNow: 'Loading ICE BofA US High-Yield Option-Adjusted Spread from FRED.',
          bullishFlip: 'Spreads stabilizing below 350 bps with negative 4-week change confirm calm credit.',
        };
      }
      const bps = hy.latestBps;
      const d4w = hy.delta4wBps;
      const idx = bps > 450 ? 3 : d4w >= 50 ? 2 : bps < 300 ? 0 : 1;
      const tone: IntelTone = hy.contagionFlag ? 'bear' : bps < 300 ? 'bull' : 'neutral';
      return {
        badge: `${Math.round(bps)} bps (${fmtBps(d4w, 0, true)} 4W)`,
        tone,
        readingNow: `US junk-bond spreads are ${Math.round(bps)} bps, widening by ${fmtBps(d4w, 0, true)} over the past 4 weeks. ${bps > 450 ? 'CONTAGION ALARM: Credit stress is above 450 bps.' : d4w >= 50 ? 'CONTAGION ALARM: Spreads jumped >= +50 bps in 4 weeks — corporate fear is rising fast.' : 'Credit markets remain orderly.'}`,
        bullishFlip:
          'Wait for HY OAS to stop climbing and tighten back below 350 bps (4W change turning negative) to clear the contagion warning.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't5_fx_carry',
    tab: 'CROSS_ASSET',
    shortLabel: 'FX CARRY / VIX',
    title: 'FX CARRY UNWIND (USD/JPY + VIX)',
    nickname: 'THE GLOBAL MARGIN-CALL RADAR',
    whatItIs:
      'Pairs the Japanese Yen exchange rate (USD/JPY) with the VIX stock-market fear index. For years, hedge funds borrowed cheap Yen to buy global tech stocks and Bitcoin (the "Yen Carry Trade").',
    whyItMatters:
      'If USD/JPY plunges 3-5% quickly (Yen strengthening) while VIX spikes above 20-25, carry-trade funds get margin-called and dump everything at once (just like Aug 2024). Above 160 USD/JPY also puts Bank of Japan intervention on watch.',
    keyLevels: [
      { range: 'VIX < 15', label: 'CALM VOLATILITY', tone: 'bull', meaning: 'Quiet Wall Street nerves; smooth sailing for global risk.' },
      { range: 'VIX 15 - 20', label: 'NORMAL', tone: 'neutral', meaning: 'Routine everyday market swings.' },
      { range: 'VIX > 25 / JPY > 160', label: 'STRESS / BOJ WATCH', tone: 'caution', meaning: 'Elevated stock fear or Yen intervention risk; watch sharp drops.' },
      { range: 'JPY -3%+ & VIX > 20', label: 'CARRY UNWIND', tone: 'bear', meaning: 'Global margin-call shock! Forced cross-asset liquidation risk.' },
    ],
    getLiveVerdict(state) {
      const fx = state.crossAsset.fxCarry;
      if (!state.crossAsset.isLive || fx.vix <= 0) {
        return {
          badge: 'SYNCING FX & VIX',
          tone: 'neutral',
          readingNow: 'Loading live USD/JPY currency data and CBOE VIX volatility index.',
          bullishFlip: 'VIX cooling below 20 with steady USD/JPY confirms no forced carry-trade liquidations.',
        };
      }
      const idx = fx.carryUnwindFlag ? 3 : fx.vix >= 22 || fx.usdjpy >= 160 ? 2 : fx.vix < 15 ? 0 : 1;
      const tone: IntelTone = idx === 3 ? 'bear' : idx === 2 ? 'caution' : idx === 0 ? 'bull' : 'neutral';
      const bojNote =
        fx.usdjpy >= 160
          ? 'USD/JPY above 160 puts Japanese authorities on intervention watch.'
          : fx.usdjpyChange4wPct <= -3
            ? 'The Yen strengthened sharply over 4 weeks — classic carry-unwind pressure.'
            : 'USD/JPY is stable.';
      return {
        badge: `USD/JPY ${fx.usdjpy.toFixed(1)} · VIX ${fx.vix.toFixed(1)}`,
        tone,
        readingNow: `VIX fear is ${fx.vix.toFixed(1)} and USD/JPY is ${fx.usdjpy.toFixed(2)} (${fmtPct(fx.usdjpyChange4wPct, 1)} 4W). ${bojNote}`,
        bullishFlip:
          'Look for VIX to drop comfortably below 18-20 without a sudden USD/JPY crash below -3% over 4 weeks.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't5_btc_xau',
    tab: 'CROSS_ASSET',
    shortLabel: 'BTC / XAU',
    title: 'BTC / GOLD RATIO + 200D SMA',
    nickname: 'IS BITCOIN BEATING GOLD?',
    whatItIs:
      'Divides Bitcoin\'s price by 1 troy ounce of Gold (e.g., 12 oz means 1 BTC buys 12 ounces of gold), plotted against its 200-Day Moving Average plus Bitcoin\'s share of Gold\'s ~$25T market cap.',
    whyItMatters:
      'Both Bitcoin and Gold compete as scarce "hard money" hedges against fiat debasement. When BTC/XAU rises above its 200-Day average, capital is rotating from physical gold into digital gold; below it, Gold is winning the safe-haven bid.',
    keyLevels: [
      { range: 'ABOVE 200D SMA', label: 'BTC LEADING GOLD', tone: 'bull', meaning: 'Digital gold outperforming physical gold — risk-on hard money.' },
      { range: 'AT 200D SMA', label: 'PIVOT TEST', tone: 'neutral', meaning: 'Battle for hard-money leadership.' },
      { range: 'BELOW 200D SMA', label: 'GOLD LEADING BTC', tone: 'caution', meaning: 'Defensive investors preferring physical gold over Bitcoin.' },
    ],
    getLiveVerdict(state) {
      const r = state.crossAsset.btcXau;
      const gp = state.crossAsset.goldParity;
      if (!r.isLive) {
        return {
          badge: 'SYNCING GOLD RATIO',
          tone: 'neutral',
          readingNow: 'Aligning daily Bitcoin prices with Kraken Gold (PAXG) candles.',
          bullishFlip: 'BTC/XAU reclaiming its 200-Day average confirms Bitcoin is regaining hard-money leadership.',
        };
      }
      const idx = r.aboveSma200d ? 0 : Math.abs(r.distanceFrom200dPct) <= 4 ? 1 : 2;
      const tone: IntelTone = r.aboveSma200d ? 'bull' : 'caution';
      const pctGold = okNum(gp.btcPctOfGold) ? `${gp.btcPctOfGold.toFixed(2)}%` : '--';
      return {
        badge: `${r.latestRatio.toFixed(1)} OZ (${r.aboveSma200d ? 'ABOVE' : 'BELOW'} 200D)`,
        tone,
        readingNow: `1 BTC currently buys ${r.latestRatio.toFixed(2)} oz of Gold (${fmtPct(r.distanceFrom200dPct, 1)} vs. 200D avg of ${r.sma200d ? `${r.sma200d.toFixed(1)} oz` : '--'}). Bitcoin equals ${pctGold} of Gold\'s market cap (100% parity = ${fmtUsd(gp.goldParityBtcPriceUsd)}/BTC).`,
        bullishFlip: r.sma200d
          ? `Breaking back above ${r.sma200d.toFixed(1)} oz per BTC signals capital rotating back from Gold into Bitcoin.`
          : 'Sustained climbs in BTC/XAU show digital gold winning institutional flows.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't5_btc_ndx',
    tab: 'CROSS_ASSET',
    shortLabel: 'BTC / NDX',
    title: 'BTC / NASDAQ-100 RATIO + 200D SMA',
    nickname: 'IS BITCOIN BEATING BIG TECH?',
    whatItIs:
      'Divides Bitcoin\'s price by the Nasdaq-100 index (Apple, Nvidia, Microsoft, etc.) and plots the ratio against its 200-Day Moving Average.',
    whyItMatters:
      'Institutional investors constantly ask: "Why own volatile Bitcoin instead of Big Tech stocks?" Rising above the 200D average proves Bitcoin is delivering true alpha over tech; below it, institutions prefer Nasdaq stocks.',
    keyLevels: [
      { range: 'ABOVE 200D SMA', label: 'BTC BEATING TECH', tone: 'bull', meaning: 'Bitcoin generating strong relative outperformance vs. Nasdaq.' },
      { range: 'AT 200D SMA', label: 'INFLECTION ZONE', tone: 'neutral', meaning: 'Testing whether crypto can reclaim leadership over tech.' },
      { range: 'BELOW 200D SMA', label: 'TECH LEADING BTC', tone: 'caution', meaning: 'Big Tech outperforming Bitcoin; relative momentum is weak.' },
    ],
    getLiveVerdict(state) {
      const r = state.crossAsset.btcNdx;
      if (!r.isLive) {
        return {
          badge: 'SYNCING NDX RATIO',
          tone: 'neutral',
          readingNow: 'Aligning Bitcoin daily closes against Nasdaq-100 trading days.',
          bullishFlip: 'BTC/NDX crossing above its 200-Day average signals crypto outperforming equities again.',
        };
      }
      const idx = r.aboveSma200d ? 0 : Math.abs(r.distanceFrom200dPct) <= 4 ? 1 : 2;
      const tone: IntelTone = r.aboveSma200d ? 'bull' : 'caution';
      return {
        badge: `${r.latestRatio.toFixed(2)} (${r.aboveSma200d ? 'ABOVE' : 'BELOW'} 200D)`,
        tone,
        readingNow: `BTC/NDX sits at ${r.latestRatio.toFixed(2)}, trading ${fmtPct(r.distanceFrom200dPct, 1)} vs. its 200D average (${r.sma200d ? r.sma200d.toFixed(2) : '--'}). ${r.aboveSma200d ? 'Bitcoin is outperforming Big Tech!' : 'Nasdaq tech stocks are currently outperforming Bitcoin.'}`,
        bullishFlip: r.sma200d
          ? `A climb back above ${r.sma200d.toFixed(2)} proves Bitcoin is beating Big Tech again and attracts momentum capital.`
          : 'Relative strength turning upward vs. Nasdaq attracts institutional rotation.',
        activeLevelIndex: idx,
      };
    },
  },
  {
    id: 't5_corr_matrix',
    tab: 'CROSS_ASSET',
    shortLabel: '30D CORR',
    title: '30D ROLLING CORRELATION MATRIX',
    nickname: 'WHAT IS BITCOIN TRADING LIKE TODAY?',
    whatItIs:
      'Measures from -1.00 to +1.00 how closely Bitcoin moves with Tech Stocks (QQQ), Gold (GLD), and the US Dollar (USD) over the last 30 US market days (skipping weekends so math stays unbiased).',
    whyItMatters:
      'Bitcoin changes personality depending on macro stress. Near +1.00 means two assets move together; 0.00 means independent; near -1.00 means opposites. Knowing today\'s regime tells you which outside market will move Bitcoin next.',
    keyLevels: [
      { range: 'QQQ > +0.50', label: 'HIGH-BETA TECH', tone: 'caution', meaning: 'BTC trading like leveraged Nasdaq — stock selloffs hit BTC hard.' },
      { range: 'GLD > +0.40', label: 'DIGITAL GOLD MODE', tone: 'bull', meaning: 'BTC moving alongside Gold as a currency-debasement hedge.' },
      { range: 'USD < -0.40', label: 'ANTI-DOLLAR PLAY', tone: 'bull', meaning: 'Weaker US dollar directly lifts Bitcoin higher.' },
      { range: '-0.25 TO +0.25', label: 'UNCORRELATED', tone: 'neutral', meaning: 'Crypto-native supply, ETFs, and halving cycles driving BTC.' },
    ],
    getLiveVerdict(state) {
      const c = state.crossAsset.correlation30d;
      if (c.overlappingDays < 15) {
        return {
          badge: 'SYNCING CORR',
          tone: 'neutral',
          readingNow: 'Aligning 30 US trading days across BTC, QQQ, GLD, and USD.',
          bullishFlip: 'Lower stock correlation paired with strong Gold or negative USD correlation gives Bitcoin cleaner independence.',
        };
      }
      const q = c.btcVsQqq;
      const g = c.btcVsGld;
      const u = c.btcVsUsd;
      const isTech = q >= 0.5;
      const isGold = g >= 0.4;
      const isAntiUsd = u <= -0.4;
      const idx = isTech ? 0 : isGold ? 1 : isAntiUsd ? 2 : 3;
      const modeLabel = isTech
        ? 'TECH-STOCK BETA'
        : isGold
          ? 'DIGITAL GOLD'
          : isAntiUsd
            ? 'ANTI-DOLLAR'
            : 'INDEPENDENT';
      return {
        badge: `${modeLabel} (QQQ ${q >= 0 ? '+' : ''}${q.toFixed(2)})`,
        tone: isTech ? 'caution' : isGold || isAntiUsd ? 'bull' : 'neutral',
        readingNow: `Over the last ${c.overlappingDays} market days: BTC vs. QQQ is ${q >= 0 ? '+' : ''}${q.toFixed(2)}, vs. Gold is ${g >= 0 ? '+' : ''}${g.toFixed(2)}, and vs. USD is ${u >= 0 ? '+' : ''}${u.toFixed(2)}. ${isTech ? 'Bitcoin is currently acting like a high-beta tech stock.' : isGold ? 'Bitcoin is trading in sync with Gold.' : 'Bitcoin is trading relatively independently of Wall Street.'}`,
        bullishFlip:
          'When Bitcoin decouples from equity selloffs (QQQ correlation easing) while moving higher with Gold or a weaker Dollar, institutional diversification demand rises.',
        activeLevelIndex: idx,
      };
    },
  },
];

// =============================================================================
// INDEX MAPS & ACCESSORS
// =============================================================================

export const PANEL_INTEL_BY_ID: Readonly<Record<BtcIntelPanelId, PanelIntelSpec>> =
  ALL_PANELS.reduce(
    (acc, spec) => {
      acc[spec.id] = spec;
      return acc;
    },
    {} as Record<BtcIntelPanelId, PanelIntelSpec>
  );

const PANELS_BY_TAB: Readonly<Record<BtcStationId, readonly PanelIntelSpec[]>> = {
  COMMAND: ALL_PANELS.filter((p) => p.tab === 'COMMAND'),
  RISK: ALL_PANELS.filter((p) => p.tab === 'RISK'),
  ONCHAIN: ALL_PANELS.filter((p) => p.tab === 'ONCHAIN'),
  MACRO: ALL_PANELS.filter((p) => p.tab === 'MACRO'),
  CROSS_ASSET: ALL_PANELS.filter((p) => p.tab === 'CROSS_ASSET'),
};

export function getPanelsForTab(tab: BtcStationId): readonly PanelIntelSpec[] {
  return PANELS_BY_TAB[tab];
}

export function getPanelIntel(id: BtcIntelPanelId): PanelIntelSpec {
  return PANEL_INTEL_BY_ID[id];
}

// =============================================================================
// 10-SECOND LIVE TAB STORY SYNTHESIZER (ALL 5 TABS)
// =============================================================================

export function getTabLiveStory(tab: BtcStationId, state: BtcOracleDataState): TabLiveStory {
  const panelIds = PANELS_BY_TAB[tab].map((p) => p.id);

  switch (tab) {
    case 'COMMAND': {
      const r = state.regime;
      const activeAlerts = r.alerts.filter((a) => a.active);
      const bullPillars = r.pillars.filter((p) => p.stance === 'BULLISH');
      const bearPillars = r.pillars.filter((p) => p.stance === 'BEARISH');
      const tone: IntelTone = r.score >= 60 ? 'bull' : r.score > 40 ? 'neutral' : r.score > 28 ? 'caution' : 'bear';
      const alertSummary =
        activeAlerts.length > 0
          ? `Active alarms right now: ${activeAlerts.map((a) => `${a.shortLabel} (${a.valueText})`).join(', ')}.`
          : 'No major stress or flush alarms are firing right now.';
      return {
        tab: 'COMMAND',
        tabTitle: 'COMMAND CENTER // 10-SECOND BRIEFING',
        subtitle: 'Plain-English executive summary of Bitcoin\'s entire market environment.',
        headlineTone: tone,
        headlineBadge: `${Math.round(r.score)}/100 · ${r.regimeLabel}`,
        storyNow:
          `Bitcoin is at ${fmtUsd(state.spot.price)} (${fmtPct(state.spot.change24hPct)} 24H, ${fmtPct(state.spot.change7dPct)} 7D). The big-picture Composite Regime Score is ${r.score.toFixed(1)}/100 (${r.regimeLabel}), with ${bullPillars.length} bullish pillar${bullPillars.length === 1 ? '' : 's'} and ${bearPillars.length} bearish pillar${bearPillars.length === 1 ? '' : 's'}. ${alertSummary}`,
        allClearChecklist: [
          'Composite Regime Score climbs back above 60/100 (at least 3 of 4 pillars constructive).',
          'Credit & funding alarms clear (HY OAS stabilizes & SOFR-IORB stays <= +5 bps).',
          'Spot ETFs flip back into steady net inflows while Bitcoin reclaims its Bull Market Support Band.',
        ],
        panelIds,
      };
    }

    case 'RISK': {
      const risk = state.metrics.risk;
      const d = state.derivatives;
      const tone: IntelTone = d.crowdedLeverageFlag
        ? 'bear'
        : d.capitulationFlushFlag || risk.score < 0.3
          ? 'bull'
          : risk.score > 0.72
            ? 'caution'
            : 'neutral';
      const headlineBadge = d.crowdedLeverageFlag
        ? 'CROWDED LEVERAGE WARNING'
        : d.capitulationFlushFlag
          ? `FLUSH BUY ACTIVE · RISK ${risk.score.toFixed(2)}`
          : `RISK ${risk.score.toFixed(2)} (${risk.zone})`;
      const optNote =
        okNum(d.deribitSkew25d) && okNum(d.ivTermSpreadPct)
          ? `Options traders are paying ${d.deribitSkew25d >= 0 ? `+${d.deribitSkew25d.toFixed(1)}` : d.deribitSkew25d.toFixed(1)} pts extra for crash puts, and 7D-vs-30D IV spread is ${d.ivTermSpreadPct >= 0 ? `+${d.ivTermSpreadPct.toFixed(1)}` : d.ivTermSpreadPct.toFixed(1)} (${d.ivTermSpreadPct > 0 ? 'panic backwardation' : 'calm contango'}).`
          : 'Deribit options curve is syncing.';
      return {
        tab: 'RISK',
        tabTitle: 'RISK & VOLATILITY // 10-SECOND BRIEFING',
        subtitle: 'Is Bitcoin cheap or overheated — and are leveraged traders trapped?',
        headlineTone: tone,
        headlineBadge,
        storyNow:
          `Long-term Cowen Cycle Risk sits at ${risk.score.toFixed(3)} (${risk.zone}, fair value ${fmtUsd(risk.logFairValue)}). Across our ${d.venues.length || 5}-venue CORS subset, perpetual funding is ${fmtPct(d.oiWeightedFundingAnnPct, 1)} annualized on ${fmtBillions(d.aggregatedOiUsd / 1e9)} Open Interest. ${optNote}`,
        allClearChecklist: [
          'Cowen Risk stays in value territory (<0.45) without funding overheating past +25% annualized.',
          'Any short-term panic backwardation (7D IV > 30D IV) cools back into normal contango as price stabilizes.',
          '90-Day Rolling Sharpe curls back above 0.0, confirming buyers are being rewarded for risk.',
        ],
        panelIds,
      };
    }

    case 'ONCHAIN': {
      const oc = state.onchainFlows;
      const hr = state.mempool.hashrateRibbonStatus;
      const etf = oc.etfFlows;
      const prem = oc.coinbasePremium;
      const bullishSignals =
        (oc.mvrv.value < 1.2 ? 1 : 0) +
        (etf.absorptionMultiple > 0.5 ? 1 : 0) +
        (oc.stablecoins.change30dPct > 0 ? 1 : 0) +
        (prem.institutionalBuyFlag ? 1 : 0);
      const tone: IntelTone =
        etf.bullishAbsorptionFlag || bullishSignals >= 3
          ? 'bull'
          : etf.absorptionMultiple < -0.5 && oc.stablecoins.change30dPct < 0
            ? 'bear'
            : 'caution';
      const headlineBadge = etf.bullishAbsorptionFlag
        ? `ETF ABSORPTION ${etf.absorptionMultiple.toFixed(1)}X`
        : oc.mvrv.isDeepValueAlert
          ? `MVRV DEEP VALUE (${oc.mvrv.value.toFixed(2)}) · FLOWS MIXED`
          : `MVRV ${oc.mvrv.value.toFixed(2)} · ETF ${etf.absorptionMultiple.toFixed(1)}X`;
      return {
        tab: 'ONCHAIN',
        tabTitle: 'BLOCKCHAIN & FLOWS // 10-SECOND BRIEFING',
        subtitle: 'Are real spot buyers and ETFs absorbing Bitcoin faster than miners create it?',
        headlineTone: tone,
        headlineBadge,
        storyNow:
          `On-chain ${oc.mvrv.isEntityAdjusted ? 'Entity-Adjusted' : 'Network'} MVRV is ${oc.mvrv.value.toFixed(2)} (${oc.mvrv.zone}) and recent buyers\' breakeven (STH-RP) sits near ${fmtUsd(oc.sth.realizedPrice)}${oc.sth.isProxy ? ' (live 155D proxy)' : oc.sth.isDelayedFreeTier ? ` (${oc.sth.lagDays}D free lag)` : ''}. Meanwhile, US Spot ETFs averaged ${etf.absorptionMultiple.toFixed(1)}x daily new supply over the last 5 market days (through ${etf.asOfDateStr}), Coinbase Premium is ${fmtPct(prem.premiumPct, 2)}, stablecoin cash changed ${fmtPct(oc.stablecoins.change30dPct, 1)} (30D), and Miner Hash Ribbons read ${hr}.`,
        allClearChecklist: [
          'US Spot ETF 5-day average turns strongly positive (> 2.0x daily 450 BTC mined supply).',
          'Coinbase Premium flips above +0.05% and 30D Stablecoin supply returns to net minting (> 0%).',
          'Spot reclaims STH Realized Price while Miner Hash Ribbons confirm Healthy / Recovery.',
        ],
        panelIds,
      };
    }

    case 'MACRO': {
      const m = state.macroPlumbing;
      const nl = m.usNetLiquidity;
      const g3 = m.g3BalanceSheet;
      const fs = m.fundingStress;
      const tone: IntelTone = fs.dangerFlag
        ? 'bear'
        : nl.roc13wPct > 1.5 && g3.yoyPct > 0 && m.realYield10y.latestPct < 2.0
          ? 'bull'
          : g3.yoyPct < -2 || m.realYield10y.latestPct > 2.2
            ? 'bear'
            : 'caution';
      const headlineBadge = fs.dangerFlag
        ? `SOFR-IORB STRESS (${fmtBps(fs.spreadBps, 1, true)})`
        : g3.yoyPct < -2
          ? `TIGHT GLOBAL LIQUIDITY (G3 ${fmtPct(g3.yoyPct, 1)})`
          : `NET LIQ ${fmtBillions(nl.latestB)} · 13W ${fmtPct(nl.roc13wPct, 1)}`;
      return {
        tab: 'MACRO',
        tabTitle: 'MACRO PLUMBING // 10-SECOND BRIEFING',
        subtitle: 'Is the global central-bank money faucet helping or fighting Bitcoin?',
        headlineTone: tone,
        headlineBadge,
        storyNow:
          `US Net Liquidity stands at ${fmtBillions(nl.latestB)} (4W: ${fmtPct(nl.roc4wPct, 1)}, 13W: ${fmtPct(nl.roc13wPct, 1)}), while Global G3 central bank assets (${fmtBillions(g3.totalUsdB)}) are ${fmtPct(g3.yoyPct, 1)} YoY. 10Y TIPS real yields sit at ${m.realYield10y.latestPct.toFixed(2)}%, Bank Reserves are ${fmtBillions(m.bankReserves.latestB)} vs. the $3.0T floor, and overnight SOFR-IORB funding spread is ${fmtBps(fs.spreadBps, 1, true)}.`,
        allClearChecklist: [
          'US Net Liquidity 13W impulse accelerates above +2% and Global G3 YoY% turns positive (> 0%).',
          '10Y TIPS Real Yield cools back below 2.0% alongside a softer Broad US Dollar.',
          'Bank Reserves stay safely above $3.0T with SOFR-IORB funding spread calm at <= 0 bps.',
        ],
        panelIds,
      };
    }

    case 'CROSS_ASSET': {
      const ca = state.crossAsset;
      const hy = ca.hyOas;
      const fx = ca.fxCarry;
      const corr = ca.correlation30d;
      const tone: IntelTone =
        hy.contagionFlag || fx.carryUnwindFlag
          ? 'bear'
          : ca.btcXau.aboveSma200d && ca.btcNdx.aboveSma200d && hy.latestBps < 350
            ? 'bull'
            : 'caution';
      const headlineBadge = hy.contagionFlag
        ? `CREDIT CONTAGION (${Math.round(hy.latestBps)} bps)`
        : fx.carryUnwindFlag
          ? `CARRY UNWIND STRESS (VIX ${fx.vix.toFixed(1)})`
          : ca.btcXau.aboveSma200d && ca.btcNdx.aboveSma200d
            ? 'BTC LEADING GOLD & TECH'
            : 'DEFENSIVE CROSS-ASSET REGIME';
      return {
        tab: 'CROSS_ASSET',
        tabTitle: 'CROSS-ASSET & CONTAGION // 10-SECOND BRIEFING',
        subtitle: 'Is Wall Street calm or stressed — and is Bitcoin beating Gold and Big Tech?',
        headlineTone: tone,
        headlineBadge,
        storyNow:
          `Wall Street junk-bond fear (HY OAS) is ${Math.round(hy.latestBps)} bps (${fmtBps(hy.delta4wBps, 0, true)} 4W${hy.contagionFlag ? ' — CONTAGION FLAG' : ''}), VIX is ${fx.vix.toFixed(1)}, and USD/JPY sits at ${fx.usdjpy.toFixed(1)}. Right now Bitcoin is ${ca.btcXau.aboveSma200d ? 'BEATING' : 'trailing'} Gold (${ca.btcXau.latestRatio.toFixed(1)} oz vs. 200D) and ${ca.btcNdx.aboveSma200d ? 'BEATING' : 'trailing'} Nasdaq-100, while moving ${corr.btcVsQqq >= 0.45 ? 'closely with tech stocks' : 'fairly independently'} (QQQ ρ ${corr.btcVsQqq >= 0 ? '+' : ''}${corr.btcVsQqq.toFixed(2)}).`,
        allClearChecklist: [
          'US HY OAS credit spreads cool below 350 bps (4W change turning negative) and VIX drops below 18-20.',
          'USD/JPY stays orderly without a sudden carry-trade crash (avoiding -3%+ drops in 4 weeks).',
          'BTC/XAU and BTC/NDX both reclaim their 200-Day averages, proving Bitcoin leads Gold and Big Tech again.',
        ],
        panelIds,
      };
    }
  }
}
