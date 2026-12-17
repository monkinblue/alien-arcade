import type {
  CoinMetricsMvrvPayload,
  DeribitOptionRawQuote,
  DerivativesRawPayload,
  LiveTreasuryAndNyFedPayload,
  OffshoreSpotQuote,
  StablecoinSupplyPayload,
} from './providers/types';
import {
  ABOVE_GROUND_GOLD_OZ,
  BTC_GENESIS_TIMESTAMP_SEC,
  BTC_HALVINGS,
  BTC_MAX_SUPPLY,
  NEXT_HALVING_BLOCK,
  type AthSummary,
  type BmsbStatus,
  type BmsbSummary,
  type BtcMetricsSnapshot,
  type BtcTimeframe,
  type CompositeRegimeSummary,
  type CorrelationMatrix30d,
  type CowenRiskSummary,
  type CrossAssetRegimesSnapshot,
  type CrossAssetSnapshotFile,
  type DailyBtcPoint,
  type DateValuePoint,
  type DeribitIvTermPoint,
  type DeribitVolSmile30d,
  type DerivativesSnapshot,
  type EtfFlowDailyPoint,
  type G3BalanceSheetPoint,
  type HashratePoint,
  type HashRibbonStatus,
  type InstitutionalAlertFlag,
  type MacroPlumbingSnapshot,
  type MacroSnapshotFile,
  type MayerSummary,
  type MayerZone,
  type MempoolSnapshot,
  type MvrvZone,
  type NetLiquidityPoint,
  type OnChainFlowsSnapshot,
  type OnChainFlowsSnapshotFile,
  type PiCycleSummary,
  type PillarStance,
  type PuellSummary,
  type PuellZone,
  type RawDailyCandle,
  type RegimePillarStatus,
  type RelativeStrengthPoint,
  type RelativeStrengthSummary,
  type RiskZoneLabel,
  type SupplyScarcitySummary,
  type VolatilitySummary,
  type Wma200HeatZone,
  type Wma200Summary,
} from './types';

const DAY_SEC = 86_400;
const DAY_MS = 86_400_000;
const DEFAULT_QUAD_C0 = -60.71;
const DEFAULT_QUAD_C1 = 11.65;
const DEFAULT_QUAD_C2 = -0.388;
const DEFAULT_LOG_STD_RES = 0.677;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function safeDiv(num: number, den: number, fallback = 0): number {
  if (!Number.isFinite(num) || !Number.isFinite(den) || Math.abs(den) < 1e-12) {
    return fallback;
  }
  const res = num / den;
  return Number.isFinite(res) ? res : fallback;
}

export function formatDateUtc(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateStrToMs(dateStr: string): number {
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : 0;
}

function mergeDateSeries(
  base: readonly DateValuePoint[],
  override: readonly DateValuePoint[]
): DateValuePoint[] {
  const map = new Map<string, number>();
  for (let i = 0; i < base.length; i++) {
    const p = base[i];
    if (p && p.date.length === 10 && Number.isFinite(p.value)) {
      map.set(p.date, p.value);
    }
  }
  for (let i = 0; i < override.length; i++) {
    const p = override[i];
    if (p && p.date.length === 10 && Number.isFinite(p.value)) {
      map.set(p.date, p.value);
    }
  }
  return Array.from(map.entries())
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Binary search for the latest observation on or before `targetDate`. */
function lookupOnOrBefore(series: readonly DateValuePoint[], targetDate: string): number | null {
  if (series.length === 0) return null;
  if (targetDate < series[0].date) return null;
  let lo = 0;
  let hi = series.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (series[mid].date <= targetDate) lo = mid;
    else hi = mid - 1;
  }
  return series[lo].value;
}

/** Finds value closest to `daysAgo` calendar days before the latest point in `series`. */
function lookupDaysAgo(series: readonly DateValuePoint[], daysAgo: number): number | null {
  if (series.length < 2) return null;
  const lastMs = dateStrToMs(series[series.length - 1].date);
  const targetStr = formatDateUtc(Math.floor((lastMs - daysAgo * DAY_MS) / 1000));
  return lookupOnOrBefore(series, targetStr) ?? series[0].value;
}

// =============================================================================
// HALVING SUBSIDY & SUPPLY SCARCITY (EXACT 450 BTC/DAY IN EPOCH 4)
// =============================================================================

export function getBlockSubsidyForTimestamp(timestampSec: number): number {
  if (timestampSec < BTC_HALVINGS[0].timestampSec) return 50;
  if (timestampSec < BTC_HALVINGS[1].timestampSec) return 25;
  if (timestampSec < BTC_HALVINGS[2].timestampSec) return 12.5;
  if (timestampSec < BTC_HALVINGS[3].timestampSec) return 6.25;
  return 3.125;
}

export function getBlockSubsidyForHeight(blockHeight: number): number {
  const safeH = Math.max(0, Math.floor(Number.isFinite(blockHeight) ? blockHeight : 0));
  const era = Math.floor(safeH / 210_000);
  if (era >= 33) return 0;
  return 50 / Math.pow(2, era);
}

export function computeCirculatingBtcFromHeight(blockHeight: number): number {
  const h = Math.max(0, Math.floor(Number.isFinite(blockHeight) ? blockHeight : 900_000));
  let remaining = h;
  let total = 0;
  let subsidy = 50;
  for (let era = 0; era < 33 && remaining > 0; era++) {
    const blocksInEra = Math.min(remaining, 210_000);
    total += blocksInEra * subsidy;
    remaining -= blocksInEra;
    subsidy *= 0.5;
  }
  return Math.min(BTC_MAX_SUPPLY, total);
}

export function computeSupplyScarcity(
  blockHeight: number,
  avgBlockTimeMs = 600_000
): SupplyScarcitySummary {
  const safeHeight = Math.max(
    840_000,
    Math.floor(Number.isFinite(blockHeight) ? blockHeight : 900_000)
  );
  const safeAvgMs = clamp(avgBlockTimeMs, 300_000, 900_000);
  const currentEpoch = Math.floor(safeHeight / 210_000);
  const currentSubsidyBtc = getBlockSubsidyForHeight(safeHeight);
  const circulatingBtc = computeCirculatingBtcFromHeight(safeHeight);
  const pctMined = clamp((circulatingBtc / BTC_MAX_SUPPLY) * 100, 0, 100);
  const remainingBtc = Math.max(0, BTC_MAX_SUPPLY - circulatingBtc);
  const blocksPerDay = 86_400_000 / safeAvgMs;
  const dailyNewBtc = blocksPerDay * currentSubsidyBtc;
  const annualInflationPct = safeDiv(dailyNewBtc * 365.25, circulatingBtc, 0) * 100;

  const nextHalvingBlock = Math.max(NEXT_HALVING_BLOCK, (currentEpoch + 1) * 210_000);
  const blocksToHalving = Math.max(0, nextHalvingBlock - safeHeight);
  const estDaysToHalving = (blocksToHalving * safeAvgMs) / 86_400_000;
  const estHalvingDateSec = Math.floor(Date.now() / 1000 + estDaysToHalving * DAY_SEC);

  return {
    circulatingBtc,
    maxSupplyBtc: BTC_MAX_SUPPLY,
    pctMined,
    remainingBtc,
    currentSubsidyBtc,
    dailyNewBtc,
    annualInflationPct,
    currentBlockHeight: safeHeight,
    currentEpoch,
    nextHalvingBlock,
    blocksToHalving,
    estDaysToHalving,
    estHalvingDateStr: formatDateUtc(estHalvingDateSec),
  };
}

// =============================================================================
// ZONE CLASSIFIERS
// =============================================================================

export function getRiskZoneLabel(score: number): RiskZoneLabel {
  const s = clamp(score, 0, 1);
  if (s < 0.2) return 'DEEP VALUE';
  if (s < 0.4) return 'ACCUMULATE';
  if (s < 0.55) return 'EQUILIBRIUM';
  if (s < 0.72) return 'EXPANSION';
  if (s < 0.85) return 'EUPHORIA';
  return 'BUBBLE';
}

export function getMayerZone(mayer: number): MayerZone {
  if (mayer < 0.8) return 'OVERSOLD';
  if (mayer < 1.1) return 'ACCUMULATE';
  if (mayer < 1.6) return 'NEUTRAL';
  if (mayer < 2.4) return 'OVERHEATED';
  return 'BUBBLE';
}

export function getPuellZone(puell: number): PuellZone {
  if (puell < 0.5) return 'MINER CAPITULATION';
  if (puell < 0.8) return 'VALUE';
  if (puell < 1.5) return 'NEUTRAL';
  if (puell < 2.5) return 'EXPANSION';
  return 'OVERHEATED';
}

export function getWma200HeatZone(monthlyPct: number): Wma200HeatZone {
  if (monthlyPct < 2.0) return 'COLD';
  if (monthlyPct < 4.0) return 'COOL';
  if (monthlyPct < 7.0) return 'WARM';
  if (monthlyPct < 11.0) return 'HOT';
  return 'BLISTERING';
}

export function getMvrvZone(mvrv: number): MvrvZone {
  if (mvrv < 1.0) return 'DEEP VALUE';
  if (mvrv < 1.5) return 'UNDERVALUED';
  if (mvrv < 2.4) return 'FAIR';
  if (mvrv <= 3.0) return 'HEATED';
  return 'CYCLE TOP';
}

export function getPillarStance(score: number): PillarStance {
  if (score >= 60) return 'BULLISH';
  if (score <= 40) return 'BEARISH';
  return 'NEUTRAL';
}

// =============================================================================
// COWEN QUADRATIC LOG-REGRESSION & STRUCTURAL DAILY INDICATORS
// =============================================================================

interface LogRegressionFit {
  c0: number;
  c1: number;
  c2: number;
  stdRes: number;
}

function solveLinear3x3(
  m: [[number, number, number], [number, number, number], [number, number, number]],
  rhs: [number, number, number]
): [number, number, number] | null {
  const a: number[][] = [
    [m[0][0], m[0][1], m[0][2], rhs[0]],
    [m[1][0], m[1][1], m[1][2], rhs[1]],
    [m[2][0], m[2][1], m[2][2], rhs[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col][col]);
    for (let r = col + 1; r < 3; r++) {
      const v = Math.abs(a[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmp;
    }
    const pivot = a[col][col];
    for (let j = col; j < 4; j++) a[col][j] /= pivot;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let j = col; j < 4; j++) {
        a[r][j] -= factor * a[col][j];
      }
    }
  }

  const sol: [number, number, number] = [a[0][3], a[1][3], a[2][3]];
  if (!Number.isFinite(sol[0]) || !Number.isFinite(sol[1]) || !Number.isFinite(sol[2])) {
    return null;
  }
  return sol;
}

function fitLogRegression(candles: readonly RawDailyCandle[]): LogRegressionFit {
  const validX: number[] = [];
  const validY: number[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!Number.isFinite(c.close) || c.close <= 0) continue;
    const daysSinceGenesis = (c.timestampSec - BTC_GENESIS_TIMESTAMP_SEC) / DAY_SEC;
    if (daysSinceGenesis < 500) continue;
    validX.push(Math.log(daysSinceGenesis));
    validY.push(Math.log(c.close));
  }

  if (validX.length < 1500) {
    return {
      c0: DEFAULT_QUAD_C0,
      c1: DEFAULT_QUAD_C1,
      c2: DEFAULT_QUAD_C2,
      stdRes: DEFAULT_LOG_STD_RES,
    };
  }

  const n = validX.length;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let sy = 0;
  let sxy = 0;
  let sx2y = 0;

  for (let i = 0; i < n; i++) {
    const x = validX[i];
    const x2 = x * x;
    const y = validY[i];
    s1 += x;
    s2 += x2;
    s3 += x2 * x;
    s4 += x2 * x2;
    sy += y;
    sxy += x * y;
    sx2y += x2 * y;
  }

  const sol = solveLinear3x3(
    [
      [n, s1, s2],
      [s1, s2, s3],
      [s2, s3, s4],
    ],
    [sy, sxy, sx2y]
  );

  if (!sol) {
    return {
      c0: DEFAULT_QUAD_C0,
      c1: DEFAULT_QUAD_C1,
      c2: DEFAULT_QUAD_C2,
      stdRes: DEFAULT_LOG_STD_RES,
    };
  }

  const [c0, c1, c2] = sol;
  const vertexLnD = c2 < 0 ? -c1 / (2 * c2) : 0;
  if (c2 >= -0.02 || c2 < -1.5 || vertexLnD < 10.5) {
    return {
      c0: DEFAULT_QUAD_C0,
      c1: DEFAULT_QUAD_C1,
      c2: DEFAULT_QUAD_C2,
      stdRes: DEFAULT_LOG_STD_RES,
    };
  }

  let sumSqErr = 0;
  for (let i = 0; i < n; i++) {
    const x = validX[i];
    const pred = c0 + c1 * x + c2 * x * x;
    const err = validY[i] - pred;
    sumSqErr += err * err;
  }
  const stdRes = clamp(Math.sqrt(sumSqErr / n), 0.42, 0.95);

  return { c0, c1, c2, stdRes };
}

function evaluateLogBands(
  timestampSec: number,
  fit: LogRegressionFit
): {
  fairValue: number;
  bands: [number, number, number, number, number, number, number];
} {
  const days = Math.max(500, (timestampSec - BTC_GENESIS_TIMESTAMP_SEC) / DAY_SEC);
  const lnD = Math.log(days);
  const lnFair = fit.c0 + fit.c1 * lnD + fit.c2 * lnD * lnD;
  const fairValue = Math.exp(lnFair);
  const sigmaD = fit.stdRes * Math.pow(3000 / days, 0.35);

  const bands: [number, number, number, number, number, number, number] = [
    Math.exp(lnFair - 2.0 * sigmaD),
    Math.exp(lnFair - 1.333333 * sigmaD),
    Math.exp(lnFair - 0.666667 * sigmaD),
    fairValue,
    Math.exp(lnFair + 0.666667 * sigmaD),
    Math.exp(lnFair + 1.333333 * sigmaD),
    Math.exp(lnFair + 2.0 * sigmaD),
  ];

  return { fairValue, bands };
}

