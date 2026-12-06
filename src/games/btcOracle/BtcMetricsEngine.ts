import {
  BTC_GENESIS_TIMESTAMP_SEC,
  BTC_HALVINGS,
  BTC_MAX_SUPPLY,
  CYCLE_SIM_SCENARIOS,
  NEXT_HALVING_BLOCK,
  type AthSummary,
  type BmsbStatus,
  type BmsbSummary,
  type BtcMetricsSnapshot,
  type BtcTimeframe,
  type CagrSummary,
  type CowenRiskSummary,
  type CycleEpochSeries,
  type CycleRoiPoint,
  type CycleSimAllocPct,
  type CycleSimGrade,
  type CycleSimScenarioId,
  type CycleSimState,
  type CycleSimWarpSpeed,
  type DailyBtcPoint,
  type DcaBacktestConfig,
  type DcaBacktestResult,
  type DcaEquityPoint,
  type DcaStrategyStats,
  type FearGreedPoint,
  type FearGreedSummary,
  type HashratePoint,
  type HashRibbonStatus,
  type MayerSummary,
  type MayerZone,
  type PiCycleSummary,
  type PuellSummary,
  type PuellZone,
  type RawDailyCandle,
  type RiskZoneLabel,
  type SovereignProjectorConfig,
  type SovereignProjectorResult,
  type SthBasisSummary,
  type SupplyScarcitySummary,
  type VolatilitySummary,
  type Wma200HeatZone,
  type Wma200Summary,
} from './types';

const DAY_SEC = 86_400;
// Calibrated live 2010-2026 Cowen quadratic log-regression fallback: ln(Fair(d)) = c0 + c1*ln(d) + c2*ln(d)^2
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

/**
 * Exact Bitcoin protocol circulating supply computed directly from block height.
 */
