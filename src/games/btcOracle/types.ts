/**
 * Data contract for Slot 06 ("BITCOIN ORACLE") in ALIEN ARCADE.
 * Shared across BtcMetricsEngine, BtcFeedService, BtcAudio, and the Cockpit UI renderers.
 */

export type BtcStationId = 'COMMAND' | 'RISK' | 'ONCHAIN' | 'MACRO' | 'SIM';

export interface BtcStationMeta {
  readonly id: BtcStationId;
  readonly keyNum: '1' | '2' | '3' | '4' | '5';
  readonly label: string;
  readonly shortLabel: string;
  readonly subtitle: string;
}

export const BTC_STATIONS: readonly BtcStationMeta[] = [
  {
    id: 'COMMAND',
    keyNum: '1',
    label: 'COMMAND DECK',
    shortLabel: 'COMMAND',
    subtitle: 'MASTER TELEMETRY // COWEN RISK + BMSB + MEMPOOL',
  },
  {
    id: 'RISK',
    keyNum: '2',
    label: 'RISK & CYCLES',
    shortLabel: 'RISK',
    subtitle: 'LOG REGRESSION RAINBOW // EPOCH ROI + RISK DCA',
  },
  {
    id: 'ONCHAIN',
    keyNum: '3',
    label: 'ON-CHAIN & NETWORK',
    shortLabel: 'ON-CHAIN',
    subtitle: 'MEMPOOL AIRLOCK // HASHRATE + CHECKONCHAIN VALUATION',
  },
  {
    id: 'MACRO',
    keyNum: '4',
    label: 'TREASURY & MACRO',
    shortLabel: 'MACRO',
    subtitle: 'CORPORATE TREASURIES // GOLD RATIO + HURDLE RATE',
  },
  {
    id: 'SIM',
    keyNum: '5',
    label: 'CYCLE PILOT',
    shortLabel: 'SIM',
    subtitle: 'HISTORICAL CYCLE FLIGHT SIMULATOR // BEAT HODL & HURDLE',
  },
] as const;

export type BtcTimeframe = '30D' | '90D' | '1Y' | '4Y' | 'ALL';

export type BtcChartScale = 'LOG' | 'LINEAR';

export type BtcLowerOscillator = 'RISK' | 'MAYER' | 'PUELL' | 'FNG' | 'VOL';

export interface BtcChartOverlays {
  logBands: boolean;
  bmsb: boolean;
  sma200d: boolean;
  sma200w: boolean;
  piCycle: boolean;
  halvings: boolean;
  athLine: boolean;
}

export const DEFAULT_CHART_OVERLAYS: Readonly<BtcChartOverlays> = {
  logBands: true,
  bmsb: true,
  sma200d: true,
  sma200w: true,
  piCycle: false,
  halvings: true,
  athLine: true,
};

export interface BtcHalvingEpoch {
  readonly epoch: 1 | 2 | 3 | 4;
  readonly label: string;
  readonly shortLabel: string;
  readonly dateStr: string;
  readonly timestampSec: number;
  readonly blockHeight: number;
  readonly subsidyBefore: number;
  readonly subsidyAfter: number;
}

export const BTC_GENESIS_TIMESTAMP_SEC = 1231006505; // 2009-01-03T18:15:05Z

export const BTC_HALVINGS: readonly BtcHalvingEpoch[] = [
  {
    epoch: 1,
    label: 'EPOCH 1 (2012)',
    shortLabel: 'H1 2012',
    dateStr: '2012-11-28',
    timestampSec: 1354116278,
    blockHeight: 210_000,
    subsidyBefore: 50,
    subsidyAfter: 25,
  },
  {
    epoch: 2,
    label: 'EPOCH 2 (2016)',
    shortLabel: 'H2 2016',
    dateStr: '2016-07-09',
    timestampSec: 1468082773,
    blockHeight: 420_000,
    subsidyBefore: 25,
    subsidyAfter: 12.5,
  },
  {
    epoch: 3,
    label: 'EPOCH 3 (2020)',
    shortLabel: 'H3 2020',
    dateStr: '2020-05-11',
    timestampSec: 1589225023,
    blockHeight: 630_000,
    subsidyBefore: 12.5,
    subsidyAfter: 6.25,
  },
  {
    epoch: 4,
    label: 'EPOCH 4 (2024)',
    shortLabel: 'H4 2024',
    dateStr: '2024-04-20',
    timestampSec: 1713571767,
    blockHeight: 840_000,
    subsidyBefore: 6.25,
    subsidyAfter: 3.125,
  },
] as const;