function computeRiskComponents(
  close: number,
  bands: readonly [number, number, number, number, number, number, number],
  mayer: number | null,
  puell: number | null,
  wma200: number | null
): {
  score: number;
  logBandScore: number;
  mayerScore: number;
  puellScore: number;
  wma200Score: number;
} {
  const safeClose = Math.max(0.01, close);
  const lnP = Math.log(safeClose);
  const lnLow = Math.log(Math.max(0.01, bands[0]));
  const lnHigh = Math.log(Math.max(bands[0] * 1.1, bands[6]));
  const logBandScore = clamp(safeDiv(lnP - lnLow, lnHigh - lnLow, 0.5), 0, 1);

  const mayerScore =
    mayer !== null && mayer > 0
      ? clamp((Math.log(mayer) - Math.log(0.55)) / (Math.log(2.5) - Math.log(0.55)), 0, 1)
      : logBandScore;

  const puellScore =
    puell !== null && puell > 0
      ? clamp((Math.log(puell) - Math.log(0.45)) / (Math.log(3.0) - Math.log(0.45)), 0, 1)
      : logBandScore;

  const wmaMult = wma200 !== null && wma200 > 0 ? safeClose / wma200 : null;
  const wma200Score =
    wmaMult !== null && wmaMult > 0
      ? clamp((Math.log(wmaMult) - Math.log(0.75)) / (Math.log(4.2) - Math.log(0.75)), 0, 1)
      : logBandScore;

  let weightedSum = logBandScore * 0.35;
  let totalWeight = 0.35;
  if (mayer !== null) {
    weightedSum += mayerScore * 0.25;
    totalWeight += 0.25;
  }
  if (wmaMult !== null) {
    weightedSum += wma200Score * 0.2;
    totalWeight += 0.2;
  }
  if (puell !== null) {
    weightedSum += puellScore * 0.2;
    totalWeight += 0.2;
  }

  return {
    score: clamp(safeDiv(weightedSum, totalWeight, 0.5), 0, 1),
    logBandScore,
    mayerScore,
    puellScore,
    wma200Score,
  };
}

export interface OnChainDailyAlignment {
  mvrv?: readonly DateValuePoint[];
  sthRealizedPrice?: readonly DateValuePoint[];
  sthSopr?: readonly DateValuePoint[];
}

export function computeDailyIndicators(
  rawCandles: readonly RawDailyCandle[],
  onchain?: OnChainDailyAlignment
): DailyBtcPoint[] {
  if (rawCandles.length === 0) return [];

  const dedup = new Map<string, RawDailyCandle>();
  for (let i = 0; i < rawCandles.length; i++) {
    const c = rawCandles[i];
    if (!Number.isFinite(c.close) || c.close <= 0 || !Number.isFinite(c.timestampSec)) continue;
    const key = c.dateStr || formatDateUtc(c.timestampSec);
    dedup.set(key, {
      timestampSec: c.timestampSec,
      dateStr: key,
      open: Number.isFinite(c.open) && c.open > 0 ? c.open : c.close,
      high: Number.isFinite(c.high) && c.high > 0 ? Math.max(c.high, c.close) : c.close,
      low: Number.isFinite(c.low) && c.low > 0 ? Math.min(c.low, c.close) : c.close,
      close: c.close,
      volume: Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 0,
    });
  }

  const sorted = Array.from(dedup.values()).sort((a, b) => a.timestampSec - b.timestampSec);
  const n = sorted.length;
  if (n === 0) return [];

  const mvrvMap = new Map<string, number>();
  const sthRpMap = new Map<string, number>();
  const sthSoprMap = new Map<string, number>();
  if (onchain?.mvrv) {
    for (const p of onchain.mvrv) if (Number.isFinite(p.value)) mvrvMap.set(p.date, p.value);
  }
  if (onchain?.sthRealizedPrice) {
    for (const p of onchain.sthRealizedPrice)
      if (Number.isFinite(p.value) && p.value > 0) sthRpMap.set(p.date, p.value);
  }
  if (onchain?.sthSopr) {
    for (const p of onchain.sthSopr)
      if (Number.isFinite(p.value) && p.value > 0) sthSoprMap.set(p.date, p.value);
  }

  const fit = fitLogRegression(sorted);

  const prefixClose = new Float64Array(n + 1);
  const dailyIssuanceUsd = new Float64Array(n);
  const prefixIssuance = new Float64Array(n + 1);
  const logReturns = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const c = sorted[i];
    prefixClose[i + 1] = prefixClose[i] + c.close;
    const subsidy = getBlockSubsidyForTimestamp(c.timestampSec);
    const iss = 144 * subsidy * c.close;
    dailyIssuanceUsd[i] = iss;
    prefixIssuance[i + 1] = prefixIssuance[i] + iss;
    if (i > 0 && sorted[i - 1].close > 0) {
      logReturns[i] = Math.log(c.close / sorted[i - 1].close);
    }
  }

  const smaAt = (prefix: Float64Array, i: number, period: number): number | null => {
    if (i + 1 < period) return null;
    return (prefix[i + 1] - prefix[i + 1 - period]) / period;
  };

  const ema147 = new Float64Array(n);
  const k147 = 2 / (147 + 1);
  let emaRunning = sorted[0].close;
  for (let i = 0; i < n; i++) {
    if (i === 146) {
      emaRunning = (prefixClose[147] - prefixClose[0]) / 147;
    } else {
      emaRunning = sorted[i].close * k147 + emaRunning * (1 - k147);
    }
    ema147[i] = emaRunning;
  }

  const sma200wArr: Array<number | null> = new Array(n);
  for (let i = 0; i < n; i++) {
    sma200wArr[i] = smaAt(prefixClose, i, 1400);
  }

  const result: DailyBtcPoint[] = new Array(n);
  let runningAth = 0;
  const dailyRf = 0.045 / 365;

  for (let i = 0; i < n; i++) {
    const c = sorted[i];
    const peakCandidate = Math.max(c.high, c.close);
    if (peakCandidate > runningAth) runningAth = peakCandidate;
    const drawdownPct =
      runningAth > 0 ? Math.min(0, ((c.close - runningAth) / runningAth) * 100) : 0;

    const sma111d = smaAt(prefixClose, i, 111);
    const sma140d = smaAt(prefixClose, i, 140);
    const sma200d = smaAt(prefixClose, i, 200);
    const sma350d = smaAt(prefixClose, i, 350);
    const sma200w = sma200wArr[i];
    const bmsb21wEma = i >= 146 ? ema147[i] : null;
    const pi350dx2 = sma350d !== null ? sma350d * 2 : null;

    let wma200MonthlyPct: number | null = null;
    if (sma200w !== null && i >= 28) {
      const prevWma = sma200wArr[i - 28];
      if (prevWma !== null && prevWma > 0) {
        wma200MonthlyPct = ((sma200w - prevWma) / prevWma) * 100;
      }
    }

    const mayerMultiple = sma200d !== null && sma200d > 0 ? c.close / sma200d : null;
    const ma365Iss = smaAt(prefixIssuance, i, 365);
    const puellMultiple = ma365Iss !== null && ma365Iss > 0 ? dailyIssuanceUsd[i] / ma365Iss : null;

    // STH 155D recency & volume weighted live cost basis proxy
    let sth155d: number | null = null;
    if (i >= 154) {
      let weightedPriceSum = 0;
      let weightSum = 0;
      let hasVol = false;
      const startIdx = i - 154;
      for (let j = startIdx; j <= i; j++) {
        if (sorted[j].volume > 0) {
          hasVol = true;
          break;
        }
      }
      for (let j = startIdx; j <= i; j++) {
        const recency = (j - startIdx + 1) / 155;
        const decay = hasVol ? 0.35 + 0.65 * recency : recency;
        const volWeight = hasVol ? Math.max(1, sorted[j].volume) : 1;
        const w = volWeight * decay;
        weightedPriceSum += sorted[j].close * w;
        weightSum += w;
      }
      sth155d = weightSum > 0 ? weightedPriceSum / weightSum : null;
    }

    // 30-day annualized realized volatility (%)
    let vol30d: number | null = null;
    if (i >= 30) {
      let mean = 0;
      for (let j = i - 29; j <= i; j++) mean += logReturns[j];
      mean /= 30;
      let variance = 0;
      for (let j = i - 29; j <= i; j++) {
        const d = logReturns[j] - mean;
        variance += d * d;
      }
      vol30d = Math.sqrt(variance / 29) * Math.sqrt(365) * 100;
    }

    // 90-day rolling annualized Sharpe ratio
    let sharpe90d: number | null = null;
    if (i >= 90) {
      let mean = 0;
      for (let j = i - 89; j <= i; j++) mean += logReturns[j] - dailyRf;
      mean /= 90;
      let variance = 0;
      for (let j = i - 89; j <= i; j++) {
        const d = logReturns[j] - dailyRf - mean;
        variance += d * d;
      }
      const std = Math.sqrt(variance / 89);
      sharpe90d = std > 1e-6 ? clamp((mean / std) * Math.sqrt(365), -5, 8) : 0;
    }

    const { fairValue, bands } = evaluateLogBands(c.timestampSec, fit);
    const riskComp = computeRiskComponents(c.close, bands, mayerMultiple, puellMultiple, sma200w);

    result[i] = {
      ...c,
      sma200d,
      sma200w,
      wma200MonthlyPct,
      bmsb20wSma: sma140d,
      bmsb21wEma,
      pi111d: sma111d,
      pi350dx2,
      logFairValue: fairValue,
      logBandValues: bands,
      riskScore: riskComp.score,
      mayerMultiple,
      puellMultiple,
      sth155d,
      sthRealizedPrice: sthRpMap.get(c.dateStr) ?? null,
      sthSopr: sthSoprMap.get(c.dateStr) ?? null,
      mvrv: mvrvMap.get(c.dateStr) ?? null,
      vol30d,
      sharpe90d,
      drawdownPct,
    };
  }

  return result;
}

function computeAnnualizedVolAndRatios(
  history: readonly DailyBtcPoint[],
  livePrice: number
): VolatilitySummary {
  const n = history.length;
  if (n < 35) {
    return {
      vol30dPct: 45,
      vol90dPct: 50,
      vol365dPct: 55,
      sharpe1y: 0,
      sharpe90d: 0,
      sortino1y: 0,
      volHistory90d: [45],
      sharpeHistory90d: [0],
    };
  }

  const returns: number[] = [];
  for (let i = 1; i < n; i++) {
    const prev = history[i - 1].close;
    const curr = i === n - 1 && livePrice > 0 ? livePrice : history[i].close;
    if (prev > 0 && curr > 0) {
      returns.push(Math.log(curr / prev));
    }
  }

  const calcVol = (window: number): number => {
    const len = Math.min(window, returns.length);
    if (len < 5) return 0;
    const start = returns.length - len;
    let mean = 0;
    for (let i = start; i < returns.length; i++) mean += returns[i];
    mean /= len;
    let sumSq = 0;
    for (let i = start; i < returns.length; i++) {
      const d = returns[i] - mean;
      sumSq += d * d;
    }
    return Math.sqrt(sumSq / Math.max(1, len - 1)) * Math.sqrt(365) * 100;
  };

  const vol30dPct = calcVol(30);
  const vol90dPct = calcVol(90);
  const vol365dPct = calcVol(365);

  const volHistory90d: number[] = [];
  const sharpeHistory90d: number[] = [];
  const histStart = Math.max(0, n - 90);
  for (let i = histStart; i < n; i++) {
    const v = history[i].vol30d;
    if (v !== null && Number.isFinite(v) && v >= 0) volHistory90d.push(v);
    const sh = history[i].sharpe90d;
    if (sh !== null && Number.isFinite(sh)) sharpeHistory90d.push(sh);
  }
  if (volHistory90d.length > 0 && Number.isFinite(vol30dPct) && vol30dPct > 0) {
    volHistory90d[volHistory90d.length - 1] = vol30dPct;
  } else if (volHistory90d.length === 0) {
    volHistory90d.push(Number.isFinite(vol30dPct) ? vol30dPct : 45);
  }

  const rf = 0.045;
  const dailyRf = rf / 365;
  let sharpe1y = 0;
  let sharpe90d = sharpeHistory90d.length > 0 ? sharpeHistory90d[sharpeHistory90d.length - 1] : 0;
  let sortino1y = 0;

  // Live 90D annualized Sharpe
  if (returns.length >= 30) {
    const len90 = Math.min(90, returns.length);
    const start90 = returns.length - len90;
    let mean = 0;
    for (let i = start90; i < returns.length; i++) mean += returns[i] - dailyRf;
    mean /= len90;
    let sq = 0;
    for (let i = start90; i < returns.length; i++) {
      const d = returns[i] - dailyRf - mean;
      sq += d * d;
    }
    const std = Math.sqrt(sq / Math.max(1, len90 - 1));
    if (std > 1e-6) {
      sharpe90d = clamp((mean / std) * Math.sqrt(365), -5, 8);
    }
  }
  if (sharpeHistory90d.length > 0) {
    sharpeHistory90d[sharpeHistory90d.length - 1] = sharpe90d;
  } else {
    sharpeHistory90d.push(sharpe90d);
  }

  const lookbackIdx = Math.max(0, n - 366);
  const startPrice = history[lookbackIdx].close;
  const endPrice = livePrice > 0 ? livePrice : history[n - 1].close;
  if (startPrice > 0 && endPrice > 0 && vol365dPct > 1) {
    const ret1y = endPrice / startPrice - 1;
    sharpe1y = clamp((ret1y - rf) / (vol365dPct / 100), -5, 8);

    const len = Math.min(365, returns.length);
    const start = returns.length - len;
    let downSq = 0;
    for (let i = start; i < returns.length; i++) {
      const diff = returns[i] - dailyRf;
      if (diff < 0) downSq += diff * diff;
    }
    const downDev = Math.sqrt(downSq / Math.max(1, len)) * Math.sqrt(365);
    sortino1y = downDev > 0.01 ? clamp((ret1y - rf) / downDev, -6, 12) : sharpe1y;
  }

  return {
    vol30dPct,
    vol90dPct,
    vol365dPct,
    sharpe1y,
    sharpe90d,
    sortino1y,
    volHistory90d,
    sharpeHistory90d,
  };
}

export function compute7dPerformance(
  history: readonly DailyBtcPoint[],
  livePrice: number
): number {
  if (history.length < 8) return 0;
  const idx7 = Math.max(0, history.length - 8);
  const p7 = history[idx7]?.close ?? 0;
  const curr = livePrice > 0 ? livePrice : history[history.length - 1]?.close ?? 0;
  return p7 > 0 && curr > 0 ? ((curr - p7) / p7) * 100 : 0;
}