export function computeCirculatingBtcFromHeight(blockHeight: number): number {
  const h = Math.max(0, Math.floor(Number.isFinite(blockHeight) ? blockHeight : 880_000));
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
  const safeHeight = Math.max(840_000, Math.floor(Number.isFinite(blockHeight) ? blockHeight : 890_000));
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

/**
 * Fits Benjamin Cowen's diminishing-returns quadratic logarithmic regression:
 *   ln(Fair(d)) = c0 + c1*ln(d) + c2*ln(d)^2   for d = daysSinceGenesis >= 500
 * Uses 3x3 OLS on multi-cycle data (>= 1500 days); falls back cleanly to calibrated live
 * 2010-2026 coefficients if the loaded dataset is too short or non-concave (c2 >= 0).
 */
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
  // Require concave diminishing returns (c2 < -0.02) and positive slope across Bitcoin's lifetime (ln(d) <= 10)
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
  sigmaD: number;
  bands: [number, number, number, number, number, number, number];
} {
  const days = Math.max(500, (timestampSec - BTC_GENESIS_TIMESTAMP_SEC) / DAY_SEC);
  const lnD = Math.log(days);
  const lnFair = fit.c0 + fit.c1 * lnD + fit.c2 * lnD * lnD;
  const fairValue = Math.exp(lnFair);

  // Diminishing-volatility rainbow envelope: sigma(d) = stdRes * (3000 / max(d, 500))^0.35
  const sigmaD = fit.stdRes * Math.pow(3000 / days, 0.35);

  const bands: [number, number, number, number, number, number, number] = [
    Math.exp(lnFair - 2.0 * sigmaD),       // Band 0: Deep Floor (Risk ~0.00)
    Math.exp(lnFair - 1.333333 * sigmaD),  // Band 1: Strong Accumulate
    Math.exp(lnFair - 0.666667 * sigmaD),  // Band 2: Value
    fairValue,                              // Band 3: Fair Value Regression Fit
    Math.exp(lnFair + 0.666667 * sigmaD),  // Band 4: Expansion
    Math.exp(lnFair + 1.333333 * sigmaD),  // Band 5: Euphoria
    Math.exp(lnFair + 2.0 * sigmaD),       // Band 6: Bubble Peak (Risk ~1.00)
  ];

  return { fairValue, sigmaD, bands };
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

/**
 * Computes the complete DailyBtcPoint indicator series from raw historical daily OHLCV candles.
 * Pure, deterministic, O(N) sliding-window computation (except STH 155D weighted window which is O(155*N) ~ <3ms).
 */
export function computeDailyIndicators(
  rawCandles: readonly RawDailyCandle[],
  fngHistory?: readonly FearGreedPoint[]
): DailyBtcPoint[] {
  if (rawCandles.length === 0) return [];

  // Deduplicate & sort chronologically by dateStr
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

  // Build optional Fear & Greed lookup by YYYY-MM-DD
  const fngByDate = new Map<string, number>();
  if (fngHistory) {
    for (let i = 0; i < fngHistory.length; i++) {
      const p = fngHistory[i];
      if (Number.isFinite(p.value)) {
        fngByDate.set(p.dateStr, clamp(p.value, 0, 100));
      }
    }
  }

  const fit = fitLogRegression(sorted);

  // Prefix sums for exact O(1) SMAs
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

  // Precompute 21W EMA (147-day equivalent smoothing)
  const ema147 = new Float64Array(n);
  const k147 = 2 / (147 + 1);
  let emaRunning = sorted[0].close;
  for (let i = 0; i < n; i++) {
    if (i === 146) {
      emaRunning = (prefixClose[147] - prefixClose[0]) / 147;
    } else if (i > 146) {
      emaRunning = sorted[i].close * k147 + emaRunning * (1 - k147);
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

  for (let i = 0; i < n; i++) {
    const c = sorted[i];
    const peakCandidate = Math.max(c.high, c.close);
    if (peakCandidate > runningAth) runningAth = peakCandidate;
    const drawdownPct = runningAth > 0 ? Math.min(0, ((c.close - runningAth) / runningAth) * 100) : 0;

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

    // STH 155-day recency & volume weighted cost basis proxy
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
        const recency = (j - startIdx + 1) / 155; // 1/155 -> 1.0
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
      vol30d,
      drawdownPct,
      fngValue: fngByDate.get(c.dateStr) ?? null,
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
    return { vol30dPct: 45, vol90dPct: 50, vol365dPct: 55, sharpe1y: 0, sortino1y: 0 };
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

  const rf = 0.045; // 4.5% T-bill hurdle baseline
  let sharpe1y = 0;
  let sortino1y = 0;

  const lookbackIdx = Math.max(0, n - 366);
  const startPrice = history[lookbackIdx].close;
  const endPrice = livePrice > 0 ? livePrice : history[n - 1].close;
  if (startPrice > 0 && endPrice > 0 && vol365dPct > 1) {
    const ret1y = endPrice / startPrice - 1;
    sharpe1y = clamp((ret1y - rf) / (vol365dPct / 100), -5, 8);

    // Downside deviation over 365d
    const len = Math.min(365, returns.length);
    const start = returns.length - len;
    const dailyRf = rf / 365;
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
    sortino1y,
  };
}

function findPointNearTimestamp(
  history: readonly DailyBtcPoint[],
  targetTs: number,
  maxDeltaDays = 20
): DailyBtcPoint | null {
  if (history.length === 0) return null;
  let lo = 0;
  let hi = history.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (history[mid].timestampSec < targetTs) lo = mid + 1;
    else hi = mid;
  }
  let best = history[lo];
  if (lo > 0 && Math.abs(history[lo - 1].timestampSec - targetTs) < Math.abs(best.timestampSec - targetTs)) {
    best = history[lo - 1];
  }
  if (Math.abs(best.timestampSec - targetTs) > maxDeltaDays * DAY_SEC) return null;
  return best;
}

function computeCagrSummary(history: readonly DailyBtcPoint[], livePrice: number): CagrSummary {
  const fiatDebasementHurdlePct = 7.0;
  const equityHurdlePct = 10.0;
  if (history.length < 30) {
    return {
      cagr1y: null,
      cagr3y: null,
      cagr4y: null,
      cagr5y: null,
      cagrAll: null,
      fiatDebasementHurdlePct,
      equityHurdlePct,
      spreadVsFiat4y: null,
      spreadVsEquity4y: null,
    };
  }

  const latest = history[history.length - 1];
  const currentPrice = livePrice > 0 ? livePrice : latest.close;

  const calcCagrYears = (years: number): number | null => {
    const targetTs = latest.timestampSec - years * 365.25 * DAY_SEC;
    const pt = findPointNearTimestamp(history, targetTs, 25);
    if (!pt || pt.close <= 0) return null;
    const actualYears = (latest.timestampSec - pt.timestampSec) / (365.25 * DAY_SEC);
    if (actualYears < 0.5) return null;
    return (Math.pow(currentPrice / pt.close, 1 / actualYears) - 1) * 100;
  };

  const cagr1y = calcCagrYears(1);
  const cagr3y = calcCagrYears(3);
  const cagr4y = calcCagrYears(4);
  const cagr5y = calcCagrYears(5);

  // All-time CAGR starting from first candle >= 2012-01-01 (or earliest available)
  let firstValid = history[0];
  for (let i = 0; i < history.length; i++) {
    if (history[i].timestampSec >= 1325376000 && history[i].close > 0) {
      firstValid = history[i];
      break;
    }
  }
  const allYears = (latest.timestampSec - firstValid.timestampSec) / (365.25 * DAY_SEC);
  const cagrAll =
    allYears >= 1 && firstValid.close > 0
      ? (Math.pow(currentPrice / firstValid.close, 1 / allYears) - 1) * 100
      : null;

  return {
    cagr1y,
    cagr3y,
    cagr4y,
    cagr5y,
    cagrAll,
    fiatDebasementHurdlePct,
    equityHurdlePct,
    spreadVsFiat4y: cagr4y !== null ? cagr4y - fiatDebasementHurdlePct : null,
    spreadVsEquity4y: cagr4y !== null ? cagr4y - equityHurdlePct : null,
  };
}

function computeCycleEpochSeries(
  history: readonly DailyBtcPoint[],
  livePrice: number
): CycleEpochSeries[] {
  if (history.length === 0) return [];
  const series: CycleEpochSeries[] = [];

  for (let eIdx = 0; eIdx < BTC_HALVINGS.length; eIdx++) {
    const h = BTC_HALVINGS[eIdx];
    const nextH = BTC_HALVINGS[eIdx + 1];
    const endTs = nextH ? nextH.timestampSec : Number.POSITIVE_INFINITY;

    // Find first candle on or after halving date
    let startIdx = -1;
    for (let i = 0; i < history.length; i++) {
      if (history[i].timestampSec >= h.timestampSec - DAY_SEC) {
        startIdx = i;
        break;
      }
    }
    if (startIdx < 0) continue;
    // Skip epoch if dataset starts more than 60 days after that halving
    if (history[startIdx].timestampSec - h.timestampSec > 60 * DAY_SEC) continue;

    const basePrice = history[startIdx].close;
    if (basePrice <= 0) continue;

    const rawPoints: CycleRoiPoint[] = [];
    let peakRoi = 1;
    let peakIdx = 0;

    for (let i = startIdx; i < history.length; i++) {
      const c = history[i];
      if (c.timestampSec > endTs) break;
      const isLastOverall = i === history.length - 1 && !nextH;
      const price = isLastOverall && livePrice > 0 ? livePrice : c.close;
      const daysSinceHalving = Math.max(0, Math.round((c.timestampSec - h.timestampSec) / DAY_SEC));
      const roiMultiplier = safeDiv(price, basePrice, 1);
      if (roiMultiplier > peakRoi) {
        peakRoi = roiMultiplier;
        peakIdx = rawPoints.length;
      }
      rawPoints.push({
        daysSinceHalving,
        roiMultiplier,
        price,
        dateStr: c.dateStr,
      });
    }

    if (rawPoints.length < 2) continue;

    // Downsample gently to ~140 points while preserving start, peak, and end
    const stride = Math.max(1, Math.floor(rawPoints.length / 135));
    const sampled: CycleRoiPoint[] = [];
    for (let i = 0; i < rawPoints.length; i++) {
      if (i === 0 || i === rawPoints.length - 1 || i === peakIdx || i % stride === 0) {
        sampled.push(rawPoints[i]);
      }
    }

    const lastPt = rawPoints[rawPoints.length - 1];
    series.push({
      epoch: h.epoch,
      label: h.label,
      shortLabel: h.shortLabel,
      halvingDateStr: h.dateStr,
      halvingPrice: basePrice,
      peakRoi,
      currentDay: lastPt.daysSinceHalving,
      currentRoi: lastPt.roiMultiplier,
      isCurrent: eIdx === BTC_HALVINGS.length - 1,
      points: sampled,
    });
  }

  return series;
}

/**
 * Builds the aggregated real-time BtcMetricsSnapshot by blending the computed historical
 * DailyBtcPoint[] series with the latest streaming live spot price, Fear & Greed, and block height.
 */
export function computeMetricsSnapshot(
  history: readonly DailyBtcPoint[],
  livePrice: number,
  fearGreed: FearGreedSummary,
  blockHeight: number,
  avgBlockTimeMs = 600_000,
  isArchiveFallback = false
): BtcMetricsSnapshot {
  const n = history.length;
  const latest = history[n - 1];
  const price = Number.isFinite(livePrice) && livePrice > 0 ? livePrice : latest?.close ?? 65_000;
  const asOfDateStr = latest?.dateStr ?? formatDateUtc(Math.floor(Date.now() / 1000));
  const firstDateStr = history[0]?.dateStr ?? asOfDateStr;

  // Live-adjusted indicators relative to today's moving averages
  const sma200d = latest?.sma200d ?? price * 0.92;
  const sma200w = latest?.sma200w ?? sma200d * 0.65;
  const wma200MonthlyPct = latest?.wma200MonthlyPct ?? 3.2;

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
  const mayerPercentile = mayerTotalCount > 0 ? (mayerLowerCount / mayerTotalCount) * 100 : 50;

  const mayer: MayerSummary = {
    value: mayerVal,
    sma200d,
    zone: getMayerZone(mayerVal),
    historicalPercentile: mayerPercentile,
  };

  const wma200: Wma200Summary = {
    value: sma200w,
    multiple: safeDiv(price, sma200w, 1.0),
    monthlyPctHeat: wma200MonthlyPct,
    heatZone: getWma200HeatZone(wma200MonthlyPct),
  };

  // Puell Multiple live update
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

  // Cowen Risk live update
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

  // Bull Market Support Band (20W SMA / 21W EMA)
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

  // Pi Cycle Top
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

  // STH 155D Cost Basis
  const basisPrice = latest?.sth155d ?? price;
  const sthRatio = safeDiv(price, basisPrice, 1);
  const sthBasis: SthBasisSummary = {
    basisPrice,
    ratio: sthRatio,
    distancePct: (sthRatio - 1) * 100,
    inProfit: price >= basisPrice,
  };

  // ATH & Drawdown
  let athPrice = price;
  let athTs = latest?.timestampSec ?? Math.floor(Date.now() / 1000);
  let athDateStr = asOfDateStr;
  for (let i = 0; i < n; i++) {
    const peak = Math.max(history[i].high, history[i].close);
    if (peak > athPrice) {
      athPrice = peak;
      athTs = history[i].timestampSec;
      athDateStr = history[i].dateStr;
    }
  }
  const latestTs = latest?.timestampSec ?? Math.floor(Date.now() / 1000);
  const ath: AthSummary = {
    athPrice,
    athDateStr,
    drawdownPct: Math.min(0, safeDiv(price - athPrice, athPrice, 0) * 100),
    daysSinceAth: Math.max(0, Math.round((latestTs - athTs) / DAY_SEC)),
  };

  const volatility = computeAnnualizedVolAndRatios(history, price);
  const cagr = computeCagrSummary(history, price);
  const cycleEpochs = computeCycleEpochSeries(history, price);
  const supply = computeSupplyScarcity(blockHeight, avgBlockTimeMs);

  return {
    asOfDateStr,
    asOfPrice: price,
    candleCount: n,
    firstDateStr,
    isArchiveFallback,
    risk,
    bmsb,
    mayer,
    wma200,
    puell,
    piCycle,
    sthBasis,
    volatility,
    ath,
    cagr,
    cycleEpochs,
    fearGreed,
    supply,
  };
}

/**
 * Slices daily history to the selected cockpit chart timeframe.
 */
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
// INTERACTIVE RISK-BAND DCA BACKTESTER (STATION 2)
// =============================================================================

export function runDcaBacktest(
  history: readonly DailyBtcPoint[],
  config: DcaBacktestConfig
): DcaBacktestResult {
  const emptyStats = (label: string): DcaStrategyStats => ({
    label,
    totalInvestedUsd: 0,
    finalValueUsd: 0,
    btcAccumulated: 0,
    avgBuyPrice: 0,
    roiPct: 0,
    maxDrawdownPct: 0,
    cashReserveUsd: 0,
  });

  if (history.length < 14) {
    return {
      config,
      startDateStr: 'N/A',
      endDateStr: 'N/A',
      weeksSimulated: 0,
      dynamic: emptyStats('RISK-BAND DCA'),
      flatDca: emptyStats('FLAT WEEKLY DCA'),
      lumpSum: emptyStats('DAY-0 LUMP SUM'),
      outperformanceVsFlatPct: 0,
      curve: [],
    };
  }

  const latestTs = history[history.length - 1].timestampSec;
  let startIdx = 0;
  if (config.horizon === 'ALL') {
    // Start at 2014-01-01 (or earliest available) so indicators are warm
    const target = 1388534400;
    for (let i = 0; i < history.length; i++) {
      if (history[i].timestampSec >= target) {
        startIdx = i;
        break;
      }
    }
  } else {
    const days = config.horizon === '1Y' ? 365 : config.horizon === '3Y' ? 1095 : 1461;
    const cutoff = latestTs - days * DAY_SEC;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].timestampSec <= cutoff) {
        startIdx = i;
        break;
      }
    }
  }

  const slice = history.slice(startIdx);
  const weeklyBudget = Math.max(10, Number.isFinite(config.baseWeeklyUsd) ? config.baseWeeklyUsd : 100);
  const buyMax = clamp(config.buyMaxRisk, 0.15, 0.75);
  const sellMin = clamp(config.sellMinRisk, Math.max(buyMax + 0.1, 0.55), 0.95);

  const weeklyIndices: number[] = [];
  for (let i = 0; i < slice.length; i += 7) {
    weeklyIndices.push(i);
  }
  if (weeklyIndices[weeklyIndices.length - 1] !== slice.length - 1) {
    weeklyIndices.push(slice.length - 1);
  }

  const weeksSimulated = weeklyIndices.length;
  const totalBudget = weeksSimulated * weeklyBudget;

  // Dynamic Risk-Band DCA (budget-fair: same weekly inflow added to dry-powder reserve)
  let dynCash = 0;
  let dynBtc = 0;
  let dynSpentOnBuys = 0;
  let dynBoughtBtc = 0;
  let dynPeak = 0;
  let dynMaxDd = 0;

  // Flat Weekly DCA
  let flatBtc = 0;
  let flatInvested = 0;
  let flatPeak = 0;
  let flatMaxDd = 0;

  // Lump Sum (same total budget invested on Day 0)
  const lumpPrice0 = Math.max(1, slice[0].close);
  const lumpBtc = totalBudget / lumpPrice0;
  let lumpPeak = totalBudget;
  let lumpMaxDd = 0;

  const fullCurve: DcaEquityPoint[] = [];

  for (let w = 0; w < weeklyIndices.length; w++) {
    const pt = slice[weeklyIndices[w]];
    const price = Math.max(0.01, pt.close);
    const risk = clamp(pt.riskScore, 0, 1);

    // 1. Flat DCA buys every week
    flatBtc += weeklyBudget / price;
    flatInvested += weeklyBudget;

    // 2. Dynamic Risk DCA receives same weekly inflow into cash reserve
    dynCash += weeklyBudget;
    if (risk <= buyMax && dynCash > 0) {
      // Deploy progressively more reserve the deeper the value zone
      const depth = clamp((buyMax - risk) / Math.max(0.05, buyMax), 0, 1);
      const deployFrac = clamp(0.45 + 0.55 * depth, 0.45, 1.0);
      const spend = Math.min(dynCash, Math.max(weeklyBudget * (1 + depth * 1.6), dynCash * deployFrac));
      if (spend > 0) {
        const bought = spend / price;
        dynBtc += bought;
        dynCash -= spend;
        dynSpentOnBuys += spend;
        dynBoughtBtc += bought;
      }
    } else if (config.enableDynamicSelling && risk >= sellMin && dynBtc > 0) {
      // Trim proportionally into euphoria/bubble bands back into USD reserve
      const heat = clamp((risk - sellMin) / Math.max(0.05, 1 - sellMin), 0, 1);
      const sellFrac = clamp(0.04 + heat * 0.14, 0.04, 0.18);
      const btcToSell = dynBtc * sellFrac;
      dynBtc -= btcToSell;
      dynCash += btcToSell * price;
    }

    const dynEq = dynBtc * price + dynCash;
    const flatEq = flatBtc * price;
    const lumpEq = lumpBtc * price;

    if (dynEq > dynPeak) dynPeak = dynEq;
    if (flatEq > flatPeak) flatPeak = flatEq;
    if (lumpEq > lumpPeak) lumpPeak = lumpEq;

    if (dynPeak > 0) dynMaxDd = Math.min(dynMaxDd, ((dynEq - dynPeak) / dynPeak) * 100);
    if (flatPeak > 0) flatMaxDd = Math.min(flatMaxDd, ((flatEq - flatPeak) / flatPeak) * 100);
    if (lumpPeak > 0) lumpMaxDd = Math.min(lumpMaxDd, ((lumpEq - lumpPeak) / lumpPeak) * 100);

    fullCurve.push({
      timestampSec: pt.timestampSec,
      dateStr: pt.dateStr,
      dynamicUsd: dynEq,
      flatDcaUsd: flatEq,
      lumpSumUsd: lumpEq,
      riskScore: risk,
    });
  }

  const endPrice = Math.max(0.01, slice[slice.length - 1].close);
  const dynFinal = dynBtc * endPrice + dynCash;
  const flatFinal = flatBtc * endPrice;
  const lumpFinal = lumpBtc * endPrice;

  const dynamicStats: DcaStrategyStats = {
    label: 'RISK-BAND DCA',
    totalInvestedUsd: totalBudget,
    finalValueUsd: dynFinal,
    btcAccumulated: dynBtc,
    avgBuyPrice: dynBoughtBtc > 0 ? dynSpentOnBuys / dynBoughtBtc : 0,
    roiPct: safeDiv(dynFinal - totalBudget, totalBudget, 0) * 100,
    maxDrawdownPct: dynMaxDd,
    cashReserveUsd: dynCash,
  };

  const flatStats: DcaStrategyStats = {
    label: 'FLAT WEEKLY DCA',
    totalInvestedUsd: flatInvested,
    finalValueUsd: flatFinal,
    btcAccumulated: flatBtc,
    avgBuyPrice: flatBtc > 0 ? flatInvested / flatBtc : 0,
    roiPct: safeDiv(flatFinal - flatInvested, flatInvested, 0) * 100,
    maxDrawdownPct: flatMaxDd,
    cashReserveUsd: 0,
  };

  const lumpStats: DcaStrategyStats = {
    label: 'DAY-0 LUMP SUM',
    totalInvestedUsd: totalBudget,
    finalValueUsd: lumpFinal,
    btcAccumulated: lumpBtc,
    avgBuyPrice: lumpPrice0,
    roiPct: safeDiv(lumpFinal - totalBudget, totalBudget, 0) * 100,
    maxDrawdownPct: lumpMaxDd,
    cashReserveUsd: 0,
  };

  // Downsample curve to <= 150 points for clean rendering
  const stride = Math.max(1, Math.floor(fullCurve.length / 145));
  const curve: DcaEquityPoint[] = [];
  for (let i = 0; i < fullCurve.length; i++) {
    if (i === 0 || i === fullCurve.length - 1 || i % stride === 0) {
      curve.push(fullCurve[i]);
    }
  }

  return {
    config,
    startDateStr: slice[0].dateStr,
    endDateStr: slice[slice.length - 1].dateStr,
    weeksSimulated,
    dynamic: dynamicStats,
    flatDca: flatStats,
    lumpSum: lumpStats,
    outperformanceVsFlatPct: safeDiv(dynFinal - flatFinal, Math.max(1, flatFinal), 0) * 100,
    curve,
  };
}