export const NEXT_HALVING_BLOCK = 1_050_000;
export const BTC_MAX_SUPPLY = 21_000_000;
/** Estimated total above-ground gold stock (~212,582 metric tonnes = ~6.8346B troy oz) */
export const ABOVE_GROUND_GOLD_OZ = 6_834_670_000;

// =============================================================================
// LIVE SPOT TELEMETRY
// =============================================================================

export type WsConnectionStatus = 'LIVE' | 'CONNECTING' | 'POLLING' | 'OFFLINE';

export interface LiveTradeTick {
  price: number;
  sizeBtc: number;
  side: 'BUY' | 'SELL' | 'UNKNOWN';
  timestampMs: number;
}

export interface LiveSpotSnapshot {
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  vol24hUsd: number;
  vol24hBtc: number;
  marketCap: number;
  fdv21m: number;
  btcDominance: number | null;
  ethBtc: number | null;
  goldPriceUsd: number | null;
  btcGoldOz: number | null;
  goldMarketCapUsd: number;
  btcPctOfGold: number | null;
  satsPerDollar: number;
  wsStatus: WsConnectionStatus;
  wsSource: string;
  lastTickMs: number;
  lastTickDir: -1 | 0 | 1;
  recentTrades: LiveTradeTick[];
  tickSparkline: number[];
}

// =============================================================================
// HISTORICAL CANDLES & COMPUTED DAILY INDICATORS
// =============================================================================

export interface RawDailyCandle {
  timestampSec: number;
  dateStr: string; // YYYY-MM-DD (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // USD quote volume (or 0 if unavailable)
}

export interface DailyBtcPoint extends RawDailyCandle {
  sma200d: number | null;
  sma200w: number | null;
  /** 4-week (28-day) percentage growth of the 200-week SMA (Checkonchain / PlanB heatmap) */
  wma200MonthlyPct: number | null;
  bmsb20wSma: number | null;
  bmsb21wEma: number | null;
  pi111d: number | null;
  pi350dx2: number | null;
  /** Cowen logarithmic regression central fair value */
  logFairValue: number;
  /** 7 rainbow bands from Band 0 (deep floor) to Band 6 (euphoric peak); Band 3 === logFairValue */
  logBandValues: [number, number, number, number, number, number, number];
  /** Composite Cowen-style risk score clamped to [0, 1] */
  riskScore: number;
  mayerMultiple: number | null;
  puellMultiple: number | null;
  /** Short-Term Holder 155-day volume/decay-weighted cost basis proxy */
  sth155d: number | null;
  /** 30-day annualized realized volatility (%) */
  vol30d: number | null;
  /** Drawdown from running all-time high (<= 0, e.g. -22.5) */
  drawdownPct: number;
  /** Optional aligned Fear & Greed value (0..100) when available for that date */
  fngValue: number | null;
}

// =============================================================================
// AGGREGATED METRICS SNAPSHOT (COWEN, CHECKONCHAIN, STRIVE, STRATEGY)
// =============================================================================

export type RiskZoneLabel =
  | 'DEEP VALUE'
  | 'ACCUMULATE'
  | 'EQUILIBRIUM'
  | 'EXPANSION'
  | 'EUPHORIA'
  | 'BUBBLE';

export interface CowenRiskSummary {
  score: number; // 0..1
  prev7dScore: number;
  delta7d: number;
  zone: RiskZoneLabel;
  logBandScore: number; // 0..1
  mayerScore: number; // 0..1
  puellScore: number; // 0..1
  wma200Score: number; // 0..1
  logFairValue: number;
  fairValueRatio: number; // price / logFairValue
  logBandValues: [number, number, number, number, number, number, number];
}

export type BmsbStatus =
  | 'ABOVE_SUPPORT'
  | 'TESTING_BAND'
  | 'BELOW_RESISTANCE'
  | 'INSUFFICIENT_DATA';

export interface BmsbSummary {
  sma20w: number | null;
  ema21w: number | null;
  bandHigh: number | null;
  bandLow: number | null;
  bandMid: number | null;
  status: BmsbStatus;
  /** Signed % offset of spot price vs band midpoint (+ above, - below) */
  distancePct: number;
  /** Width between 20W SMA and 21W EMA as % of midpoint */
  spreadPct: number;
}

export type MayerZone = 'OVERSOLD' | 'ACCUMULATE' | 'NEUTRAL' | 'OVERHEATED' | 'BUBBLE';