export function computeMetricsSnapshot(
  history: readonly DailyBtcPoint[],
  livePrice: number,
  blockHeight: number,
  avgBlockTimeMs = 600_000,
  isArchiveFallback = false
): BtcMetricsSnapshot {
  const n = history.length;
  const latest = history[n - 1];
  const price = Number.isFinite(livePrice) && livePrice > 0 ? livePrice : latest?.close ?? 65_000;
  const asOfDateStr = latest?.dateStr ?? formatDateUtc(Math.floor(Date.now() / 1000));
  const firstDateStr = history[0]?.dateStr ?? asOfDateStr;

  const sma200d = latest?.sma200d ?? price * 0.92;
  const sma200w = latest?.sma200w ?? sma200d * 0.65;
  const wma200MonthlyPct = latest?.wma200MonthlyPct ?? 2.5;

  const mayerVal = safeDiv(price, sma200d, 1.0);
  let mayerLowerCount = 0;
  let mayerTotalCount = 0;
  for (let i = 0; i < n; i++) {
    const m = history[i].mayerMultiple;
    if (m !== null && Number.isFinite(m)) {
      mayerTotalCount++;
      if (m < mayerVal) mayerLowerCount++;
    }
  }
  const mayer: MayerSummary = {
    value: mayerVal,
    sma200d,
    zone: getMayerZone(mayerVal),
    historicalPercentile: mayerTotalCount > 0 ? (mayerLowerCount / mayerTotalCount) * 100 : 50,
  };

  const wma200: Wma200Summary = {
    value: sma200w,
    multiple: safeDiv(price, sma200w, 1.0),
    monthlyPctHeat: wma200MonthlyPct,
    heatZone: getWma200HeatZone(wma200MonthlyPct),
  };

  const currentBlockSubsidy = getBlockSubsidyForHeight(blockHeight);
  const dailyIssuanceBtc = 144 * currentBlockSubsidy;
  const dailyIssuanceUsd = dailyIssuanceBtc * price;
  const ma365IssuanceUsd =
    latest && latest.puellMultiple && latest.puellMultiple > 0
      ? (144 * getBlockSubsidyForTimestamp(latest.timestampSec) * latest.close) / latest.puellMultiple
      : dailyIssuanceUsd;
  const puellVal = safeDiv(dailyIssuanceUsd, ma365IssuanceUsd, 1.0);
  const puell: PuellSummary = {
    value: puellVal,
    dailyIssuanceBtc,
    dailyIssuanceUsd,
    ma365IssuanceUsd,
    currentBlockSubsidy,
    zone: getPuellZone(puellVal),
  };

  const bands = latest?.logBandValues ?? [
    price * 0.45,
    price * 0.62,
    price * 0.8,
    price,
    price * 1.45,
    price * 2.1,
    price * 2.9,
  ];
  const fairValue = latest?.logFairValue ?? price;
  const riskComp = computeRiskComponents(price, bands, mayerVal, puellVal, sma200w);
  const prev7dScore = n > 7 ? history[n - 8].riskScore : riskComp.score;
  const risk: CowenRiskSummary = {
    score: riskComp.score,
    prev7dScore,
    delta7d: riskComp.score - prev7dScore,
    zone: getRiskZoneLabel(riskComp.score),
    logBandScore: riskComp.logBandScore,
    mayerScore: riskComp.mayerScore,
    puellScore: riskComp.puellScore,
    wma200Score: riskComp.wma200Score,
    logFairValue: fairValue,
    fairValueRatio: safeDiv(price, fairValue, 1),
    logBandValues: bands,
  };

  const sma20w = latest?.bmsb20wSma ?? null;
  const ema21w = latest?.bmsb21wEma ?? null;
  let bmsb: BmsbSummary;
  if (sma20w !== null && ema21w !== null && sma20w > 0 && ema21w > 0) {
    const bandHigh = Math.max(sma20w, ema21w);
    const bandLow = Math.min(sma20w, ema21w);
    const bandMid = (bandHigh + bandLow) * 0.5;
    let status: BmsbStatus = 'TESTING_BAND';
    if (price > bandHigh * 1.005) status = 'ABOVE_SUPPORT';
    else if (price < bandLow * 0.995) status = 'BELOW_RESISTANCE';
    bmsb = {
      sma20w,
      ema21w,
      bandHigh,
      bandLow,
      bandMid,
      status,
      distancePct: safeDiv(price - bandMid, bandMid, 0) * 100,
      spreadPct: safeDiv(bandHigh - bandLow, bandMid, 0) * 100,
    };
  } else {
    bmsb = {
      sma20w: null,
      ema21w: null,
      bandHigh: null,
      bandLow: null,
      bandMid: null,
      status: 'INSUFFICIENT_DATA',
      distancePct: 0,
      spreadPct: 0,
    };
  }

  const sma111d = latest?.pi111d ?? null;
  const sma350dx2 = latest?.pi350dx2 ?? null;
  const piRatio = sma111d !== null && sma350dx2 !== null ? safeDiv(sma111d, sma350dx2, 0.5) : 0.5;
  const piCycle: PiCycleSummary = {
    sma111d,
    sma350dx2,
    ratio: piRatio,
    gapPct: (piRatio - 1) * 100,
    isCrossed: sma111d !== null && sma350dx2 !== null && sma111d >= sma350dx2,
  };

  let athPrice = price;
  let athTs = latest?.timestampSec ?? Math.floor(Date.now() / 1000);
  let athDateStr = asOfDateStr;
  let prevCycleTrough = 0;
  let deepCycleFloor = 0;
  for (let i = 0; i < n; i++) {
    const pt = history[i];
    const peak = Math.max(pt.high, pt.close);
    if (peak > athPrice) {
      athPrice = peak;
      athTs = pt.timestampSec;
      athDateStr = pt.dateStr;
    }
    if (pt.dateStr >= '2021-11-10' && pt.dateStr <= '2023-02-01' && pt.drawdownPct < prevCycleTrough) {
      prevCycleTrough = pt.drawdownPct;
    }
    if (pt.dateStr >= '2017-12-17' && pt.dateStr <= '2019-03-01' && pt.drawdownPct < deepCycleFloor) {
      deepCycleFloor = pt.drawdownPct;
    }
  }
  const latestTs = latest?.timestampSec ?? Math.floor(Date.now() / 1000);
  const liveDrawdownPct = Math.min(0, safeDiv(price - athPrice, athPrice, 0) * 100);
  const drawdownHistory90d: number[] = [];
  for (let i = Math.max(0, n - 90); i < n; i++) {
    drawdownHistory90d.push(history[i].drawdownPct);
  }
  if (drawdownHistory90d.length > 0) {
    drawdownHistory90d[drawdownHistory90d.length - 1] = liveDrawdownPct;
  } else {
    drawdownHistory90d.push(liveDrawdownPct);
  }

  const ath: AthSummary = {
    athPrice,
    athDateStr,
    drawdownPct: liveDrawdownPct,
    daysSinceAth: Math.max(0, Math.round((latestTs - athTs) / DAY_SEC)),
    prevCycleTroughPct: prevCycleTrough < -30 ? prevCycleTrough : -77.6,
    deepCycleFloorPct: deepCycleFloor < -30 ? deepCycleFloor : -84.0,
    drawdownHistory90d,
  };

  const volatility = computeAnnualizedVolAndRatios(history, price);
  const supply = computeSupplyScarcity(blockHeight, avgBlockTimeMs);
  const change7dPct = compute7dPerformance(history, price);

  return {
    asOfDateStr,
    asOfPrice: price,
    candleCount: n,
    firstDateStr,
    isArchiveFallback,
    change7dPct,
    risk,
    bmsb,
    mayer,
    wma200,
    puell,
    piCycle,
    volatility,
    ath,
    supply,
  };
}

export function filterHistoryByTimeframe(
  history: readonly DailyBtcPoint[],
  timeframe: BtcTimeframe
): DailyBtcPoint[] {
  if (history.length === 0) return [];
  if (timeframe === 'ALL') return history.slice();

  const daysMap: Record<Exclude<BtcTimeframe, 'ALL'>, number> = {
    '30D': 30,
    '90D': 90,
    '1Y': 365,
    '4Y': 1461,
  };
  const cutoffTs = history[history.length - 1].timestampSec - daysMap[timeframe] * DAY_SEC;
  let startIdx = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].timestampSec <= cutoffTs) {
      startIdx = i;
      break;
    }
  }
  return history.slice(startIdx);
}

// =============================================================================
// HASH RIBBONS COMPUTATION (30D vs 60D SMA HASHRATE)
// =============================================================================

export function computeHashrateRibbons(
  rawPoints: ReadonlyArray<{ timestampSec: number; hashrateEh: number }>
): { history: HashratePoint[]; status: HashRibbonStatus; latestEh: number } {
  const valid = rawPoints
    .filter((p) => Number.isFinite(p.timestampSec) && Number.isFinite(p.hashrateEh) && p.hashrateEh > 0)
    .sort((a, b) => a.timestampSec - b.timestampSec);

  if (valid.length === 0) {
    return { history: [], status: 'HEALTHY', latestEh: 0 };
  }

  const n = valid.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + valid[i].hashrateEh;
  }

  const history: HashratePoint[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const sma30Eh = i + 1 >= 30 ? (prefix[i + 1] - prefix[i + 1 - 30]) / 30 : null;
    const sma60Eh = i + 1 >= 60 ? (prefix[i + 1] - prefix[i + 1 - 60]) / 60 : null;
    history[i] = {
      timestampSec: valid[i].timestampSec,
      dateStr: formatDateUtc(valid[i].timestampSec),
      hashrateEh: valid[i].hashrateEh,
      sma30Eh,
      sma60Eh,
    };
  }

  const latest = history[n - 1];
  let status: HashRibbonStatus = 'HEALTHY';
  if (latest.sma30Eh !== null && latest.sma60Eh !== null) {
    if (latest.sma30Eh < latest.sma60Eh) {
      status = 'CAPITULATION';
    } else {
      const lookbackStart = Math.max(0, n - 15);
      for (let i = lookbackStart; i < n - 1; i++) {
        const pt = history[i];
        if (pt.sma30Eh !== null && pt.sma60Eh !== null && pt.sma30Eh < pt.sma60Eh) {
          status = 'RECOVERY';
          break;
        }
      }
    }
  }

  return {
    history,
    status,
    latestEh: latest.hashrateEh,
  };
}

// =============================================================================
// TAB 2: BLACK-76 OPTIONS SKEW, 7D-30D IV TERM STRUCTURE & PERP POSITIONING
// =============================================================================

/** Abramowitz & Stegun 7.1.26 standard normal CDF approximation (error < 7.5e-8). */
function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const poly =
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/** Exact Black-76 forward option delta from (F, K, T_years, ivDecimal). */
function black76Delta(
  forwardPrice: number,
  strike: number,
  timeYears: number,
  ivDecimal: number,
  optionType: 'C' | 'P'
): number {
  if (forwardPrice <= 0 || strike <= 0 || timeYears <= 0 || ivDecimal <= 0) return 0;
  const sqrtT = Math.sqrt(timeYears);
  const denom = ivDecimal * sqrtT;
  if (denom < 1e-8) return optionType === 'C' ? (forwardPrice > strike ? 1 : 0) : forwardPrice < strike ? -1 : 0;
  const d1 = (Math.log(forwardPrice / strike) + 0.5 * ivDecimal * ivDecimal * timeYears) / denom;
  const callDelta = normCdf(d1);
  return optionType === 'C' ? callDelta : callDelta - 1;
}

/** Linearly interpolates IV at a target delta from a sorted (ascending by delta) array of { delta, iv }. */
function interpolateIvAtDelta(
  pts: ReadonlyArray<{ delta: number; iv: number }>,
  targetDelta: number,
  maxEdgeGap = 0.12
): number | null {
  if (pts.length === 0) return null;
  if (pts.length === 1) {
    return Math.abs(pts[0].delta - targetDelta) <= maxEdgeGap ? pts[0].iv : null;
  }
  if (targetDelta <= pts[0].delta) {
    return Math.abs(pts[0].delta - targetDelta) <= maxEdgeGap ? pts[0].iv : null;
  }
  const last = pts[pts.length - 1];
  if (targetDelta >= last.delta) {
    return Math.abs(last.delta - targetDelta) <= maxEdgeGap ? last.iv : null;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a.delta <= targetDelta && b.delta >= targetDelta) {
      const span = b.delta - a.delta;
      if (span < 1e-6) return (a.iv + b.iv) * 0.5;
      const w = (targetDelta - a.delta) / span;
      return a.iv + w * (b.iv - a.iv);
    }
  }
  return null;
}

interface ExpirySurfacePoint {
  timeYears: number;
  atmIvPct: number;
  skew25d: number | null;
  call10dIv: number | null;
  call25dIv: number | null;
  put25dIv: number | null;
  put10dIv: number | null;
}

function interpolateConstantMaturityIv(
  surfaces: readonly ExpirySurfacePoint[],
  targetYears: number
): number | null {
  if (surfaces.length === 0) return null;
  if (surfaces.length === 1) return surfaces[0].atmIvPct;

  if (targetYears <= surfaces[0].timeYears) {
    return surfaces[0].atmIvPct;
  }
  const last = surfaces[surfaces.length - 1];
  if (targetYears >= last.timeYears) {
    return last.atmIvPct;
  }

  for (let i = 0; i < surfaces.length - 1; i++) {
    const a = surfaces[i];
    const b = surfaces[i + 1];
    if (a.timeYears <= targetYears && b.timeYears >= targetYears) {
      const span = b.timeYears - a.timeYears;
      if (span < 1e-7) return (a.atmIvPct + b.atmIvPct) * 0.5;
      // Exact constant-maturity total-variance (w = sigma^2 * T) interpolation
      const sigA = a.atmIvPct / 100;
      const sigB = b.atmIvPct / 100;
      const varA = sigA * sigA * a.timeYears;
      const varB = sigB * sigB * b.timeYears;
      const frac = (targetYears - a.timeYears) / span;
      const targetVar = Math.max(1e-8, varA + frac * (varB - varA));
      return Math.sqrt(targetVar / targetYears) * 100;
    }
  }
  return null;
}

function interpolateConstantMaturityLinear(
  surfaces: readonly ExpirySurfacePoint[],
  targetYears: number,
  getter: (s: ExpirySurfacePoint) => number | null
): number | null {
  const valid: Array<{ timeYears: number; val: number }> = [];
  for (let i = 0; i < surfaces.length; i++) {
    const v = getter(surfaces[i]);
    if (v !== null && Number.isFinite(v)) {
      valid.push({ timeYears: surfaces[i].timeYears, val: v });
    }
  }
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0].val;
  if (targetYears <= valid[0].timeYears) return valid[0].val;
  const last = valid[valid.length - 1];
  if (targetYears >= last.timeYears) return last.val;

  for (let i = 0; i < valid.length - 1; i++) {
    const a = valid[i];
    const b = valid[i + 1];
    if (a.timeYears <= targetYears && b.timeYears >= targetYears) {
      const span = b.timeYears - a.timeYears;
      if (span < 1e-7) return (a.val + b.val) * 0.5;
      const frac = (targetYears - a.timeYears) / span;
      return a.val + frac * (b.val - a.val);
    }
  }
  return null;
}

const DERIBIT_TERM_TENORS: ReadonlyArray<{ tenorDays: number; label: string }> = [
  { tenorDays: 7, label: '7D' },
  { tenorDays: 14, label: '14D' },
  { tenorDays: 30, label: '30D' },
  { tenorDays: 60, label: '60D' },
  { tenorDays: 90, label: '90D' },
];