// =============================================================================
// SOVEREIGN STACK & HURDLE PROJECTOR (STATION 4 - STRIVE STYLE)
// =============================================================================

export function computeSovereignProjection(
  spotPriceUsd: number,
  config: SovereignProjectorConfig
): SovereignProjectorResult {
  const safeSpot = Math.max(1, Number.isFinite(spotPriceUsd) ? spotPriceUsd : 65_000);
  const stackBtc = Math.max(0, Number.isFinite(config.stackBtc) ? config.stackBtc : 0.1);
  const monthlyUsd = Math.max(0, Number.isFinite(config.monthlyContributionUsd) ? config.monthlyContributionUsd : 500);
  const years = clamp(config.horizonYears, 1, 25);
  const cagr = clamp(config.assumedBtcCagrPct, -20, 80) / 100;
  const debasement = clamp(config.fiatDebasementPct, 0, 25) / 100;

  const months = Math.round(years * 12);
  const monthlyGrowth = Math.pow(1 + cagr, 1 / 12);
  let simPrice = safeSpot;
  let futureStackBtc = stackBtc;

  for (let m = 0; m < months; m++) {
    simPrice *= monthlyGrowth;
    if (monthlyUsd > 0 && simPrice > 0) {
      futureStackBtc += monthlyUsd / simPrice;
    }
  }

  const currentValueUsd = stackBtc * safeSpot;
  const totalContributedUsd = currentValueUsd + monthlyUsd * months;
  const futureNominalUsd = futureStackBtc * simPrice;
  const deflator = Math.pow(1 + debasement, years);
  const futureRealUsd = safeDiv(futureNominalUsd, deflator, futureNominalUsd);
  const satsPerDollarProjected = safeDiv(100_000_000, simPrice, 0);
  const realMultiple = safeDiv(futureRealUsd, Math.max(1, totalContributedUsd), 1);

  return {
    currentValueUsd,
    futureNominalUsd,
    futureRealUsd,
    futureStackBtc,
    satsPerDollarProjected,
    totalContributedUsd,
    realMultiple,
  };
}