export interface MayerSummary {
  value: number;
  sma200d: number;
  zone: MayerZone;
  /** Percentage (0..100) of historical trading days with Mayer Multiple below current value */
  historicalPercentile: number;
}

export type Wma200HeatZone = 'COLD' | 'COOL' | 'WARM' | 'HOT' | 'BLISTERING';

export interface Wma200Summary {
  value: number;
  multiple: number; // spot / sma200w
  monthlyPctHeat: number; // 4-week % change of 200W MA
  heatZone: Wma200HeatZone;
}

export type PuellZone =
  | 'MINER CAPITULATION'
  | 'VALUE'
  | 'NEUTRAL'
  | 'EXPANSION'
  | 'OVERHEATED';

export interface PuellSummary {
  value: number;
  dailyIssuanceBtc: number;
  dailyIssuanceUsd: number;
  ma365IssuanceUsd: number;
  currentBlockSubsidy: number;
  zone: PuellZone;
}

export interface PiCycleSummary {
  sma111d: number | null;
  sma350dx2: number | null;
  ratio: number; // sma111d / sma350dx2 (cycle top signal >= 1.0)
  gapPct: number; // ((sma111d / sma350dx2) - 1) * 100
  isCrossed: boolean;
}

export interface SthBasisSummary {
  basisPrice: number;
  ratio: number; // price / basisPrice
  distancePct: number;
  inProfit: boolean;
}

export interface VolatilitySummary {
  vol30dPct: number;
  vol90dPct: number;
  vol365dPct: number;
  sharpe1y: number;
  sortino1y: number;
}

export interface AthSummary {
  athPrice: number;
  athDateStr: string;
  drawdownPct: number; // <= 0
  daysSinceAth: number;
}

export interface CagrSummary {
  cagr1y: number | null;
  cagr3y: number | null;
  cagr4y: number | null;
  cagr5y: number | null;
  cagrAll: number | null;
  fiatDebasementHurdlePct: number; // ~7.0% baseline M2 / monetary debasement
  equityHurdlePct: number; // ~10.0% S&P 500 long-run hurdle
  spreadVsFiat4y: number | null;
  spreadVsEquity4y: number | null;
}

export interface CycleRoiPoint {
  daysSinceHalving: number;
  roiMultiplier: number;
  price: number;
  dateStr: string;
}

export interface CycleEpochSeries {
  epoch: 1 | 2 | 3 | 4;
  label: string;
  shortLabel: string;
  halvingDateStr: string;
  halvingPrice: number;
  peakRoi: number;
  currentDay: number;
  currentRoi: number;
  isCurrent: boolean;
  points: CycleRoiPoint[];
}

export interface FearGreedPoint {
  timestampSec: number;
  dateStr: string;
  value: number; // 0..100
  label: string;
}

export interface FearGreedSummary {
  value: number;
  label: string;
  prevDayValue: number | null;
  prevWeekValue: number | null;
  history30d: FearGreedPoint[];
  history365d: FearGreedPoint[];
  isLive: boolean;
  lastUpdatedMs: number;
}

export interface SupplyScarcitySummary {
  circulatingBtc: number;
  maxSupplyBtc: number;
  pctMined: number;
  remainingBtc: number;
  currentSubsidyBtc: number;
  dailyNewBtc: number;
  annualInflationPct: number;
  currentBlockHeight: number;
  currentEpoch: number;
  nextHalvingBlock: number;
  blocksToHalving: number;
  estDaysToHalving: number;
  estHalvingDateStr: string;
}

export interface BtcMetricsSnapshot {
  asOfDateStr: string;
  asOfPrice: number;
  candleCount: number;
  firstDateStr: string;
  isArchiveFallback: boolean;
  risk: CowenRiskSummary;
  bmsb: BmsbSummary;
  mayer: MayerSummary;
  wma200: Wma200Summary;
  puell: PuellSummary;
  piCycle: PiCycleSummary;
  sthBasis: SthBasisSummary;
  volatility: VolatilitySummary;
  ath: AthSummary;
  cagr: CagrSummary;
  cycleEpochs: CycleEpochSeries[];
  fearGreed: FearGreedSummary;
  supply: SupplyScarcitySummary;
}

// =============================================================================
// MEMPOOL & NETWORK SNAPSHOT
// =============================================================================

export interface RecommendedFees {
  fastest: number; // sat/vB
  halfHour: number;
  hour: number;
  economy: number;
  minimum: number;
}

export interface MempoolProjectedBlock {
  index: number; // 0 = next projected block
  blockSize: number; // bytes
  blockVSize: number; // vbytes
  nTx: number;
  totalFeesSats: number;
  medianFee: number; // sat/vB
  feeRange: [number, number]; // [minFee, maxFee] sat/vB
}