export function computeDeribitSurface(
  options: readonly DeribitOptionRawQuote[],
  nowMs = Date.now()
): {
  skew25d: number | null;
  iv7d: number | null;
  iv30d: number | null;
  ivTermSpreadPct: number | null;
  ivTermCurve: DeribitIvTermPoint[];
  volSmile30d: DeribitVolSmile30d | null;
  parsedCount: number;
} {
  if (options.length === 0) {
    return {
      skew25d: null,
      iv7d: null,
      iv30d: null,
      ivTermSpreadPct: null,
      ivTermCurve: [],
      volSmile30d: null,
      parsedCount: 0,
    };
  }

  const byExpiry = new Map<number, DeribitOptionRawQuote[]>();
  let parsedCount = 0;
  for (let i = 0; i < options.length; i++) {
    const o = options[i];
    const tDays = (o.expiryMs - nowMs) / DAY_MS;
    if (tDays < 1.5 || tDays > 365) continue;
    if (o.markIvPct <= 5 || o.markIvPct > 300 || o.underlyingPrice <= 100) continue;
    // Skip dead/untraded far-OTM quotes when liquidity exists
    if (o.openInterest <= 0 && o.volume <= 0) continue;
    const arr = byExpiry.get(o.expiryMs) ?? [];
    arr.push(o);
    byExpiry.set(o.expiryMs, arr);
    parsedCount++;
  }

  const surfaces: ExpirySurfacePoint[] = [];
  for (const [expiryMs, quotes] of byExpiry.entries()) {
    const timeYears = (expiryMs - nowMs) / (365.25 * DAY_MS);
    const callPts: Array<{ delta: number; iv: number }> = [];
    const putPts: Array<{ delta: number; iv: number }> = [];

    for (const q of quotes) {
      const delta = black76Delta(
        q.underlyingPrice,
        q.strike,
        timeYears,
        q.markIvPct / 100,
        q.optionType
      );
      if (q.optionType === 'C' && delta > 0.02 && delta < 0.98) {
        callPts.push({ delta, iv: q.markIvPct });
      } else if (q.optionType === 'P' && delta < -0.02 && delta > -0.98) {
        putPts.push({ delta, iv: q.markIvPct });
      }
    }

    if (callPts.length < 3 && putPts.length < 3) continue;
    callPts.sort((a, b) => a.delta - b.delta);
    putPts.sort((a, b) => a.delta - b.delta);

    const callAtm = interpolateIvAtDelta(callPts, 0.5);
    const putAtm = interpolateIvAtDelta(putPts, -0.5);
    const atmIvPct =
      callAtm !== null && putAtm !== null
        ? (callAtm + putAtm) * 0.5
        : callAtm ?? putAtm;
    if (atmIvPct === null || !Number.isFinite(atmIvPct)) continue;

    const call10dIv = interpolateIvAtDelta(callPts, 0.1, 0.06);
    const call25dIv = interpolateIvAtDelta(callPts, 0.25, 0.12);
    const put25dIv = interpolateIvAtDelta(putPts, -0.25, 0.12);
    const put10dIv = interpolateIvAtDelta(putPts, -0.1, 0.06);
    const skew25d =
      put25dIv !== null && call25dIv !== null && Number.isFinite(put25dIv - call25dIv)
        ? put25dIv - call25dIv
        : null;

    surfaces.push({
      timeYears,
      atmIvPct,
      skew25d,
      call10dIv,
      call25dIv,
      put25dIv,
      put10dIv,
    });
  }

  surfaces.sort((a, b) => a.timeYears - b.timeYears);
  if (surfaces.length === 0) {
    return {
      skew25d: null,
      iv7d: null,
      iv30d: null,
      ivTermSpreadPct: null,
      ivTermCurve: [],
      volSmile30d: null,
      parsedCount,
    };
  }

  const target30Y = 30 / 365.25;
  const iv7d = interpolateConstantMaturityIv(surfaces, 7 / 365.25);
  const iv30d = interpolateConstantMaturityIv(surfaces, target30Y);
  const skew25d = interpolateConstantMaturityLinear(surfaces, target30Y, (s) => s.skew25d);
  const ivTermSpreadPct =
    iv7d !== null && iv30d !== null ? iv7d - iv30d : null;

  // Multi-tenor constant-maturity ATM IV curve across live available surface range
  const minSurfaceDays = surfaces[0].timeYears * 365.25;
  const maxSurfaceDays = surfaces[surfaces.length - 1].timeYears * 365.25;
  const ivTermCurve: DeribitIvTermPoint[] = [];
  for (let i = 0; i < DERIBIT_TERM_TENORS.length; i++) {
    const t = DERIBIT_TERM_TENORS[i];
    if (t.tenorDays < minSurfaceDays - 2.5 || t.tenorDays > maxSurfaceDays + 7.0) {
      continue;
    }
    const ivPct = interpolateConstantMaturityIv(surfaces, t.tenorDays / 365.25);
    if (ivPct !== null && Number.isFinite(ivPct) && ivPct > 0) {
      ivTermCurve.push({ tenorDays: t.tenorDays, label: t.label, ivPct });
    }
  }

  // 30D constant-maturity volatility smile across 10D/25D calls, ATM, and 25D/10D puts
  const call10dIv = interpolateConstantMaturityLinear(surfaces, target30Y, (s) => s.call10dIv);
  const call25dIv = interpolateConstantMaturityLinear(surfaces, target30Y, (s) => s.call25dIv);
  const put25dIv = interpolateConstantMaturityLinear(surfaces, target30Y, (s) => s.put25dIv);
  const put10dIv = interpolateConstantMaturityLinear(surfaces, target30Y, (s) => s.put10dIv);
  const hasSmile =
    iv30d !== null ||
    call25dIv !== null ||
    put25dIv !== null ||
    call10dIv !== null ||
    put10dIv !== null;
  const volSmile30d: DeribitVolSmile30d | null = hasSmile
    ? {
        call10dIv,
        call25dIv,
        atmIv: iv30d,
        put25dIv,
        put10dIv,
      }
    : null;

  return {
    skew25d,
    iv7d,
    iv30d,
    ivTermSpreadPct,
    ivTermCurve,
    volSmile30d,
    parsedCount,
  };
}

export function computeDerivativesSnapshot(
  raw: DerivativesRawPayload,
  btcMarketCapUsd: number,
  source: string,
  tier: 'FREE' | 'PAID_KEY',
  fetchedAtMs: number
): DerivativesSnapshot {
  const aggregatedOiUsd = raw.venues.reduce((s, v) => s + v.oiUsd, 0);
  const oiWeightedFundingAnnPct =
    aggregatedOiUsd > 0
      ? raw.venues.reduce((s, v) => s + v.oiUsd * v.fundingAnnPct, 0) / aggregatedOiUsd
      : 0;
  const oiToMcapPct =
    btcMarketCapUsd > 1e9 ? (aggregatedOiUsd / btcMarketCapUsd) * 100 : 0;

  const todayStr = formatDateUtc(Math.floor(fetchedAtMs / 1000));
  const oiHist = raw.oiHistory30d.slice();
  if (aggregatedOiUsd > 1e6) {
    if (oiHist.length > 0 && oiHist[oiHist.length - 1].dateStr === todayStr) {
      oiHist[oiHist.length - 1] = { dateStr: todayStr, oiUsd: aggregatedOiUsd };
    } else {
      oiHist.push({ dateStr: todayStr, oiUsd: aggregatedOiUsd });
    }
  }

  let oiChange7dPct: number | null = null;
  let oiDrawdown30dPct: number | null = null;
  if (oiHist.length >= 2) {
    const latestOi = oiHist[oiHist.length - 1].oiUsd;
    if (oiHist.length >= 8) {
      const prev7 = oiHist[oiHist.length - 8].oiUsd;
      if (prev7 > 0) oiChange7dPct = ((latestOi - prev7) / prev7) * 100;
    }
    let peak30 = 0;
    for (const p of oiHist) if (p.oiUsd > peak30) peak30 = p.oiUsd;
    if (peak30 > 0) {
      oiDrawdown30dPct = Math.min(0, ((latestOi - peak30) / peak30) * 100);
    }
  }

  const surface = computeDeribitSurface(raw.options, fetchedAtMs);

  // RED FLAG: CROWDED LEVERAGE (> +25% ann funding + rising OI/MCap)
  const risingOi =
    (oiChange7dPct !== null && oiChange7dPct > 0) ||
    (oiChange7dPct === null && oiToMcapPct > 1.25);
  const crowdedLeverageFlag = oiWeightedFundingAnnPct > 25 && risingOi;

  // GREEN FLAG: CAPITULATION / FLUSH BUY (funding < 0% after >= 15% OI wipeout OR 7D IV > 30D IV backwardation)
  const oiWipeoutFlush =
    oiWeightedFundingAnnPct < 0 &&
    ((oiDrawdown30dPct !== null && oiDrawdown30dPct <= -15) ||
      (oiChange7dPct !== null && oiChange7dPct <= -15));
  const backwardationSpike =
    surface.ivTermSpreadPct !== null && surface.ivTermSpreadPct > 0;
  const capitulationFlushFlag = oiWipeoutFlush || backwardationSpike;
  const capitulationReason =
    oiWipeoutFlush && backwardationSpike
      ? 'DUAL CAPITULATION'
      : oiWipeoutFlush
        ? 'OI WIPEOUT + NEG FUNDING'
        : backwardationSpike
          ? '7D>30D IV BACKWARDATION'
          : null;

  return {
    venues: raw.venues,
    oiWeightedFundingAnnPct,
    aggregatedOiUsd,
    oiToMcapPct,
    oiChange7dPct,
    oiDrawdown30dPct,
    oiHistory30d: oiHist.slice(-30),
    fundingHistory30d: raw.fundingHistory30d.slice(-30),
    deribitSkew25d: surface.skew25d,
    deribitIv7d: surface.iv7d,
    deribitIv30d: surface.iv30d,
    ivTermSpreadPct: surface.ivTermSpreadPct,
    ivTermCurve: surface.ivTermCurve,
    volSmile30d: surface.volSmile30d,
    dvolIndex: raw.dvolIndex,
    optionsParsedCount: surface.parsedCount,
    crowdedLeverageFlag,
    capitulationFlushFlag,
    capitulationReason,
    source,
    tier,
    cadence: 'INTRADAY',
    asOfDateStr: todayStr,
    lastUpdatedMs: fetchedAtMs,
    isLive: raw.venues.length > 0 || surface.parsedCount > 0,
  };
}

// =============================================================================
// TAB 3: ON-CHAIN VALUATION & SUPPLY ABSORPTION FLOWS
// =============================================================================