// =============================================================================
// PLAYABLE CYCLE PILOT SIMULATOR ENGINE (STATION 5)
// =============================================================================

export function createCycleSim(
  history: readonly DailyBtcPoint[],
  scenarioId: CycleSimScenarioId,
  initialCapitalUsd = 100_000
): CycleSimState {
  const meta = CYCLE_SIM_SCENARIOS.find((s) => s.id === scenarioId) ?? CYCLE_SIM_SCENARIOS[2];

  let candles = history.filter((c) => c.dateStr >= meta.startDate && c.dateStr <= meta.endDate);
  // Fallback if history is shorter than requested scenario window
  if (candles.length < 40) {
    candles = history.slice(Math.max(0, history.length - Math.min(history.length, 540)));
  }

  const startPrice = Math.max(1, candles[0]?.close ?? 10_000);
  const initAlloc: CycleSimAllocPct = 50;
  const initBtcUsd = initialCapitalUsd * (initAlloc / 100);
  const cashUsd = initialCapitalUsd - initBtcUsd;
  const btcHoldings = initBtcUsd / startPrice;
  const hodlBtc = initialCapitalUsd / startPrice;

  return {
    scenarioId: meta.id,
    phase: 'READY',
    warpSpeed: 1,
    candles,
    currentIndex: 0,
    accumulatorDays: 0,
    initialCapitalUsd,
    cashUsd,
    btcHoldings,
    targetAllocPct: initAlloc,
    equityUsd: initialCapitalUsd,
    peakEquityUsd: initialCapitalUsd,
    maxDrawdownPct: 0,
    hodlBtc,
    hodlEquityUsd: initialCapitalUsd,
    hodlPeakEquityUsd: initialCapitalUsd,
    hodlMaxDrawdownPct: 0,
    hurdleEquityUsd: initialCapitalUsd,
    equityHistory: [initialCapitalUsd],
    hodlHistory: [initialCapitalUsd],
    trades: [],
    pilotRoiPct: 0,
    hodlRoiPct: 0,
    alphaVsHodlPct: 0,
    alphaVsHurdlePct: 0,
    riskDisciplineScore: 50,
    grade: 'B',
    debriefNote: 'READY FOR CYCLE INSERTION. ADJUST BTC THRUSTERS AS TELEMETRY EVOLVES.',
  };
}