export interface ConfirmedBlockInfo {
  id: string;
  height: number;
  timestampSec: number;
  txCount: number;
  sizeBytes: number;
  weight: number;
  medianFee: number; // sat/vB
  totalFeesSats: number;
  poolName: string;
}

export interface DifficultyAdjustmentInfo {
  progressPct: number; // 0..100
  estimatedRetargetPct: number; // signed %
  remainingBlocks: number;
  remainingTimeMs: number;
  avgBlockTimeMs: number;
  previousRetargetPct: number;
  nextRetargetHeight: number;
}

export interface HashratePoint {
  timestampSec: number;
  dateStr: string;
  hashrateEh: number;
  sma30Eh: number | null;
  sma60Eh: number | null;
}

export type HashRibbonStatus = 'HEALTHY' | 'RECOVERY' | 'CAPITULATION';

export interface MempoolSnapshot {
  blockHeight: number;
  feeRecommended: RecommendedFees;
  mempoolBlocks: MempoolProjectedBlock[];
  confirmedBlocks: ConfirmedBlockInfo[];
  difficulty: DifficultyAdjustmentInfo;
  hashrateEh: number;
  hashrateRibbonStatus: HashRibbonStatus;
  hashrateHistory: HashratePoint[];
  mempoolTxCount: number;
  mempoolVsizeMb: number;
  mempoolTotalFeesBtc: number;
  isLive: boolean;
  lastUpdatedMs: number;
}

// =============================================================================
// CORPORATE TREASURIES & SOVEREIGN PROJECTOR
// =============================================================================

export interface CorporateTreasuryEntry {
  name: string;
  ticker: string;
  country: string;
  btcHoldings: number;
  usdValue: number;
  pctOf21M: number;
  entryValueUsd: number | null;
  isLive: boolean;
  asOfDate: string;
}

export interface CorporateTreasuriesSummary {
  entries: CorporateTreasuryEntry[];
  totalBtc: number;
  totalUsd: number;
  pctOf21M: number;
  isLive: boolean;
  sourceLabel: string;
  asOfDate: string;
}

export interface SovereignProjectorConfig {
  stackBtc: number;
  monthlyContributionUsd: number;
  horizonYears: number;
  assumedBtcCagrPct: number;
  fiatDebasementPct: number;
}

export interface SovereignProjectorResult {
  currentValueUsd: number;
  futureNominalUsd: number;
  futureRealUsd: number;
  futureStackBtc: number;
  satsPerDollarProjected: number;
  totalContributedUsd: number;
  realMultiple: number;
}

// =============================================================================
// INTERACTIVE RISK-BAND DCA BACKTESTER
// =============================================================================

export type DcaHorizon = '1Y' | '3Y' | '4Y' | 'ALL';

export interface DcaBacktestConfig {
  horizon: DcaHorizon;
  baseWeeklyUsd: number;
  buyMaxRisk: number; // e.g. 0.45
  sellMinRisk: number; // e.g. 0.75
  enableDynamicSelling: boolean;
}

export const DEFAULT_DCA_CONFIG: Readonly<DcaBacktestConfig> = {
  horizon: '4Y',
  baseWeeklyUsd: 100,
  buyMaxRisk: 0.45,
  sellMinRisk: 0.78,
  enableDynamicSelling: true,
};

export interface DcaEquityPoint {
  timestampSec: number;
  dateStr: string;
  dynamicUsd: number;
  flatDcaUsd: number;
  lumpSumUsd: number;
  riskScore: number;
}

export interface DcaStrategyStats {
  label: string;
  totalInvestedUsd: number;
  finalValueUsd: number;
  btcAccumulated: number;
  avgBuyPrice: number;
  roiPct: number;
  maxDrawdownPct: number;
  cashReserveUsd: number;
}

export interface DcaBacktestResult {
  config: DcaBacktestConfig;
  startDateStr: string;
  endDateStr: string;
  weeksSimulated: number;
  dynamic: DcaStrategyStats;
  flatDca: DcaStrategyStats;
  lumpSum: DcaStrategyStats;
  outperformanceVsFlatPct: number;
  curve: DcaEquityPoint[];
}

// =============================================================================
// PLAYABLE CYCLE PILOT SIMULATOR (STATION 5)
// =============================================================================