export function computeOnChainFlowsSnapshot(params: {
  history: readonly DailyBtcPoint[];
  livePrice: number;
  dailyIssuanceBtc: number;
  coinMetricsMvrv: CoinMetricsMvrvPayload | null;
  snapshot: OnChainFlowsSnapshotFile | null;
  offshoreQuote: OffshoreSpotQuote | null;
  premiumHistory: ReadonlyArray<{ timestampMs: number; premiumPct: number }>;
  stablecoins: StablecoinSupplyPayload | null;
  stablecoinsAsOf: string;
  stablecoinsUpdatedMs: number;
}): OnChainFlowsSnapshot {
  const {
    history,
    livePrice,
    dailyIssuanceBtc,
    coinMetricsMvrv,
    snapshot,
    offshoreQuote,
    premiumHistory,
    stablecoins,
    stablecoinsAsOf,
    stablecoinsUpdatedMs,
  } = params;

  const now = Date.now();
  const todayStr = formatDateUtc(Math.floor(now / 1000));
  const todayUtcMidnightMs = dateStrToMs(todayStr);
  const utcCalendarDaysAgo = (dateStr: string): number =>
    dateStr.length === 10
      ? Math.max(0, Math.round((todayUtcMidnightMs - dateStrToMs(dateStr)) / DAY_MS))
      : 0;
  const latestCandle = history[history.length - 1];
  const price = livePrice > 0 ? livePrice : latestCandle?.close ?? 65_000;

  // Build date -> BTC close lookup for converting USD-only ETF flows into BTC
  const btcCloseByDate = new Map<string, number>();
  for (let i = 0; i < history.length; i++) {
    btcCloseByDate.set(history[i].dateStr, history[i].close);
  }

  // 1. MVRV (Prefer Paid Entity-Adjusted -> CoinMetrics Live T-1 Network MVRV -> BGeometrics 7D lag)
  const snapOnchain = snapshot?.onchain ?? null;
  const hasPaidMvrv =
    snapOnchain !== null &&
    snapOnchain.tier === 'PAID_KEY' &&
    snapOnchain.mvrv.length > 0;
  let mvrvVal = 1.5;
  let mvrvSource = 'SYNCING...';
  let mvrvSourceLabel = 'SYNCING...';
  let mvrvIsEntityAdjusted = false;
  let mvrvTier: 'FREE' | 'PAID_KEY' = 'FREE';
  let mvrvDelayed = false;
  let mvrvLagDays = 0;
  let mvrvAsOf = todayStr;
  let mvrvHistory: DateValuePoint[] = [];

  if (hasPaidMvrv && snapOnchain) {
    mvrvHistory = snapOnchain.mvrv;
    mvrvVal = mvrvHistory[mvrvHistory.length - 1].value;
    mvrvIsEntityAdjusted = snapOnchain.mvrvIsEntityAdjusted ?? true;
    mvrvSource = `${snapOnchain.source} (${mvrvIsEntityAdjusted ? 'ENTITY-ADJ' : 'NET MVRV'})`;
    mvrvSourceLabel = mvrvIsEntityAdjusted ? 'ENTITY-ADJ' : 'NET MVRV';
    mvrvTier = 'PAID_KEY';
    mvrvDelayed = false;
    mvrvLagDays = 0;
    mvrvAsOf = snapOnchain.mvrvAsOfDate || mvrvHistory[mvrvHistory.length - 1].date;
  } else if (coinMetricsMvrv && coinMetricsMvrv.mvrvHistory.length > 0) {
    mvrvHistory = coinMetricsMvrv.mvrvHistory;
    // Live-adjust latest CoinMetrics T-1 Network MVRV by spot / T-1 close ratio so it breathes with live price!
    const cmLast = mvrvHistory[mvrvHistory.length - 1];
    const refClose = btcCloseByDate.get(cmLast.date) ?? latestCandle?.close ?? price;
    mvrvVal = refClose > 0 ? cmLast.value * (price / refClose) : cmLast.value;
    mvrvIsEntityAdjusted = false;
    mvrvSource = 'COINMETRICS NET MVRV (T-1)';
    mvrvSourceLabel = 'NET MVRV';
    mvrvTier = 'FREE';
    mvrvDelayed = false;
    mvrvLagDays = 1;
    mvrvAsOf = cmLast.date;
  } else if (snapOnchain && snapOnchain.mvrv.length > 0) {
    mvrvHistory = snapOnchain.mvrv;
    mvrvVal = mvrvHistory[mvrvHistory.length - 1].value;
    mvrvIsEntityAdjusted = Boolean(snapOnchain.mvrvIsEntityAdjusted);
    mvrvAsOf = snapOnchain.mvrvAsOfDate || mvrvHistory[mvrvHistory.length - 1].date;
    const hasValidMvrvDate = mvrvAsOf.length === 10;
    const computedLag = hasValidMvrvDate
      ? utcCalendarDaysAgo(mvrvAsOf)
      : snapOnchain.lagDays ?? 0;
    mvrvLagDays = computedLag;
    mvrvDelayed = hasValidMvrvDate
      ? computedLag >= 3
      : Boolean(snapOnchain.isDelayedFreeTier) || mvrvLagDays >= 3;
    mvrvSource = mvrvDelayed
      ? `${snapOnchain.source} (${mvrvLagDays}D LAG)`
      : mvrvIsEntityAdjusted
        ? `${snapOnchain.source} (ENTITY-ADJ)`
        : `NET MVRV (T-${Math.max(1, mvrvLagDays)})`;
    mvrvSourceLabel = mvrvIsEntityAdjusted ? 'ENTITY-ADJ' : 'NET MVRV';
  }

  // 2. STH Realized Price & STH-SOPR (preserve honest proxy vs BGeometrics 7D lag & exact asOfDate!)
  const liveProxyPrice = latestCandle?.sth155d ?? price;
  const snapSthRp = snapOnchain?.sthRealizedPrice ?? [];
  const snapSthSopr = snapOnchain?.sthSopr ?? [];
  const hasExternalSthRp = snapSthRp.length > 0;
  const sthRpVal = hasExternalSthRp
    ? snapSthRp[snapSthRp.length - 1].value
    : liveProxyPrice;
  const sthSoprVal = snapSthSopr.length > 0 ? snapSthSopr[snapSthSopr.length - 1].value : null;
  const priceToSthRpRatio = safeDiv(price, sthRpVal, 1);
  const sthDistPct = (priceToSthRpRatio - 1) * 100;
  const sthDipBuySignal =
    sthDistPct >= -5.0 &&
    sthDistPct <= 4.0 &&
    (sthSoprVal === null || (sthSoprVal >= 0.94 && sthSoprVal <= 1.04));

  const sthIsProxy =
    !hasExternalSthRp ||
    Boolean(snapOnchain?.sthIsProxy) ||
    (snapOnchain !== null &&
      snapOnchain.sthIsProxy === undefined &&
      snapOnchain.source.toUpperCase().includes('PROXY'));
  const sthAsOf = hasExternalSthRp
    ? snapOnchain?.sthAsOfDate || snapSthRp[snapSthRp.length - 1].date
    : latestCandle?.dateStr ?? todayStr;
  const sthAgeDays = utcCalendarDaysAgo(sthAsOf);
  const sthLagDays = sthIsProxy
    ? 0
    : Math.max(snapOnchain?.lagDays ?? 0, sthAgeDays >= 3 ? sthAgeDays : 0);
  const sthDelayed = !sthIsProxy && (Boolean(snapOnchain?.isDelayedFreeTier) || sthLagDays >= 3);
  const sthSourceLabel = sthIsProxy
    ? '155D PROXY'
    : sthDelayed
      ? `BGEOMETRICS (${sthLagDays}D LAG)`
      : snapOnchain?.source ?? '155D PROXY';
  const sthSource = sthIsProxy
    ? '155D STH PROXY (LIVE)'
    : sthDelayed && snapOnchain
      ? `${snapOnchain.source} (${sthLagDays}D LAG)`
      : snapOnchain?.source ?? '155D STH PROXY (LIVE)';

  // 3. LTH 30D Net Position Change (honestly distinguish true >155D LTH vs Cold Storage proxy!)
  const lthHist = snapOnchain?.lthNetPositionChange30d ?? [];
  const lthLatest = lthHist.length > 0 ? lthHist[lthHist.length - 1] : null;
  const lthChange = lthLatest ? lthLatest.value : null;
  const lthStance: 'ACCUMULATING' | 'DISTRIBUTING' | 'NEUTRAL' | 'UNAVAILABLE' =
    lthChange === null
      ? 'UNAVAILABLE'
      : lthChange > 15_000
        ? 'ACCUMULATING'
        : lthChange < -15_000
          ? 'DISTRIBUTING'
          : 'NEUTRAL';

  const rawLthSource = snapOnchain?.lthSource || snapOnchain?.source || '';
  const lthIsProxy =
    snapOnchain?.lthIsProxy !== undefined
      ? Boolean(snapOnchain.lthIsProxy)
      : rawLthSource.toUpperCase().includes('PROXY') ||
        rawLthSource.toUpperCase().includes('COLD_STORAGE') ||
        (snapOnchain?.tier === 'FREE' && !rawLthSource.toUpperCase().includes('BGEOMETRICS_LTH'));
  const lthAsOf = snapOnchain?.lthAsOfDate || lthLatest?.date || todayStr;
  const lthAgeDays = lthLatest ? utcCalendarDaysAgo(lthAsOf) : 0;
  const lthLagDays = lthIsProxy
    ? Math.min(1, lthAgeDays)
    : Math.max(snapOnchain?.lagDays ?? 0, lthAgeDays >= 3 ? lthAgeDays : 0);
  const lthDelayed = !lthIsProxy && (Boolean(snapOnchain?.isDelayedFreeTier) || lthLagDays >= 3);
  const lthSourceLabel = !lthLatest
    ? 'SYNCING'
    : lthIsProxy
      ? 'COLD STORAGE PROXY'
      : lthDelayed
        ? `BGEOMETRICS LTH (${lthLagDays}D LAG)`
        : rawLthSource || 'ON-CHAIN LTH';
  const lthSource = !lthLatest
    ? 'REQUIRES ONCHAIN FEED'
    : lthIsProxy
      ? 'COINMETRICS COLD STORAGE (LTH PROXY)'
      : lthDelayed
        ? `${rawLthSource || 'BGEOMETRICS'} (${lthLagDays}D LAG)`
        : rawLthSource || 'ON-CHAIN LTH';

  // 4. 5 US-Trading-Day Rolling Spot BTC ETF Net Flows vs ~450 BTC/day Mined Issuance
  const rawEtf = snapshot?.etfFlows?.daily ?? [];
  const normalizedEtf: EtfFlowDailyPoint[] = rawEtf
    .map((pt) => {
      const refBtcPrice = btcCloseByDate.get(pt.date) ?? price;
      const btcVal =
        pt.netFlowBtc !== null && Number.isFinite(pt.netFlowBtc)
          ? pt.netFlowBtc
          : pt.netFlowUsdM !== null && Number.isFinite(pt.netFlowUsdM) && refBtcPrice > 0
            ? (pt.netFlowUsdM * 1_000_000) / refBtcPrice
            : null;
      const usdMVal =
        pt.netFlowUsdM !== null && Number.isFinite(pt.netFlowUsdM)
          ? pt.netFlowUsdM
          : btcVal !== null
            ? (btcVal * refBtcPrice) / 1_000_000
            : null;
      return {
        date: pt.date,
        netFlowUsdM: usdMVal,
        netFlowBtc: btcVal,
      };
    })
    .filter((pt) => pt.netFlowBtc !== null || pt.netFlowUsdM !== null)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const last5TradingDays = normalizedEtf.slice(-5);
  let rolling5dNetBtc = 0;
  let rolling5dNetUsdM = 0;
  for (const pt of last5TradingDays) {
    rolling5dNetBtc += pt.netFlowBtc ?? 0;
    rolling5dNetUsdM += pt.netFlowUsdM ?? 0;
  }
  const avgDaily5dBtc =
    last5TradingDays.length > 0 ? rolling5dNetBtc / last5TradingDays.length : 0;
  const safeIssuance = Math.max(1, dailyIssuanceBtc > 0 ? dailyIssuanceBtc : 450);
  const absorptionMultiple = avgDaily5dBtc / safeIssuance;

  // 5. Coinbase vs Offshore Spot Premium % (strict < 60_000ms timestamp sync guard!)
  let premiumPct: number | null = null;
  let syncDeltaMs = 0;
  if (
    offshoreQuote &&
    offshoreQuote.coinbasePrice !== null &&
    offshoreQuote.offshorePrice !== null &&
    offshoreQuote.offshorePrice > 0
  ) {
    syncDeltaMs = Math.abs(offshoreQuote.coinbaseTsMs - offshoreQuote.offshoreTsMs);
    if (syncDeltaMs < 60_000) {
      premiumPct =
        ((offshoreQuote.coinbasePrice - offshoreQuote.offshorePrice) /
          offshoreQuote.offshorePrice) *
        100;
    }
  }

  return {
    mvrv: {
      value: mvrvVal,
      zone: getMvrvZone(mvrvVal),
      isTopAlert: mvrvVal > 3.0,
      isDeepValueAlert: mvrvVal < 1.0,
      isEntityAdjusted: mvrvIsEntityAdjusted,
      source: mvrvSource,
      sourceLabel: mvrvSourceLabel,
      tier: mvrvTier,
      isDelayedFreeTier: mvrvDelayed,
      lagDays: mvrvLagDays,
      asOfDate: mvrvAsOf,
      asOfDateStr: mvrvAsOf,
      history: mvrvHistory.slice(-365),
      history1y: mvrvHistory.slice(-365),
    },
    sth: {
      realizedPrice: sthRpVal,
      liveProxyPrice,
      sopr: sthSoprVal,
      priceToSthRpRatio,
      distancePct: sthDistPct,
      dipBuySignal: sthDipBuySignal,
      source: sthSource,
      sourceLabel: sthSourceLabel,
      isProxy: sthIsProxy,
      isDelayedFreeTier: sthDelayed,
      lagDays: sthLagDays,
      asOfDate: sthAsOf,
      asOfDateStr: sthAsOf,
      rpHistory: snapSthRp.slice(-365),
      soprHistory: snapSthSopr.slice(-365),
    },
    lthNetPosition30d: {
      btcChange30d: lthChange,
      stance: lthStance,
      source: lthSource,
      sourceLabel: lthSourceLabel,
      isProxy: lthIsProxy,
      isDelayedFreeTier: lthDelayed,
      lagDays: lthLagDays,
      asOfDate: lthAsOf,
      asOfDateStr: lthAsOf,
      history: lthHist.slice(-180),
      history90d: lthHist.slice(-90),
    },
    etfFlows: {
      rolling5dNetBtc,
      rolling5dNetUsdM,
      avgDaily5dBtc,
      dailyIssuanceBtc: safeIssuance,
      absorptionMultiple,
      bullishAbsorptionFlag: absorptionMultiple > 2.0,
      daily: normalizedEtf.slice(-30),
      source: snapshot?.etfFlows?.source ?? 'SYNCING...',
      tier: snapshot?.etfFlows?.tier ?? 'FREE',
      cadence: 'DAILY',
      asOfDateStr:
        normalizedEtf[normalizedEtf.length - 1]?.date ??
        snapshot?.etfFlows?.asOfDate ??
        todayStr,
      lastUpdatedMs: snapshot?.generatedAtMs ?? 0,
      isLive: normalizedEtf.length > 0,
    },
    coinbasePremium: {
      premiumPct,
      coinbasePrice: offshoreQuote?.coinbasePrice ?? null,
      offshorePrice: offshoreQuote?.offshorePrice ?? null,
      offshoreVenueLabel: offshoreQuote?.offshoreVenueLabel ?? 'OFFSHORE',
      institutionalBuyFlag: premiumPct !== null && premiumPct > 0.05,
      syncDeltaMs,
      history: premiumHistory.slice(-60),
      lastUpdatedMs: offshoreQuote ? Math.max(offshoreQuote.coinbaseTsMs, offshoreQuote.offshoreTsMs) : 0,
      isLive: premiumPct !== null,
    },
    stablecoins: {
      totalMcapUsdB: stablecoins?.totalMcapUsdB ?? 0,
      change30dUsdB: stablecoins?.change30dUsdB ?? 0,
      change30dPct: stablecoins?.change30dPct ?? 0,
      expandingFlag: (stablecoins?.change30dPct ?? 0) > 0,
      history90d: stablecoins?.history90d ?? [],
      source: stablecoins ? 'DEFILLAMA' : 'SYNCING...',
      cadence: 'DAILY',
      asOfDateStr: stablecoinsAsOf || todayStr,
      lastUpdatedMs: stablecoinsUpdatedMs,
      isLive: stablecoins !== null,
    },
    lastUpdatedMs: now,
  };
}

// =============================================================================
// TAB 4: MACRO PLUMBING (EXACT UNIT-NORMALIZED US NET LIQUIDITY, G3, SOFR-IORB)
// =============================================================================