export function startCycleSim(state: CycleSimState): CycleSimState {
  if (state.candles.length < 2) return state;
  if (state.phase === 'DEBRIEF') {
    const fresh = createCycleSim(state.candles, state.scenarioId, state.initialCapitalUsd);
    return { ...fresh, phase: 'RUNNING', warpSpeed: state.warpSpeed === 0 ? 1 : state.warpSpeed };
  }
  return {
    ...state,
    phase: 'RUNNING',
    warpSpeed: state.warpSpeed === 0 ? 1 : state.warpSpeed,
  };
}

export function setCycleSimWarp(state: CycleSimState, warpSpeed: CycleSimWarpSpeed): CycleSimState {
  if (state.phase === 'DEBRIEF') return state;
  const phase = warpSpeed === 0 ? 'PAUSED' : state.phase === 'READY' ? 'RUNNING' : 'RUNNING';
  return {
    ...state,
    warpSpeed,
    phase,
  };
}

export function setCycleSimAllocation(
  state: CycleSimState,
  targetAllocPct: CycleSimAllocPct
): CycleSimState {
  if (state.candles.length === 0 || state.phase === 'DEBRIEF') return state;
  if (targetAllocPct === state.targetAllocPct) return state;

  const candle = state.candles[state.currentIndex];
  const price = Math.max(0.01, candle.close);
  const currentEq = state.cashUsd + state.btcHoldings * price;
  const desiredBtcUsd = currentEq * (targetAllocPct / 100);
  const currentBtcUsd = state.btcHoldings * price;
  const tradeNotional = Math.abs(desiredBtcUsd - currentBtcUsd);
  // Realistic 10 bps exchange fee/slippage
  const feeUsd = tradeNotional * 0.001;
  const netEq = Math.max(0, currentEq - feeUsd);

  const nextBtcUsd = netEq * (targetAllocPct / 100);
  const nextCashUsd = netEq - nextBtcUsd;
  const nextBtcHoldings = nextBtcUsd / price;

  const tradeEvent = {
    dayIndex: state.currentIndex,
    dateStr: candle.dateStr,
    price,
    riskScore: candle.riskScore,
    fromAllocPct: state.targetAllocPct,
    toAllocPct: targetAllocPct,
  };

  return {
    ...state,
    phase: state.phase === 'READY' ? 'RUNNING' : state.phase,
    cashUsd: nextCashUsd,
    btcHoldings: nextBtcHoldings,
    targetAllocPct,
    equityUsd: netEq,
    trades: [...state.trades, tradeEvent],
  };
}