export type CycleSimScenarioId = '2017' | '2021' | '2024' | '10Y';
export type CycleSimGrade = 'S' | 'A' | 'B' | 'C' | 'D';
export type CycleSimWarpSpeed = 0 | 1 | 2 | 5;
export type CycleSimPhase = 'READY' | 'RUNNING' | 'PAUSED' | 'DEBRIEF';
export type CycleSimAllocPct = 0 | 25 | 50 | 75 | 100;

export interface CycleSimScenarioMeta {
  readonly id: CycleSimScenarioId;
  readonly title: string;
  readonly subtitle: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly description: string;
}

export const CYCLE_SIM_SCENARIOS: readonly CycleSimScenarioMeta[] = [
  {
    id: '2017',
    title: '2017 MANIA',
    subtitle: '2016-07 -> 2018-12',
    startDate: '2016-07-09',
    endDate: '2018-12-31',
    description: 'Ride the parabolic $650 -> $19.7K surge and dodge the 84% crypto winter.',
  },
  {
    id: '2021',
    title: '2021 DOUBLE-TOP',
    subtitle: '2020-05 -> 2022-12',
    startDate: '2020-05-11',
    endDate: '2022-12-31',
    description: 'Navigate two euphoria peaks ($64K & $69K) and survive the 2022 deleveraging.',
  },
  {
    id: '2024',
    title: '2024-26 EPOCH',
    subtitle: '2023-01 -> PRESENT',
    startDate: '2023-01-01',
    endDate: '2099-12-31',
    description: 'Pilot the ETF approval & 4th Halving expansion through live market structure.',
  },
  {
    id: '10Y',
    title: '10Y GAUNTLET',
    subtitle: '2015-01 -> PRESENT',
    startDate: '2015-01-01',
    endDate: '2099-12-31',
    description: 'Multi-cycle endurance flight across three halvings. Master compounding discipline.',
  },
] as const;

export interface CycleSimTradeEvent {
  dayIndex: number;
  dateStr: string;
  price: number;
  riskScore: number;
  fromAllocPct: CycleSimAllocPct;
  toAllocPct: CycleSimAllocPct;
}

export interface CycleSimState {
  scenarioId: CycleSimScenarioId;
  phase: CycleSimPhase;
  warpSpeed: CycleSimWarpSpeed;
  candles: DailyBtcPoint[];
  currentIndex: number;
  accumulatorDays: number;
  initialCapitalUsd: number;
  cashUsd: number;
  btcHoldings: number;
  targetAllocPct: CycleSimAllocPct;
  equityUsd: number;
  peakEquityUsd: number;
  maxDrawdownPct: number;
  hodlBtc: number;
  hodlEquityUsd: number;
  hodlPeakEquityUsd: number;
  hodlMaxDrawdownPct: number;
  hurdleEquityUsd: number;
  equityHistory: number[];
  hodlHistory: number[];
  trades: CycleSimTradeEvent[];
  pilotRoiPct: number;
  hodlRoiPct: number;
  alphaVsHodlPct: number;
  alphaVsHurdlePct: number;
  riskDisciplineScore: number;
  grade: CycleSimGrade;
  debriefNote: string;
}

// =============================================================================
// FEED HEALTH & MASTER ORACLE STATE
// =============================================================================

export type FeedKey = 'spot' | 'history' | 'mempool' | 'fng' | 'global' | 'treasuries' | 'gold';
export type FeedStatus = 'LIVE' | 'CACHED' | 'LOADING' | 'STALE' | 'OFFLINE' | 'ERROR';

export interface FeedHealthEntry {
  key: FeedKey;
  label: string;
  status: FeedStatus;
  source: string;
  lastUpdatedMs: number;
  errorMsg: string | null;
}

export type FeedHealthMap = Record<FeedKey, FeedHealthEntry>;

export interface BtcOracleDataState {
  spot: LiveSpotSnapshot;
  history: DailyBtcPoint[];
  metrics: BtcMetricsSnapshot;
  mempool: MempoolSnapshot;
  fearGreed: FearGreedSummary;
  treasuries: CorporateTreasuriesSummary;
  health: FeedHealthMap;
  lastBlockDetectedHeight: number;
  isInitialHydrated: boolean;
}

export interface BtcFeedEvents {
  onStateChange?: (state: BtcOracleDataState) => void;
  onSpotTick?: (price: number, dir: -1 | 0 | 1, sizeBtc: number) => void;
  onNewBlockMined?: (block: ConfirmedBlockInfo) => void;
  onRiskZoneChange?: (prevZone: RiskZoneLabel, nextZone: RiskZoneLabel, score: number) => void;
}