export function computeMacroPlumbingSnapshot(
  macroFile: MacroSnapshotFile | null,
  liveTreasuryNyFed: LiveTreasuryAndNyFedPayload | null,
  sourceLabel: string
): MacroPlumbingSnapshot {
  const now = Date.now();
  const todayStr = formatDateUtc(Math.floor(now / 1000));

  const walclSeries = macroFile?.series?.WALCL ?? [];
  const wdtgalSeries = macroFile?.series?.WDTGAL ?? [];
  const fredRrpSeries = macroFile?.series?.RRPONTSYD ?? [];
  const ecbSeries = macroFile?.series?.ECBASSETSW ?? [];
  const bojSeries = macroFile?.series?.JPNASSETS ?? [];
  const eurUsdSeries = macroFile?.series?.DEXUSEU ?? [];
  const usdJpySeries = macroFile?.series?.DEXJPUS ?? [];
  const tipsSeries = macroFile?.series?.DFII10 ?? [];
  const dxyBroadSeries = macroFile?.series?.DTWEXBGS ?? [];
  const reservesSeries = macroFile?.series?.WRESBAL ?? [];
  const fredSofrSeries = macroFile?.series?.SOFR ?? [];
  const iorbSeries = macroFile?.series?.IORB ?? [];

  // Merge FRED weekly WDTGAL (Millions USD) with live daily US Treasury Fiscal Data TGA (Millions USD)
  const dailyTga = liveTreasuryNyFed?.dailyTgaMillionsUsd ?? macroFile?.dailyTgaMillionsUsd ?? [];
  const mergedTga = mergeDateSeries(wdtgalSeries, dailyTga);
  const usingDailyTga =
    dailyTga.length > 0 &&
    (wdtgalSeries.length === 0 ||
      dailyTga[dailyTga.length - 1].date >= wdtgalSeries[wdtgalSeries.length - 1].date);

  // Merge FRED RRPONTSYD (Billions USD) with live NY Fed ON RRP (Billions USD)
  const liveRrp = liveTreasuryNyFed?.nyFedRrpBillionsUsd ?? [];
  const mergedRrp = mergeDateSeries(fredRrpSeries, liveRrp);
  const usingDailyRrp =
    liveRrp.length > 0 &&
    (fredRrpSeries.length === 0 ||
      liveRrp[liveRrp.length - 1].date >= fredRrpSeries[fredRrpSeries.length - 1].date);

  // Build US Net Liquidity timeline: union of WALCL dates + recent daily TGA/RRP dates
  const netLiqDateSet = new Set<string>();
  for (const p of walclSeries) netLiqDateSet.add(p.date);
  for (const p of dailyTga) netLiqDateSet.add(p.date);
  for (const p of liveRrp) netLiqDateSet.add(p.date);
  const netLiqDates = Array.from(netLiqDateSet).sort();

  const netLiqHistory: NetLiquidityPoint[] = [];
  for (let i = 0; i < netLiqDates.length; i++) {
    const d = netLiqDates[i];
    const walclM = lookupOnOrBefore(walclSeries, d);
    const tgaM = lookupOnOrBefore(mergedTga, d);
    const rrpB = lookupOnOrBefore(mergedRrp, d) ?? 0;
    if (walclM === null || tgaM === null) continue;
    const walclB = walclM / 1000;
    const tgaB = tgaM / 1000;
    const netLiqB = walclB - tgaB - rrpB;
    if (Number.isFinite(netLiqB) && netLiqB > 500) {
      netLiqHistory.push({ dateStr: d, netLiqB, walclB, tgaB, rrpB });
    }
  }

  const latestNL = netLiqHistory[netLiqHistory.length - 1] ?? {
    dateStr: todayStr,
    netLiqB: 0,
    walclB: 0,
    tgaB: 0,
    rrpB: 0,
  };
  const nlAsDatePts: DateValuePoint[] = netLiqHistory.map((p) => ({
    date: p.dateStr,
    value: p.netLiqB,
  }));
  const nl4w = lookupDaysAgo(nlAsDatePts, 28) ?? latestNL.netLiqB;
  const nl13w = lookupDaysAgo(nlAsDatePts, 91) ?? latestNL.netLiqB;
  const roc4wDeltaB = latestNL.netLiqB - nl4w;
  const roc4wPct = safeDiv(roc4wDeltaB, Math.abs(nl4w), 0) * 100;
  const roc13wDeltaB = latestNL.netLiqB - nl13w;
  const roc13wPct = safeDiv(roc13wDeltaB, Math.abs(nl13w), 0) * 100;

  // Global G3 Balance Sheet (USD-converted on weekly WALCL grid; JPNASSETS monthly forward-filled!)
  // Units verified live (#37):
  // - WALCL: Millions USD -> / 1000 ($B)
  // - ECBASSETSW: Millions EUR -> (val / 1000) * DEXUSEU ($B)
  // - JPNASSETS: 100 Millions JPY (0.1B JPY) -> (val * 0.1) / DEXJPUS ($B)
  const g3Raw: Array<{
    dateStr: string;
    totalUsdB: number;
    fedUsdB: number;
    ecbUsdB: number;
    bojUsdB: number;
    eurUsd: number;
    usdJpy: number;
  }> = [];

  for (let i = 0; i < walclSeries.length; i++) {
    const d = walclSeries[i].date;
    const fedUsdB = walclSeries[i].value / 1000;
    const ecbM = lookupOnOrBefore(ecbSeries, d);
    const boj100M = lookupOnOrBefore(bojSeries, d);
    const eurUsd = lookupOnOrBefore(eurUsdSeries, d);
    const usdJpy = lookupOnOrBefore(usdJpySeries, d);
    if (ecbM === null || boj100M === null || !eurUsd || eurUsd <= 0 || !usdJpy || usdJpy <= 0) {
      continue;
    }
    const ecbUsdB = (ecbM / 1000) * eurUsd;
    const bojUsdB = (boj100M * 0.1) / usdJpy;
    const totalUsdB = fedUsdB + ecbUsdB + bojUsdB;
    if (Number.isFinite(totalUsdB) && totalUsdB > 5000) {
      g3Raw.push({ dateStr: d, totalUsdB, fedUsdB, ecbUsdB, bojUsdB, eurUsd, usdJpy });
    }
  }

  const g3DatePts: DateValuePoint[] = g3Raw.map((p) => ({ date: p.dateStr, value: p.totalUsdB }));
  const g3History: G3BalanceSheetPoint[] = g3Raw.map((p) => {
    const targetYearAgo = formatDateUtc(Math.floor((dateStrToMs(p.dateStr) - 365 * DAY_MS) / 1000));
    const prevYr = lookupOnOrBefore(g3DatePts, targetYearAgo);
    const yoyPct = prevYr !== null && prevYr > 0 ? ((p.totalUsdB / prevYr) - 1) * 100 : null;
    return {
      dateStr: p.dateStr,
      totalUsdB: p.totalUsdB,
      fedUsdB: p.fedUsdB,
      ecbUsdB: p.ecbUsdB,
      bojUsdB: p.bojUsdB,
      yoyPct,
    };
  });

  const latestG3Raw = g3Raw[g3Raw.length - 1];
  const latestG3 = g3History[g3History.length - 1];

  // 10Y TIPS Real Yield (DFII10, %)
  const latestTips = tipsSeries[tipsSeries.length - 1]?.value ?? 0;
  const tips4w = lookupDaysAgo(tipsSeries, 28) ?? latestTips;
  const tipsChange4wBps = (latestTips - tips4w) * 100;

  // Broad USD Index (DTWEXBGS)
  const latestUsdIdx = dxyBroadSeries[dxyBroadSeries.length - 1]?.value ?? 0;
  const usdIdx4w = lookupDaysAgo(dxyBroadSeries, 28) ?? latestUsdIdx;
  const usdIdxChange4wPct = safeDiv(latestUsdIdx - usdIdx4w, usdIdx4w, 0) * 100;

  // Bank Reserves (WRESBAL: Millions USD -> / 1000 for $B)
  const reservesBSeries: DateValuePoint[] = reservesSeries.map((p) => ({
    date: p.date,
    value: p.value / 1000,
  }));
  const latestReservesB = reservesBSeries[reservesBSeries.length - 1]?.value ?? 0;
  const reserves4wB = lookupDaysAgo(reservesBSeries, 28) ?? latestReservesB;

  // Funding Stress: (SOFR - IORB) * 100 bps (Danger > +5 bps)
  const liveSofr = liveTreasuryNyFed?.nyFedSofrPct ?? [];
  const mergedSofr = mergeDateSeries(fredSofrSeries, liveSofr);
  const usingLiveSofr =
    liveSofr.length > 0 &&
    (fredSofrSeries.length === 0 ||
      liveSofr[liveSofr.length - 1].date >= fredSofrSeries[fredSofrSeries.length - 1].date);

  const stressHistory: Array<{
    dateStr: string;
    spreadBps: number;
    sofrPct: number;
    iorbPct: number;
  }> = [];
  for (let i = Math.max(0, mergedSofr.length - 180); i < mergedSofr.length; i++) {
    const s = mergedSofr[i];
    const iorb = lookupOnOrBefore(iorbSeries, s.date);
    if (iorb === null) continue;
    stressHistory.push({
      dateStr: s.date,
      spreadBps: (s.value - iorb) * 100,
      sofrPct: s.value,
      iorbPct: iorb,
    });
  }
  const latestStress = stressHistory[stressHistory.length - 1] ?? {
    dateStr: todayStr,
    spreadBps: 0,
    sofrPct: mergedSofr[mergedSofr.length - 1]?.value ?? 0,
    iorbPct: iorbSeries[iorbSeries.length - 1]?.value ?? 0,
  };

  const isLive = netLiqHistory.length > 0 || stressHistory.length > 0;
  return {
    usNetLiquidity: {
      latestB: latestNL.netLiqB,
      walclB: latestNL.walclB,
      tgaB: latestNL.tgaB,
      tgaSource: usingDailyTga ? 'FISCAL_DATA_DAILY' : 'FRED_WDTGAL',
      tgaAsOfDate: mergedTga[mergedTga.length - 1]?.date ?? latestNL.dateStr,
      rrpB: latestNL.rrpB,
      rrpSource: usingDailyRrp ? 'NYFED_DAILY' : 'FRED_RRPONTSYD',
      roc4wPct,
      roc4wDeltaB,
      roc13wPct,
      roc13wDeltaB,
      history: netLiqHistory.slice(-150),
      asOfDateStr: latestNL.dateStr,
      cadence: usingDailyTga ? 'DAILY' : 'WEEKLY_H41',
    },
    g3BalanceSheet: {
      totalUsdB: latestG3?.totalUsdB ?? 0,
      fedUsdB: latestG3?.fedUsdB ?? 0,
      ecbUsdB: latestG3?.ecbUsdB ?? 0,
      bojUsdB: latestG3?.bojUsdB ?? 0,
      yoyPct: latestG3?.yoyPct ?? 0,
      eurUsdUsed: latestG3Raw?.eurUsd ?? 1.08,
      usdJpyUsed: latestG3Raw?.usdJpy ?? 155,
      history: g3History.slice(-104),
      asOfDateStr: latestG3?.dateStr ?? todayStr,
      cadence: 'WEEKLY_H41',
    },
    realYield10y: {
      latestPct: latestTips,
      change4wBps: tipsChange4wBps,
      history: tipsSeries.slice(-260),
      asOfDateStr: tipsSeries[tipsSeries.length - 1]?.date ?? todayStr,
    },
    broadUsd: {
      latestIndex: latestUsdIdx,
      change4wPct: usdIdxChange4wPct,
      history: dxyBroadSeries.slice(-260),
      asOfDateStr: dxyBroadSeries[dxyBroadSeries.length - 1]?.date ?? todayStr,
    },
    bankReserves: {
      latestB: latestReservesB,
      change4wB: latestReservesB - reserves4wB,
      adequateFloorB: 3000,
      history: reservesBSeries.slice(-120),
      asOfDateStr: reservesBSeries[reservesBSeries.length - 1]?.date ?? todayStr,
    },
    fundingStress: {
      sofrPct: latestStress.sofrPct,
      iorbPct: latestStress.iorbPct,
      spreadBps: latestStress.spreadBps,
      dangerFlag: latestStress.spreadBps > 5.0,
      sofrSource: usingLiveSofr ? 'NYFED_DAILY' : 'FRED_SOFR',
      history: stressHistory.slice(-120),
      history30d: stressHistory.slice(-60).map((pt) => ({
        date: pt.dateStr,
        spreadBps: pt.spreadBps,
      })),
      asOfDateStr: latestStress.dateStr,
    },
    source: sourceLabel,
    cadence: usingDailyTga || usingLiveSofr ? 'DAILY' : 'WEEKLY_H41',
    lastUpdatedMs: macroFile?.generatedAtMs || now,
    isLive,
  };
}

// =============================================================================
// TAB 5: CROSS-ASSET REGIMES, RELATIVE STRENGTH (200D SMA) & 30D CORRELATION
// =============================================================================

export function computeRelativeStrengthRatio(
  pairLabel: 'BTC / XAU' | 'BTC / NDX',
  unitLabel: 'OZ' | 'RATIO',
  btcHistory: readonly DailyBtcPoint[],
  assetSeries: readonly DateValuePoint[],
  liveBtcPrice: number,
  liveAssetPrice: number | null
): RelativeStrengthSummary {
  const todayStr =
    btcHistory[btcHistory.length - 1]?.dateStr ?? formatDateUtc(Math.floor(Date.now() / 1000));
  const safeBtc = liveBtcPrice > 0 ? liveBtcPrice : btcHistory[btcHistory.length - 1]?.close ?? 65_000;

  if (btcHistory.length < 10 || assetSeries.length < 10) {
    const fallbackRatio =
      liveAssetPrice && liveAssetPrice > 0 ? safeBtc / liveAssetPrice : 0;
    return {
      pairLabel,
      unitLabel,
      latestRatio: fallbackRatio,
      sma200d: null,
      aboveSma200d: false,
      distanceFrom200dPct: 0,
      high2Y: fallbackRatio,
      low2Y: fallbackRatio,
      pctOf2YRange: 50,
      change1YPct: null,
      history: fallbackRatio > 0 ? [{ dateStr: todayStr, ratio: fallbackRatio, sma200d: null }] : [],
      asOfDateStr: todayStr,
      isLive: false,
    };
  }

  // Exact trading-date inner join (ZERO weekend forward-filling!)
  const btcByDate = new Map<string, number>();
  for (let i = 0; i < btcHistory.length; i++) {
    if (btcHistory[i].close > 0) btcByDate.set(btcHistory[i].dateStr, btcHistory[i].close);
  }

  const aligned: Array<{ dateStr: string; ratio: number }> = [];
  for (let i = 0; i < assetSeries.length; i++) {
    const a = assetSeries[i];
    if (!Number.isFinite(a.value) || a.value <= 0) continue;
    const btcClose = btcByDate.get(a.date);
    if (btcClose && btcClose > 0) {
      aligned.push({ dateStr: a.date, ratio: btcClose / a.value });
    }
  }
  aligned.sort((a, b) => (a.dateStr < b.dateStr ? -1 : a.dateStr > b.dateStr ? 1 : 0));

  // Append/update live spot ratio when liveAssetPrice is known
  const lastAssetVal =
    liveAssetPrice && liveAssetPrice > 0
      ? liveAssetPrice
      : assetSeries[assetSeries.length - 1].value;
  const liveRatio = lastAssetVal > 0 ? safeBtc / lastAssetVal : aligned[aligned.length - 1]?.ratio ?? 0;
  if (aligned.length > 0 && liveRatio > 0) {
    if (aligned[aligned.length - 1].dateStr === todayStr) {
      aligned[aligned.length - 1] = { dateStr: todayStr, ratio: liveRatio };
    } else if (todayStr > aligned[aligned.length - 1].dateStr) {
      aligned.push({ dateStr: todayStr, ratio: liveRatio });
    }
  }

  // Rolling 200-period SMA on the aligned daily series
  const n = aligned.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + aligned[i].ratio;

  const fullPts: RelativeStrengthPoint[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const sma200d = i + 1 >= 200 ? (prefix[i + 1] - prefix[i + 1 - 200]) / 200 : null;
    fullPts[i] = { dateStr: aligned[i].dateStr, ratio: aligned[i].ratio, sma200d };
  }

  const recent = fullPts.slice(-520); // ~2Y of trading days
  let high2Y = recent[0]?.ratio ?? liveRatio;
  let low2Y = recent[0]?.ratio ?? liveRatio;
  for (let i = 1; i < recent.length; i++) {
    if (recent[i].ratio > high2Y) high2Y = recent[i].ratio;
    if (recent[i].ratio < low2Y) low2Y = recent[i].ratio;
  }

  const latestPt = recent[recent.length - 1];
  const latestRatio = latestPt?.ratio ?? liveRatio;
  const sma200d = latestPt?.sma200d ?? null;
  const aboveSma200d = sma200d !== null ? latestRatio >= sma200d : false;
  const distanceFrom200dPct =
    sma200d !== null && sma200d > 0 ? ((latestRatio - sma200d) / sma200d) * 100 : 0;
  const pctOf2YRange =
    high2Y > low2Y ? clamp(((latestRatio - low2Y) / (high2Y - low2Y)) * 100, 0, 100) : 50;

  let change1YPct: number | null = null;
  const target1yStr = formatDateUtc(
    Math.floor((dateStrToMs(latestPt?.dateStr ?? todayStr) - 365 * DAY_MS) / 1000)
  );
  const pt1y = recent.find((p) => p.dateStr >= target1yStr);
  if (pt1y && pt1y.ratio > 0 && pt1y.dateStr < (latestPt?.dateStr ?? todayStr)) {
    change1YPct = ((latestRatio - pt1y.ratio) / pt1y.ratio) * 100;
  }

  // Downsample smoothly to <= 180 points for crisp chart rendering while preserving end
  const stride = Math.max(1, Math.floor(recent.length / 175));
  const sampled: RelativeStrengthPoint[] = [];
  for (let i = 0; i < recent.length; i++) {
    if (i === 0 || i === recent.length - 1 || i % stride === 0) {
      sampled.push(recent[i]);
    }
  }

  return {
    pairLabel,
    unitLabel,
    latestRatio,
    sma200d,
    aboveSma200d,
    distanceFrom200dPct,
    high2Y,
    low2Y,
    pctOf2YRange,
    change1YPct,
    history: sampled,
    asOfDateStr: latestPt?.dateStr ?? todayStr,
    isLive: recent.length >= 10,
  };
}