function finalizeCycleSimDebrief(state: CycleSimState, disciplineAvg: number): CycleSimState {
  const pilotRoiPct = safeDiv(state.equityUsd - state.initialCapitalUsd, state.initialCapitalUsd, 0) * 100;
  const hodlRoiPct = safeDiv(state.hodlEquityUsd - state.initialCapitalUsd, state.initialCapitalUsd, 0) * 100;
  const hurdleRoiPct = safeDiv(state.hurdleEquityUsd - state.initialCapitalUsd, state.initialCapitalUsd, 0) * 100;
  const alphaVsHodlPct = pilotRoiPct - hodlRoiPct;
  const alphaVsHurdlePct = pilotRoiPct - hurdleRoiPct;

  const ddSaved = Math.max(0, Math.abs(state.hodlMaxDrawdownPct) - Math.abs(state.maxDrawdownPct));
  const compositePoints =
    (alphaVsHodlPct >= 35 ? 38 : alphaVsHodlPct >= 10 ? 28 : alphaVsHodlPct >= -5 ? 18 : alphaVsHodlPct >= -25 ? 8 : 0) +
    (alphaVsHurdlePct >= 0 ? 20 : 0) +
    clamp(ddSaved * 0.65, 0, 22) +
    clamp(disciplineAvg * 0.2, 0, 20);

  let grade: CycleSimGrade = 'D';
  let debriefNote = 'DRAWDOWN & UNDERPERFORMANCE DETECTED. RESPECT THE COWEN RISK BANDS.';
  if (compositePoints >= 80) {
    grade = 'S';
    debriefNote = 'MASTER CYCLE NAVIGATOR — OUTPERFORMED HODL WITH SURGICAL DRAWDOWN CONTROL.';
  } else if (compositePoints >= 64) {
    grade = 'A';
    debriefNote = 'EXEMPLARY FLIGHT TELEMETRY — BEAT THE HURDLE RATE AND PROTECTED CAPITAL.';
  } else if (compositePoints >= 48) {
    grade = 'B';
    debriefNote = 'SOLID CYCLE EXECUTION — TRACKED MACRO MOMENTUM WITH DISCIPLINED EXPOSURE.';
  } else if (compositePoints >= 30) {
    grade = 'C';
    debriefNote = 'SURVIVED VOLATILITY — TIGHTER RISK-BAND TRIMMING WILL BOOST COMPOUNDING.';
  }

  return {
    ...state,
    phase: 'DEBRIEF',
    pilotRoiPct,
    hodlRoiPct,
    alphaVsHodlPct,
    alphaVsHurdlePct,
    riskDisciplineScore: clamp(disciplineAvg, 0, 100),
    grade,
    debriefNote,
  };
}