function pearsonCorrelation(xs: readonly number[], ys: readonly number[], start: number, len: number): number {
  if (len < 10) return 0;
  const end = start + len;
  let meanX = 0;
  let meanY = 0;
  for (let i = start; i < end; i++) {
    meanX += xs[i];
    meanY += ys[i];
  }
  meanX /= len;
  meanY /= len;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = start; i < end; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom < 1e-12) return 0;
  return clamp(cov / denom, -1, 1);
}

/**
 * Computes an unbiased 30-trading-day Rolling Pearson Correlation Matrix (BTC, QQQ, GLD, USD)
 * via strict inner-join on TradFi trading dates (ZERO weekend forward-filling!).
 */
export function computeCorrelationMatrix30d(
  btcHistory: readonly DailyBtcPoint[],
  qqqSeries: readonly DateValuePoint[],
  gldSeries: readonly DateValuePoint[],
  usdSeries: readonly DateValuePoint[]
): CorrelationMatrix30d {
  const todayStr =
    btcHistory[btcHistory.length - 1]?.dateStr ?? formatDateUtc(Math.floor(Date.now() / 1000));
  const identityMatrix: CorrelationMatrix30d['matrix'] = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];

  const btcMap = new Map<string, number>();
  const qqqMap = new Map<string, number>();
  const gldMap = new Map<string, number>();
  const usdMap = new Map<string, number>();
  for (const p of btcHistory) if (p.close > 0) btcMap.set(p.dateStr, p.close);
  for (const p of qqqSeries) if (p.value > 0) qqqMap.set(p.date, p.value);
  for (const p of gldSeries) if (p.value > 0) gldMap.set(p.date, p.value);
  for (const p of usdSeries) if (p.value > 0) usdMap.set(p.date, p.value);

  // Strict inner-join on common US market trading dates (Monday return naturally captures Fri->Mon for all 4)
  const commonDates: string[] = [];
  for (const d of qqqMap.keys()) {
    if (btcMap.has(d) && gldMap.has(d) && usdMap.has(d)) {
      commonDates.push(d);
    }
  }
  commonDates.sort();

  if (commonDates.length < 16) {
    return {
      labels: ['BTC', 'QQQ', 'GLD', 'USD'],
      matrix: identityMatrix,
      btcVsQqq: 0,
      btcVsGld: 0,
      btcVsUsd: 0,
      overlappingDays: commonDates.length,
      history: [],
      asOfDateStr: commonDates[commonDates.length - 1] ?? todayStr,
    };
  }

  const m = commonDates.length - 1;
  const retBtc = new Array<number>(m);
  const retQqq = new Array<number>(m);
  const retGld = new Array<number>(m);
  const retUsd = new Array<number>(m);
  const retDates = new Array<string>(m);

  for (let i = 1; i < commonDates.length; i++) {
    const dPrev = commonDates[i - 1];
    const dCurr = commonDates[i];
    retDates[i - 1] = dCurr;
    retBtc[i - 1] = Math.log(btcMap.get(dCurr)! / btcMap.get(dPrev)!);
    retQqq[i - 1] = Math.log(qqqMap.get(dCurr)! / qqqMap.get(dPrev)!);
    retGld[i - 1] = Math.log(gldMap.get(dCurr)! / gldMap.get(dPrev)!);
    retUsd[i - 1] = Math.log(usdMap.get(dCurr)! / usdMap.get(dPrev)!);
  }

  const win = Math.min(30, m);
  const startLatest = m - win;
  const seriesArr = [retBtc, retQqq, retGld, retUsd];
  const mat: CorrelationMatrix30d['matrix'] = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  for (let r = 0; r < 4; r++) {
    for (let c = r + 1; c < 4; c++) {
      const rho = pearsonCorrelation(seriesArr[r], seriesArr[c], startLatest, win);
      mat[r][c] = rho;
      mat[c][r] = rho;
    }
  }

  const history: Array<{ dateStr: string; btcQqq: number; btcGld: number; btcUsd: number }> = [];
  const histStart = Math.max(win - 1, m - 90);
  for (let i = histStart; i < m; i++) {
    const s = i - win + 1;
    history.push({
      dateStr: retDates[i],
      btcQqq: pearsonCorrelation(retBtc, retQqq, s, win),
      btcGld: pearsonCorrelation(retBtc, retGld, s, win),
      btcUsd: pearsonCorrelation(retBtc, retUsd, s, win),
    });
  }

  return {
    labels: ['BTC', 'QQQ', 'GLD', 'USD'],
    matrix: mat,
    btcVsQqq: mat[0][1],
    btcVsGld: mat[0][2],
    btcVsUsd: mat[0][3],
    overlappingDays: win,
    history,
    asOfDateStr: retDates[m - 1] ?? todayStr,
  };
}

export function computeCrossAssetRegimesSnapshot(params: {
  btcHistory: readonly DailyBtcPoint[];
  liveBtcPrice: number;
  liveGoldPriceUsd: number | null;
  circulatingBtc: number;
  crossAssetFile: CrossAssetSnapshotFile | null;
  krakenGoldDaily: readonly DateValuePoint[];
  frankfurterUsdjpy: readonly DateValuePoint[];
  broadUsdFallback: readonly DateValuePoint[];
  sourceLabel: string;
}): CrossAssetRegimesSnapshot {
  const {
    btcHistory,
    liveBtcPrice,
    liveGoldPriceUsd,
    circulatingBtc,
    crossAssetFile,
    krakenGoldDaily,
    frankfurterUsdjpy,
    broadUsdFallback,
    sourceLabel,
  } = params;

  const now = Date.now();
  const todayStr = formatDateUtc(Math.floor(now / 1000));

  // 1. US HY OAS (BAMLH0A0HYM2 is in PERCENT -> multiply by 100 for bps!)
  const hyRaw = crossAssetFile?.hyOasPct ?? [];
  const hyBpsPts: DateValuePoint[] = hyRaw.map((p) => ({
    date: p.date,
    value: p.value * 100,
  }));
  const latestHyBps = hyBpsPts[hyBpsPts.length - 1]?.value ?? 0;
  const hy4wBps = lookupDaysAgo(hyBpsPts, 28) ?? latestHyBps;
  const hyDelta4wBps = latestHyBps - hy4wBps;
  const hyContagionFlag = latestHyBps > 450 || hyDelta4wBps >= 50;

  // 2. FX Carry Unwind (USD/JPY + VIX)
  const usdjpySeries = mergeDateSeries(
    mergeDateSeries(crossAssetFile?.usdjpyFred ?? [], frankfurterUsdjpy),
    crossAssetFile?.yahoo?.USDJPY ?? []
  );
  const vixSeries = mergeDateSeries(
    crossAssetFile?.vixFred ?? [],
    crossAssetFile?.yahoo?.VIX ?? []
  );
  const latestUsdjpy = usdjpySeries[usdjpySeries.length - 1]?.value ?? 0;
  const usdjpy4w = lookupDaysAgo(usdjpySeries, 28) ?? latestUsdjpy;
  const usdjpyChange4wPct = safeDiv(latestUsdjpy - usdjpy4w, usdjpy4w, 0) * 100;
  const latestVix = vixSeries[vixSeries.length - 1]?.value ?? 0;
  const carryUnwindFlag =
    (usdjpyChange4wPct <= -3.0 && latestVix >= 20) || latestVix >= 28;

  // 3. Relative Strength Ratios: BTC/XAU & BTC/NDX each with 200D SMA
  const gldSeries = crossAssetFile?.yahoo?.GLD ?? [];
  const goldDailySeries =
    krakenGoldDaily.length >= 30
      ? krakenGoldDaily
      : gldSeries.map((p) => ({ date: p.date, value: p.value * 10.75 }));
  const btcXau = computeRelativeStrengthRatio(
    'BTC / XAU',
    'OZ',
    btcHistory,
    goldDailySeries,
    liveBtcPrice,
    liveGoldPriceUsd
  );

  const ndxSeries =
    (crossAssetFile?.yahoo?.NDX?.length ?? 0) >= 30
      ? crossAssetFile!.yahoo.NDX
      : crossAssetFile?.yahoo?.QQQ ?? [];
  const btcNdx = computeRelativeStrengthRatio(
    'BTC / NDX',
    'RATIO',
    btcHistory,
    ndxSeries,
    liveBtcPrice,
    null
  );

  // 4. Compact Gold Parity stat (relocated cleanly from v1!)
  const safeGoldPrice =
    liveGoldPriceUsd !== null && liveGoldPriceUsd > 500
      ? liveGoldPriceUsd
      : goldDailySeries[goldDailySeries.length - 1]?.value ?? null;
  const goldMarketCapUsd = ABOVE_GROUND_GOLD_OZ * (safeGoldPrice ?? 2_900);
  const safeCirc = Math.max(1, circulatingBtc);
  const btcMcap = Math.max(1, liveBtcPrice) * safeCirc;
  const btcPctOfGold = safeGoldPrice ? (btcMcap / goldMarketCapUsd) * 100 : null;
  const goldParityBtcPriceUsd = goldMarketCapUsd / safeCirc;

  // 5. Rolling 30D Pearson Correlation Matrix (BTC, QQQ, GLD, USD)
  const qqqSeries = crossAssetFile?.yahoo?.QQQ ?? [];
  const gldForCorr = gldSeries.length >= 30 ? gldSeries : krakenGoldDaily;
  const usdForCorr =
    (crossAssetFile?.yahoo?.DXY?.length ?? 0) >= 30
      ? crossAssetFile!.yahoo.DXY
      : broadUsdFallback;
  const correlation30d = computeCorrelationMatrix30d(
    btcHistory,
    qqqSeries,
    gldForCorr,
    usdForCorr
  );

  const isLive = hyBpsPts.length > 0 || qqqSeries.length > 0 || krakenGoldDaily.length > 0;
  return {
    hyOas: {
      latestBps: latestHyBps,
      delta4wBps: hyDelta4wBps,
      contagionFlag: hyContagionFlag,
      history: hyBpsPts.slice(-260).map((p) => ({ dateStr: p.date, bps: p.value })),
      asOfDateStr: hyBpsPts[hyBpsPts.length - 1]?.date ?? todayStr,
    },
    fxCarry: {
      usdjpy: latestUsdjpy,
      usdjpyChange4wPct,
      vix: latestVix,
      carryUnwindFlag,
      usdjpyHistory: usdjpySeries.slice(-260),
      vixHistory: vixSeries.slice(-260),
      asOfDateStr:
        vixSeries[vixSeries.length - 1]?.date ??
        usdjpySeries[usdjpySeries.length - 1]?.date ??
        todayStr,
    },
    btcXau,
    btcNdx,
    goldParity: {
      goldPriceUsd: safeGoldPrice,
      goldMarketCapUsd,
      btcPctOfGold,
      goldParityBtcPriceUsd,
    },
    correlation30d,
    source: sourceLabel,
    cadence: 'DAILY',
    lastUpdatedMs: crossAssetFile?.generatedAtMs || now,
    isLive,
  };
}

// =============================================================================
// TAB 1: COMPOSITE REGIME SCORE (0-100) & 4-PILLAR INSTITUTIONAL ENGINE
// =============================================================================