/**
 * Advances the playable Cycle Pilot simulation by `dtSec` real frame seconds.
 * Safe to call every frame at 60fps; mutates nothing externally (returns updated state only when advanced).
 */
export function stepCycleSim(state: CycleSimState, dtSec: number): CycleSimState {
  if (state.phase !== 'RUNNING' || state.warpSpeed === 0 || state.candles.length < 2) {
    return state;
  }

  const lastIndex = state.candles.length - 1;
  if (state.currentIndex >= lastIndex) {
    return finalizeCycleSimDebrief(state, state.riskDisciplineScore);
  }

  // Pace 1x speed so any scenario completes in ~42 seconds at 1x, ~8.5 seconds at 5x
  const baseDaysPerSec = clamp(state.candles.length / 42, 8, 95);
  const acc = state.accumulatorDays + Math.max(0, Math.min(0.15, dtSec)) * baseDaysPerSec * state.warpSpeed;
  const wholeSteps = Math.floor(acc);
  if (wholeSteps <= 0) {
    return { ...state, accumulatorDays: acc };
  }

  let idx = state.currentIndex;
  let peakEq = state.peakEquityUsd;
  let maxDd = state.maxDrawdownPct;
  let hodlPeak = state.hodlPeakEquityUsd;
  let hodlMaxDd = state.hodlMaxDrawdownPct;
  let eq = state.equityUsd;
  let hodlEq = state.hodlEquityUsd;
  let hurdleEq = state.hurdleEquityUsd;
  let disciplineAccum = state.riskDisciplineScore * Math.max(1, idx);
  const eqHist = state.equityHistory.slice();
  const hodlHist = state.hodlHistory.slice();

  const targetIdx = Math.min(lastIndex, idx + wholeSteps);
  for (let step = idx + 1; step <= targetIdx; step++) {
    const c = state.candles[step];
    const price = Math.max(0.01, c.close);
    eq = state.cashUsd + state.btcHoldings * price;
    hodlEq = state.hodlBtc * price;
    hurdleEq = state.initialCapitalUsd * Math.pow(1.1, step / 365.25);

    if (eq > peakEq) peakEq = eq;
    if (hodlEq > hodlPeak) hodlPeak = hodlEq;
    if (peakEq > 0) maxDd = Math.min(maxDd, ((eq - peakEq) / peakEq) * 100);
    if (hodlPeak > 0) hodlMaxDd = Math.min(hodlMaxDd, ((hodlEq - hodlPeak) / hodlPeak) * 100);

    // Evaluate daily discipline alignment with Cowen Risk (ideal alloc ≈ 100% at risk <= 0.25, 0% at risk >= 0.85)
    const idealAlloc = clamp((0.88 - c.riskScore) / 0.65, 0, 1) * 100;
    const actualAlloc = eq > 0 ? ((state.btcHoldings * price) / eq) * 100 : 0;
    const dayDiscipline = 100 - Math.abs(idealAlloc - actualAlloc);
    disciplineAccum += clamp(dayDiscipline, 0, 100);

    eqHist.push(eq);
    hodlHist.push(hodlEq);
    idx = step;
  }

  const disciplineAvg = disciplineAccum / Math.max(1, idx);
  const pilotRoiPct = safeDiv(eq - state.initialCapitalUsd, state.initialCapitalUsd, 0) * 100;
  const hodlRoiPct = safeDiv(hodlEq - state.initialCapitalUsd, state.initialCapitalUsd, 0) * 100;
  const hurdleRoiPct = safeDiv(hurdleEq - state.initialCapitalUsd, state.initialCapitalUsd, 0) * 100;

  const updated: CycleSimState = {
    ...state,
    currentIndex: idx,
    accumulatorDays: acc - wholeSteps,
    equityUsd: eq,
    peakEquityUsd: peakEq,
    maxDrawdownPct: maxDd,
    hodlEquityUsd: hodlEq,
    hodlPeakEquityUsd: hodlPeak,
    hodlMaxDrawdownPct: hodlMaxDd,
    hurdleEquityUsd: hurdleEq,
    equityHistory: eqHist,
    hodlHistory: hodlHist,
    pilotRoiPct,
    hodlRoiPct,
    alphaVsHodlPct: pilotRoiPct - hodlRoiPct,
    alphaVsHurdlePct: pilotRoiPct - hurdleRoiPct,
    riskDisciplineScore: clamp(disciplineAvg, 0, 100),
  };

  if (idx >= lastIndex) {
    return finalizeCycleSimDebrief(updated, disciplineAvg);
  }
  return updated;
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
      // Check if 30D crossed above 60D within the last 14 days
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