export function computeCompositeRegime(params: {
  metrics: BtcMetricsSnapshot;
  derivatives: DerivativesSnapshot;
  onchainFlows: OnChainFlowsSnapshot;
  macroPlumbing: MacroPlumbingSnapshot;
  crossAsset: CrossAssetRegimesSnapshot;
  mempool: MempoolSnapshot;
}): CompositeRegimeSummary {
  const { metrics, derivatives, onchainFlows, macroPlumbing, crossAsset, mempool } = params;
  const now = Date.now();

  // ---- PILLAR 1: MACRO PLUMBING (30% weight) ----
  let macroScore = 50;
  if (macroPlumbing.isLive) {
    const nl = macroPlumbing.usNetLiquidity;
    const g3 = macroPlumbing.g3BalanceSheet;
    const tips = macroPlumbing.realYield10y.latestPct;
    const reservesB = macroPlumbing.bankReserves.latestB;
    const stressBps = macroPlumbing.fundingStress.spreadBps;

    macroScore += clamp(nl.roc13wPct * 4.5, -22, 22);
    macroScore += clamp(nl.roc4wPct * 3.0, -10, 10);
    macroScore += clamp(g3.yoyPct * 2.5, -14, 14);
    macroScore += tips > 2.4 ? -12 : tips < 1.4 ? 10 : (2.0 - tips) * 8;
    macroScore += reservesB > 0 && reservesB < 3000 ? -10 : reservesB >= 3200 ? 6 : 0;
    if (macroPlumbing.fundingStress.dangerFlag) macroScore -= 18;
    else if (stressBps <= 0) macroScore += 4;
    macroScore = clamp(macroScore, 0, 100);
  }
  const macroHeadline = !macroPlumbing.isLive
    ? 'SYNCING FRED & TREASURY...'
    : macroPlumbing.fundingStress.dangerFlag
      ? `SOFR-IORB +${macroPlumbing.fundingStress.spreadBps.toFixed(1)}bp STRESS`
      : macroPlumbing.usNetLiquidity.roc13wPct >= 1.5
        ? `US NET LIQ +${macroPlumbing.usNetLiquidity.roc13wPct.toFixed(1)}% (13W)`
        : macroPlumbing.usNetLiquidity.roc13wPct <= -1.5
          ? `US NET LIQ ${macroPlumbing.usNetLiquidity.roc13wPct.toFixed(1)}% DRAIN`
          : `G3 YoY ${macroPlumbing.g3BalanceSheet.yoyPct >= 0 ? '+' : ''}${macroPlumbing.g3BalanceSheet.yoyPct.toFixed(1)}% | NET LIQ $${(macroPlumbing.usNetLiquidity.latestB / 1000).toFixed(2)}T`;

  const macroPillar: RegimePillarStatus = {
    id: 'MACRO_PLUMBING',
    targetTab: 'MACRO',
    label: 'MACRO PLUMBING',
    shortLabel: 'MACRO',
    weight: 0.3,
    score: macroScore,
    stance: getPillarStance(macroScore),
    headlineTrigger: macroHeadline,
    detailLine: macroPlumbing.isLive
      ? `TIPS ${macroPlumbing.realYield10y.latestPct.toFixed(2)}% · SOFR-IORB ${macroPlumbing.fundingStress.spreadBps >= 0 ? '+' : ''}${macroPlumbing.fundingStress.spreadBps.toFixed(1)}bp`
      : 'US Net Liquidity · G3 · SOFR-IORB',
    isAvailable: macroPlumbing.isLive,
    cadence: macroPlumbing.cadence,
    asOfDateStr: macroPlumbing.usNetLiquidity.asOfDateStr,
    lastUpdatedMs: macroPlumbing.lastUpdatedMs,
  };

  // ---- PILLAR 2: CROSS-ASSET STRESS & CONTAGION (25% weight) ----
  let crossScore = 50;
  if (crossAsset.isLive) {
    const oas = crossAsset.hyOas.latestBps;
    if (oas > 0) {
      if (oas < 330) crossScore += 18;
      else if (oas < 400) crossScore += 6;
      else if (oas <= 450) crossScore -= 10;
      else crossScore -= 26;
    }
    if (crossAsset.hyOas.delta4wBps >= 50) crossScore -= 16;
    else if (crossAsset.hyOas.delta4wBps <= -25) crossScore += 8;

    const vix = crossAsset.fxCarry.vix;
    if (vix > 0) {
      if (crossAsset.fxCarry.carryUnwindFlag) crossScore -= 20;
      else if (vix < 16) crossScore += 10;
      else if (vix > 22) crossScore -= 10;
    }
    if (crossAsset.btcXau.sma200d !== null) {
      crossScore += crossAsset.btcXau.aboveSma200d ? 10 : -8;
    }
    if (crossAsset.btcNdx.sma200d !== null) {
      crossScore += crossAsset.btcNdx.aboveSma200d ? 10 : -8;
    }
    crossScore = clamp(crossScore, 0, 100);
  }
  const crossHeadline = !crossAsset.isLive
    ? 'SYNCING CREDIT & EQUITIES...'
    : crossAsset.hyOas.contagionFlag
      ? `HY OAS CONTAGION (${Math.round(crossAsset.hyOas.latestBps)}bp)`
      : crossAsset.fxCarry.carryUnwindFlag
        ? `FX CARRY UNWIND (VIX ${crossAsset.fxCarry.vix.toFixed(1)})`
        : crossAsset.btcNdx.aboveSma200d && crossAsset.btcXau.aboveSma200d
          ? 'BTC OUTPERFORMING XAU & NDX'
          : !crossAsset.btcNdx.aboveSma200d && !crossAsset.btcXau.aboveSma200d
            ? 'BELOW 200D VS XAU & NDX'
            : `HY OAS ${Math.round(crossAsset.hyOas.latestBps)}bp · VIX ${crossAsset.fxCarry.vix.toFixed(1)}`;

  const crossPillar: RegimePillarStatus = {
    id: 'CROSS_ASSET',
    targetTab: 'CROSS_ASSET',
    label: 'CROSS-ASSET STRESS',
    shortLabel: 'CROSS-ASSET',
    weight: 0.25,
    score: crossScore,
    stance: getPillarStance(crossScore),
    headlineTrigger: crossHeadline,
    detailLine: crossAsset.isLive
      ? `30D ρ QQQ ${crossAsset.correlation30d.btcVsQqq >= 0 ? '+' : ''}${crossAsset.correlation30d.btcVsQqq.toFixed(2)} · GLD ${crossAsset.correlation30d.btcVsGld >= 0 ? '+' : ''}${crossAsset.correlation30d.btcVsGld.toFixed(2)}`
      : 'HY OAS · USD/JPY · VIX · 30D Corr',
    isAvailable: crossAsset.isLive,
    cadence: crossAsset.cadence,
    asOfDateStr: crossAsset.hyOas.asOfDateStr,
    lastUpdatedMs: crossAsset.lastUpdatedMs,
  };

  // ---- PILLAR 3: ON-CHAIN VALUATION & SUPPLY ABSORPTION FLOWS (25% weight) ----
  const onchainAvailable =
    onchainFlows.etfFlows.isLive ||
    onchainFlows.stablecoins.isLive ||
    onchainFlows.mvrv.history.length > 0 ||
    mempool.isLive;
  let onchainScore = 50;
  if (onchainAvailable) {
    const mvrv = onchainFlows.mvrv.value;
    if (mvrv < 1.0) onchainScore += 20;
    else if (mvrv < 1.6) onchainScore += 10;
    else if (mvrv > 3.0) onchainScore -= 24;
    else if (mvrv > 2.4) crossScore -= 0; // neutral-warm handled below
    if (mvrv > 2.4 && mvrv <= 3.0) onchainScore -= 10;

    if (onchainFlows.sth.dipBuySignal) onchainScore += 12;
    else if (onchainFlows.sth.distancePct > 2) onchainScore += 5;
    else if (onchainFlows.sth.distancePct < -10) onchainScore -= 6;

    if (onchainFlows.etfFlows.isLive) {
      const absMult = onchainFlows.etfFlows.absorptionMultiple;
      if (absMult > 2.0) onchainScore += 18;
      else if (absMult > 0.5) onchainScore += 8;
      else if (absMult < -1.0) onchainScore -= 16;
      else if (absMult < 0) onchainScore -= 8;
    }

    if (onchainFlows.coinbasePremium.isLive && onchainFlows.coinbasePremium.premiumPct !== null) {
      const prem = onchainFlows.coinbasePremium.premiumPct;
      if (prem > 0.05) onchainScore += 10;
      else if (prem < -0.05) onchainScore -= 10;
    }

    if (onchainFlows.stablecoins.isLive) {
      onchainScore += clamp(onchainFlows.stablecoins.change30dPct * 3.0, -12, 12);
    }

    if (mempool.hashrateRibbonStatus === 'RECOVERY') onchainScore += 10;
    else if (mempool.hashrateRibbonStatus === 'CAPITULATION') onchainScore -= 6;

    onchainScore = clamp(onchainScore, 0, 100);
  }

  const onchainHeadline = !onchainAvailable
    ? 'SYNCING ON-CHAIN & FLOWS...'
    : onchainFlows.etfFlows.bullishAbsorptionFlag
      ? `ETF ABSORPTION ${onchainFlows.etfFlows.absorptionMultiple.toFixed(1)}X (>2X)`
      : onchainFlows.sth.dipBuySignal
        ? 'STH-RP DIP BUY TEST'
        : onchainFlows.mvrv.isDeepValueAlert
          ? `MVRV DEEP VALUE (${onchainFlows.mvrv.value.toFixed(2)})`
          : onchainFlows.mvrv.isTopAlert
            ? `MVRV CYCLE TOP (${onchainFlows.mvrv.value.toFixed(2)})`
            : onchainFlows.coinbasePremium.institutionalBuyFlag
              ? `CB PREM +${onchainFlows.coinbasePremium.premiumPct!.toFixed(2)}% US BID`
              : `MVRV ${onchainFlows.mvrv.value.toFixed(2)} · STABLES 30D ${onchainFlows.stablecoins.change30dPct >= 0 ? '+' : ''}${onchainFlows.stablecoins.change30dPct.toFixed(1)}%`;

  const onchainPillar: RegimePillarStatus = {
    id: 'ONCHAIN_FLOWS',
    targetTab: 'ONCHAIN',
    label: 'ON-CHAIN & FLOWS',
    shortLabel: 'ON-CHAIN',
    weight: 0.25,
    score: onchainScore,
    stance: getPillarStance(onchainScore),
    headlineTrigger: onchainHeadline,
    detailLine: `ETF 5D ${onchainFlows.etfFlows.absorptionMultiple.toFixed(1)}x · HASH ${mempool.hashrateRibbonStatus}`,
    isAvailable: onchainAvailable,
    cadence: onchainFlows.coinbasePremium.isLive ? 'INTRADAY' : 'DAILY',
    asOfDateStr: onchainFlows.etfFlows.asOfDateStr || onchainFlows.mvrv.asOfDateStr,
    lastUpdatedMs: onchainFlows.lastUpdatedMs,
  };

  // ---- PILLAR 4: DERIVATIVES & VOLATILITY POSITIONING (20% weight) ----
  const derivAvailable = derivatives.isLive;
  let derivScore = 50;
  if (derivAvailable) {
    // Structural Cowen risk contribution (low risk = bullish asymmetry, high risk = fragile)
    derivScore += clamp((0.5 - metrics.risk.score) * 32, -16, 16);

    if (derivatives.crowdedLeverageFlag) {
      derivScore -= 28;
    } else if (derivatives.capitulationFlushFlag) {
      derivScore += 22;
    } else {
      const f = derivatives.oiWeightedFundingAnnPct;
      if (f >= 2 && f <= 15) derivScore += 10;
      else if (f > 18) derivScore -= 12;
      else if (f < 0) derivScore += 6;
    }

    if (derivatives.deribitSkew25d !== null) {
      // High positive put skew reflects hedged/fearful positioning (contrarian constructive)
      if (derivatives.deribitSkew25d > 10) derivScore += 6;
      else if (derivatives.deribitSkew25d < -6) derivScore -= 8;
    }
    derivScore = clamp(derivScore, 0, 100);
  }

  const derivHeadline = !derivAvailable
    ? 'SYNCING PERPS & DERIBIT...'
    : derivatives.crowdedLeverageFlag
      ? `CROWDED LEV (${derivatives.oiWeightedFundingAnnPct.toFixed(1)}% ANN)`
      : derivatives.capitulationFlushFlag
        ? `CAPITULATION FLUSH (${derivatives.capitulationReason === '7D>30D IV BACKWARDATION' ? 'IV BACKW' : 'OI FLUSH'})`
        : `FUND ${derivatives.oiWeightedFundingAnnPct >= 0 ? '+' : ''}${derivatives.oiWeightedFundingAnnPct.toFixed(1)}% · RISK ${metrics.risk.score.toFixed(2)}`;

  const derivPillar: RegimePillarStatus = {
    id: 'DERIVATIVES',
    targetTab: 'RISK',
    label: 'DERIVATIVES & RISK',
    shortLabel: 'DERIVATIVES',
    weight: 0.2,
    score: derivScore,
    stance: getPillarStance(derivScore),
    headlineTrigger: derivHeadline,
    detailLine: derivAvailable
      ? `SKEW25 ${derivatives.deribitSkew25d !== null ? `${derivatives.deribitSkew25d >= 0 ? '+' : ''}${derivatives.deribitSkew25d.toFixed(1)}` : '--'} · IV 7-30 ${derivatives.ivTermSpreadPct !== null ? `${derivatives.ivTermSpreadPct >= 0 ? '+' : ''}${derivatives.ivTermSpreadPct.toFixed(1)}` : '--'}`
      : '5-Venue Perps · Deribit Skew & IV',
    isAvailable: derivAvailable,
    cadence: 'INTRADAY',
    asOfDateStr: derivatives.asOfDateStr,
    lastUpdatedMs: derivatives.lastUpdatedMs,
  };

  // Weighted Composite Regime Score (dynamically re-normalizes over available pillars!)
  const pillars: [
    RegimePillarStatus,
    RegimePillarStatus,
    RegimePillarStatus,
    RegimePillarStatus,
  ] = [macroPillar, crossPillar, onchainPillar, derivPillar];

  let weightedSum = 0;
  let totalWeight = 0;
  for (const p of pillars) {
    if (p.isAvailable) {
      weightedSum += p.score * p.weight;
      totalWeight += p.weight;
    }
  }
  const compositeScore = totalWeight > 0 ? clamp(weightedSum / totalWeight, 0, 100) : 50;
  const stance = getPillarStance(compositeScore);
  const regimeLabel =
    compositeScore >= 72
      ? 'RISK-ON EXPANSION'
      : compositeScore >= 60
        ? 'CONSTRUCTIVE ACCUMULATION'
        : compositeScore > 40
          ? 'NEUTRAL / TRANSITIONAL'
          : compositeScore > 28
            ? 'DEFENSIVE LIQUIDITY STRESS'
            : 'SYSTEMIC RISK-OFF';

  const alerts: InstitutionalAlertFlag[] = [
    {
      id: 'CROWDED_LEVERAGE',
      shortLabel: 'CROWDED LEV',
      label: 'CROWDED LEVERAGE',
      pillar: 'DERIVATIVES',
      targetTab: 'RISK',
      active: derivatives.crowdedLeverageFlag,
      severity: derivatives.crowdedLeverageFlag ? 'BEARISH' : 'NEUTRAL',
      valueText: `${derivatives.oiWeightedFundingAnnPct >= 0 ? '+' : ''}${derivatives.oiWeightedFundingAnnPct.toFixed(1)}%`,
    },
    {
      id: 'CAPITULATION_FLUSH',
      shortLabel: 'FLUSH BUY',
      label: 'CAPITULATION / FLUSH BUY',
      pillar: 'DERIVATIVES',
      targetTab: 'RISK',
      active: derivatives.capitulationFlushFlag,
      severity: derivatives.capitulationFlushFlag ? 'BULLISH' : 'NEUTRAL',
      valueText:
        derivatives.ivTermSpreadPct !== null
          ? `IV ${derivatives.ivTermSpreadPct >= 0 ? '+' : ''}${derivatives.ivTermSpreadPct.toFixed(1)}`
          : 'NOMINAL',
    },
    {
      id: 'STH_DIP_BUY',
      shortLabel: 'STH DIP',
      label: 'STH-RP DIP BUY TEST',
      pillar: 'ONCHAIN_FLOWS',
      targetTab: 'ONCHAIN',
      active: onchainFlows.sth.dipBuySignal,
      severity: onchainFlows.sth.dipBuySignal ? 'BULLISH' : 'NEUTRAL',
      valueText: `${onchainFlows.sth.distancePct >= 0 ? '+' : ''}${onchainFlows.sth.distancePct.toFixed(1)}%`,
    },
    {
      id: 'ETF_ABSORPTION',
      shortLabel: 'ETF >2X',
      label: 'ETF 5D ABSORPTION >2X',
      pillar: 'ONCHAIN_FLOWS',
      targetTab: 'ONCHAIN',
      active: onchainFlows.etfFlows.bullishAbsorptionFlag,
      severity: onchainFlows.etfFlows.bullishAbsorptionFlag ? 'BULLISH' : 'NEUTRAL',
      valueText: `${onchainFlows.etfFlows.absorptionMultiple.toFixed(1)}X`,
    },
    {
      id: 'SOFR_STRESS',
      shortLabel: 'SOFR >5BP',
      label: 'SOFR - IORB FUNDING STRESS',
      pillar: 'MACRO_PLUMBING',
      targetTab: 'MACRO',
      active: macroPlumbing.fundingStress.dangerFlag,
      severity: macroPlumbing.fundingStress.dangerFlag ? 'BEARISH' : 'NEUTRAL',
      valueText: `${macroPlumbing.fundingStress.spreadBps >= 0 ? '+' : ''}${macroPlumbing.fundingStress.spreadBps.toFixed(1)}bp`,
    },
    {
      id: 'HY_CONTAGION',
      shortLabel: 'HY STRESS',
      label: 'US HY OAS CONTAGION',
      pillar: 'CROSS_ASSET',
      targetTab: 'CROSS_ASSET',
      active: crossAsset.hyOas.contagionFlag,
      severity: crossAsset.hyOas.contagionFlag ? 'BEARISH' : 'NEUTRAL',
      valueText: `${Math.round(crossAsset.hyOas.latestBps)}bp`,
    },
  ];

  return {
    score: compositeScore,
    stance,
    regimeLabel,
    pillars,
    alerts,
    lastUpdatedMs: now,
  };
}
