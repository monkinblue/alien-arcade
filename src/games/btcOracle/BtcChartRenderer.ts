import {
  drawEllipsizedText,
  font,
  THEME,
} from '../../render/chrome';
import type { ViewportRect } from '../../types';
import {
  formatShortIsoDate,
  formatUsd,
  getRiskColor,
  safeNum,
} from './BtcDialPrimitives';
import {
  BTC_HALVINGS,
  type BtcChartOverlays,
  type BtcChartScale,
  type BtcLowerOscillator,
  type BtcTimeframe,
  type DailyBtcPoint,
  type HashratePoint,
} from './types';

// =============================================================================
// SHARED CHART HELPERS
// =============================================================================

export interface ChartPlotPadding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const MAIN_CHART_PADDING: ChartPlotPadding = {
  left: 10,
  right: 64,
  top: 14,
  bottom: 22,
};

export function filterCandlesByTimeframe(
  history: readonly DailyBtcPoint[],
  timeframe: BtcTimeframe
): DailyBtcPoint[] {
  if (history.length === 0) return [];
  const daysMap: Record<BtcTimeframe, number> = {
    '30D': 31,
    '90D': 91,
    '1Y': 366,
    '4Y': 1462,
    ALL: history.length,
  };
  const count = Math.min(history.length, daysMap[timeframe]);
  return history.slice(history.length - count);
}

function formatAxisPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0';
  if (price >= 1_000_000) return `$${(price / 1_000_000).toFixed(1)}M`;
  if (price >= 100_000) return `$${Math.round(price / 1000)}K`;
  if (price >= 10_000) return `$${(price / 1000).toFixed(price % 1000 === 0 ? 0 : 1)}K`;
  if (price >= 1_000) return `$${(price / 1000).toFixed(1)}K`;
  if (price >= 10) return `$${Math.round(price)}`;
  return `$${price.toFixed(1)}`;
}

const SHORT_MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

function formatDateTick(dateStr: string, spanDays: number): string {
  if (!dateStr || dateStr.length < 10) return dateStr || '';
  const yr = dateStr.slice(0, 4);
  const moIdx = Math.max(0, Math.min(11, Number(dateStr.slice(5, 7)) - 1));
  const dd = dateStr.slice(8, 10);
  if (spanDays > 2200) return yr;
  if (spanDays > 140) return `${SHORT_MONTHS[moIdx]} '${yr.slice(2)}`;
  return `${SHORT_MONTHS[moIdx]} ${dd}`;
}

function parseIsoDayMs(dateStr: string): number {
  if (!dateStr || dateStr.length < 10) return NaN;
  const ms = Date.parse(`${dateStr.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : NaN;
}

function generateLogTicks(minVal: number, maxVal: number): number[] {
  const safeMin = Math.max(0.01, minVal);
  const safeMax = Math.max(safeMin * 1.1, maxVal);
  const ticks: number[] = [];
  const startExp = Math.floor(Math.log10(safeMin));
  const endExp = Math.ceil(Math.log10(safeMax));
  const mults = [1, 2, 5];
  for (let e = startExp; e <= endExp; e++) {
    const base = Math.pow(10, e);
    for (const m of mults) {
      const val = base * m;
      if (val >= safeMin * 0.999 && val <= safeMax * 1.001) {
        ticks.push(val);
      }
    }
  }
  if (ticks.length < 3) {
    return generateLinearTicks(safeMin, safeMax, 5);
  }
  return ticks;
}

function generateLinearTicks(minVal: number, maxVal: number, targetCount = 5): number[] {
  const range = Math.max(1e-6, maxVal - minVal);
  const rawStep = range / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 7 ? 5 : 10;
  const step = niceNorm * mag;
  const start = Math.ceil(minVal / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= maxVal + step * 0.001 && ticks.length < 12; v += step) {
    ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  }
  return ticks;
}

// =============================================================================
// 1. MAIN BTC PRICE & OVERLAY CHART
//    (LOG/LIN, RAINBOW, BMSB, 200D/200W, STH REALIZED PRICE, PI CYCLE, CROSSHAIR)
// =============================================================================

export interface MainPriceChartProps {
  candles: readonly DailyBtcPoint[];
  liveSpotPrice: number;
  athPrice: number;
  scale: BtcChartScale;
  overlays: BtcChartOverlays;
  cursor: { x: number; y: number } | null;
  hoverEnabled: boolean;
  timeSec: number;
  padding?: ChartPlotPadding;
  /** Optional external STH Realized Price latest anchor if overlay is active */
  sthRealizedPriceLatest?: number | null;
}

export interface MainPriceChartResult {
  hoveredIndex: number | null;
  plotRect: ViewportRect;
}

const RAINBOW_CORRIDOR_FILLS = [
  'rgba(76, 238, 255, 0.14)', // Band 0 -> 1: Deep Value Cyan
  'rgba(46, 236, 174, 0.13)', // Band 1 -> 2: Accumulate Teal
  'rgba(68, 255, 119, 0.12)', // Band 2 -> 3: Fair Value Green
  'rgba(182, 238, 68, 0.11)', // Band 3 -> 4: Expansion Lime
  'rgba(255, 176, 0, 0.13)',  // Band 4 -> 5: Heating Amber
  'rgba(255, 78, 52, 0.14)',  // Band 5 -> 6: Euphoria Red
] as const;

const RAINBOW_BAND_STROKES = [
  'rgba(76, 238, 255, 0.48)',
  'rgba(46, 236, 174, 0.40)',
  'rgba(68, 255, 119, 0.42)',
  'rgba(164, 255, 186, 0.65)', // Band 3 = Fair Value Centerline
  'rgba(255, 210, 72, 0.42)',
  'rgba(255, 142, 36, 0.45)',
  'rgba(255, 80, 56, 0.55)',
] as const;

export function drawMainPriceChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: MainPriceChartProps
): MainPriceChartResult {
  const pad = props.padding ?? MAIN_CHART_PADDING;
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(40, rect.height - pad.top - pad.bottom),
  };

  const candles = props.candles;
  ctx.save();

  // Dark CRT oscilloscope glass background
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  if (candles.length < 2) {
    ctx.font = font('data', 13);
    ctx.fillStyle = THEME.ACCENT_AMBER;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING HISTORICAL TELEMETRY...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return { hoveredIndex: null, plotRect };
  }

  // Compute Y bounds from candles + active overlays
  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const lo = c.low > 0 ? c.low : c.close;
    const hi = c.high > 0 ? c.high : c.close;
    if (lo > 0 && lo < rawMin) rawMin = lo;
    if (hi > rawMax) rawMax = hi;
    if (props.overlays.bmsb) {
      if (c.bmsb20wSma && c.bmsb20wSma > 0) {
        rawMin = Math.min(rawMin, c.bmsb20wSma);
        rawMax = Math.max(rawMax, c.bmsb20wSma);
      }
      if (c.bmsb21wEma && c.bmsb21wEma > 0) {
        rawMin = Math.min(rawMin, c.bmsb21wEma);
        rawMax = Math.max(rawMax, c.bmsb21wEma);
      }
    }
    if (props.overlays.sma200d && c.sma200d && c.sma200d > 0) {
      rawMin = Math.min(rawMin, c.sma200d);
      rawMax = Math.max(rawMax, c.sma200d);
    }
    if (props.overlays.sma200w && c.sma200w && c.sma200w > 0) {
      rawMin = Math.min(rawMin, c.sma200w);
      rawMax = Math.max(rawMax, c.sma200w);
    }
    if (props.overlays.sthRealizedPrice) {
      const sthVal = c.sthRealizedPrice ?? c.sth155d;
      if (sthVal && sthVal > 0) {
        rawMin = Math.min(rawMin, sthVal);
        rawMax = Math.max(rawMax, sthVal);
      }
    }
    if (props.overlays.logBands && candles.length >= 180) {
      const b0 = c.logBandValues[0];
      const b6 = c.logBandValues[6];
      if (b0 > 0) rawMin = Math.min(rawMin, b0);
      if (b6 > 0) rawMax = Math.max(rawMax, b6);
    }
  }
  if (props.liveSpotPrice > 0) {
    rawMin = Math.min(rawMin, props.liveSpotPrice);
    rawMax = Math.max(rawMax, props.liveSpotPrice);
  }
  if (props.overlays.sthRealizedPrice && props.sthRealizedPriceLatest && props.sthRealizedPriceLatest > 0) {
    rawMin = Math.min(rawMin, props.sthRealizedPriceLatest);
    rawMax = Math.max(rawMax, props.sthRealizedPriceLatest);
  }
  if (props.overlays.athLine && props.athPrice > 0 && candles.length >= 180) {
    rawMax = Math.max(rawMax, props.athPrice);
  }

  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMin <= 0) {
    rawMin = 10_000;
    rawMax = 120_000;
  }

  const isLog = props.scale === 'LOG';
  const yMin = isLog ? rawMin * 0.86 : Math.max(0, rawMin - (rawMax - rawMin) * 0.08);
  const yMax = isLog ? rawMax * 1.18 : rawMax + (rawMax - rawMin) * 0.10;
  const logMin = Math.log10(Math.max(0.01, yMin));
  const logMax = Math.log10(Math.max(yMin * 1.05, yMax));

  const n = candles.length;
  const xAt = (idx: number): number =>
    plotRect.x + (idx / Math.max(1, n - 1)) * plotRect.width;
  const yAt = (price: number): number => {
    const p = Math.max(0.01, price);
    if (isLog) {
      const t = (Math.log10(p) - logMin) / Math.max(1e-6, logMax - logMin);
      return plotRect.y + plotRect.height * (1 - t);
    }
    const t = (p - yMin) / Math.max(1e-6, yMax - yMin);
    return plotRect.y + plotRect.height * (1 - t);
  };

  // Precompute live tip price flag Y so right-axis grid labels within 16px yield cleanly!
  const lastPrice = props.liveSpotPrice > 0 ? props.liveSpotPrice : candles[n - 1].close;
  const tipX = xAt(n - 1);
  const tipY = yAt(lastPrice);
  const clampedTipY = Math.max(plotRect.y + 10, Math.min(plotRect.y + plotRect.height - 10, tipY));

  // 1. Horizontal Price Grid & Right Y-Axis Labels
  const yTicks = isLog ? generateLogTicks(yMin, yMax) : generateLinearTicks(yMin, yMax, 5);
  let lastTickY = Infinity;
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  for (const val of yTicks) {
    const py = yAt(val);
    if (py < plotRect.y + 6 || py > plotRect.y + plotRect.height - 6) continue;
    if (Math.abs(py - lastTickY) < 22) continue;
    lastTickY = py;

    ctx.strokeStyle = 'rgba(28, 92, 49, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, Math.round(py) + 0.5);
    ctx.lineTo(plotRect.x + plotRect.width, Math.round(py) + 0.5);
    ctx.stroke();

    if (Math.abs(py - clampedTipY) >= 16) {
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.fillText(formatAxisPrice(val), plotRect.x + plotRect.width + 5, py);
    }
  }

  // 2. Vertical Time Grid & Bottom X-Axis Labels (deduplicated & spaced)
  const spanDays = Math.max(
    1,
    Math.round((candles[n - 1].timestampSec - candles[0].timestampSec) / 86400)
  );
  const maxXTicks = Math.max(3, Math.floor(plotRect.width / 104));
  const xStep = Math.max(1, Math.floor((n - 1) / maxXTicks));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let lastXLabel = '';
  let lastXLabelPx = -Infinity;
  for (let i = 0; i < n; i += xStep) {
    const px = xAt(i);
    if (i > 0 && px > plotRect.x + plotRect.width - 34) continue;
    const label = formatDateTick(candles[i].dateStr, spanDays);
    if (label === lastXLabel || px - lastXLabelPx < 64) continue;
    lastXLabel = label;
    lastXLabelPx = px;

    ctx.strokeStyle = 'rgba(28, 92, 49, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(px) + 0.5, plotRect.y);
    ctx.lineTo(Math.round(px) + 0.5, plotRect.y + plotRect.height);
    ctx.stroke();

    ctx.fillStyle = THEME.TEXT_MUTED;
    const tx = Math.max(plotRect.x + 28, Math.min(plotRect.x + plotRect.width - 28, px));
    ctx.fillText(label, tx, plotRect.y + plotRect.height + 12);
  }

  // Clip geometry to plot area
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  const stride = Math.max(1, Math.floor(n / Math.max(260, Math.round(plotRect.width * 0.9))));
  const sampleIndices: number[] = [];
  for (let i = 0; i < n; i += stride) sampleIndices.push(i);
  if (sampleIndices[sampleIndices.length - 1] !== n - 1) sampleIndices.push(n - 1);

  // 3. Cowen Log Regression Rainbow Bands (7 curves / 6 shaded phosphor corridors)
  if (props.overlays.logBands) {
    for (let b = 0; b < 6; b++) {
      ctx.fillStyle = RAINBOW_CORRIDOR_FILLS[b];
      ctx.beginPath();
      for (let s = 0; s < sampleIndices.length; s++) {
        const idx = sampleIndices[s];
        const px = xAt(idx);
        const py = yAt(candles[idx].logBandValues[b + 1]);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let s = sampleIndices.length - 1; s >= 0; s--) {
        const idx = sampleIndices[s];
        ctx.lineTo(xAt(idx), yAt(candles[idx].logBandValues[b]));
      }
      ctx.closePath();
      ctx.fill();
    }

    for (let b = 0; b < 7; b++) {
      ctx.strokeStyle = RAINBOW_BAND_STROKES[b];
      ctx.lineWidth = b === 3 ? 1.4 : 0.9;
      if (b === 3) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let s = 0; s < sampleIndices.length; s++) {
        const idx = sampleIndices[s];
        const px = xAt(idx);
        const py = yAt(candles[idx].logBandValues[b]);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // 4. Halving Epoch Beacons
  if (props.overlays.halvings) {
    const firstTs = candles[0].timestampSec;
    const lastTs = candles[n - 1].timestampSec;
    for (const h of BTC_HALVINGS) {
      if (h.timestampSec < firstTs || h.timestampSec > lastTs) continue;
      let lo = 0;
      let hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (candles[mid].timestampSec < h.timestampSec) lo = mid + 1;
        else hi = mid;
      }
      const hx = Math.round(xAt(lo)) + 0.5;
      ctx.strokeStyle = 'rgba(255, 176, 0, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, plotRect.y);
      ctx.lineTo(hx, plotRect.y + plotRect.height);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = font('micro', 12);
      const pw = Math.ceil(ctx.measureText(h.shortLabel).width) + 10;
      const px = Math.max(plotRect.x + 2, Math.min(plotRect.x + plotRect.width - pw - 2, hx - pw * 0.5));
      ctx.fillStyle = 'rgba(46, 26, 4, 0.92)';
      ctx.fillRect(px, plotRect.y + 3, pw, 17);
      ctx.strokeStyle = THEME.ACCENT_AMBER;
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, plotRect.y + 3.5, pw - 1, 16);
      ctx.fillStyle = THEME.ACCENT_AMBER_HI;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(h.shortLabel, px + pw * 0.5, plotRect.y + 12);
    }
  }

  // 5. Bull Market Support Band (20W SMA / 21W EMA shaded ribbon)
  if (props.overlays.bmsb) {
    const validIdx = sampleIndices.filter((idx) => {
      const c = candles[idx];
      return c.bmsb20wSma !== null && c.bmsb21wEma !== null && c.bmsb20wSma > 0 && c.bmsb21wEma > 0;
    });
    if (validIdx.length >= 2) {
      ctx.fillStyle = 'rgba(255, 176, 0, 0.22)';
      ctx.beginPath();
      for (let i = 0; i < validIdx.length; i++) {
        const c = candles[validIdx[i]];
        const px = xAt(validIdx[i]);
        const py = yAt(Math.max(c.bmsb20wSma!, c.bmsb21wEma!));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let i = validIdx.length - 1; i >= 0; i--) {
        const c = candles[validIdx[i]];
        ctx.lineTo(xAt(validIdx[i]), yAt(Math.min(c.bmsb20wSma!, c.bmsb21wEma!)));
      }
      ctx.closePath();
      ctx.fill();

      drawSeriesLine(ctx, candles, validIdx, xAt, yAt, (c) => c.bmsb20wSma, '#6BFF95', 1.4);
      drawSeriesLine(ctx, candles, validIdx, xAt, yAt, (c) => c.bmsb21wEma, THEME.ACCENT_AMBER, 1.4);
    }
  }

  // 6. 200D SMA, 200W SMA Floor, STH Realized Price, and Pi Cycle Top Overlays
  if (props.overlays.sma200d) {
    drawSeriesLine(ctx, candles, sampleIndices, xAt, yAt, (c) => c.sma200d, THEME.ACCENT_CYAN, 1.4);
  }
  if (props.overlays.sma200w) {
    drawSeriesLine(ctx, candles, sampleIndices, xAt, yAt, (c) => c.sma200w, THEME.ACCENT_AMBER_HI, 1.9);
  }
  if (props.overlays.sthRealizedPrice) {
    // Glowing institutional STH Realized Price cost-basis line
    drawSeriesLine(
      ctx,
      candles,
      sampleIndices,
      xAt,
      yAt,
      (c) => c.sthRealizedPrice ?? c.sth155d,
      'rgba(76, 238, 255, 0.30)',
      4.2
    );
    drawSeriesLine(
      ctx,
      candles,
      sampleIndices,
      xAt,
      yAt,
      (c) => c.sthRealizedPrice ?? c.sth155d,
      '#7CF5FF',
      1.8,
      [6, 3]
    );
  }
  if (props.overlays.piCycle) {
    drawSeriesLine(ctx, candles, sampleIndices, xAt, yAt, (c) => c.pi111d, '#FF947D', 1.3, [5, 3]);
    drawSeriesLine(ctx, candles, sampleIndices, xAt, yAt, (c) => c.pi350dx2, THEME.ALERT_RED_STROKE, 1.5, [2, 3]);
  }

  // 7. ATH Reference Line
  if (props.overlays.athLine && props.athPrice > 0) {
    const athY = yAt(props.athPrice);
    if (athY >= plotRect.y + 4 && athY <= plotRect.y + plotRect.height - 4) {
      ctx.strokeStyle = 'rgba(255, 228, 143, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(plotRect.x, athY);
      ctx.lineTo(plotRect.x + plotRect.width, athY);
      ctx.stroke();
      ctx.setLineDash([]);

      const athTxt = `ATH ${formatUsd(props.athPrice, 0)}`;
      ctx.font = font('micro', 12);
      const tw = Math.ceil(ctx.measureText(athTxt).width) + 10;
      ctx.fillStyle = 'rgba(34, 20, 4, 0.90)';
      ctx.fillRect(plotRect.x + plotRect.width - tw - 4, athY - 9, tw, 17);
      ctx.fillStyle = THEME.ACCENT_AMBER_HI;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(athTxt, plotRect.x + plotRect.width - tw * 0.5 - 4, athY);
    }
  }

  // 8. Main BTC Price Curve (Soft gradient underfill + phosphor halo + crisp core beam)
  const priceYAt = (idx: number): number => {
    const p = idx === n - 1 && props.liveSpotPrice > 0 ? props.liveSpotPrice : candles[idx].close;
    return yAt(p);
  };

  if (!props.overlays.logBands) {
    const grad = ctx.createLinearGradient(0, plotRect.y, 0, plotRect.y + plotRect.height);
    grad.addColorStop(0, 'rgba(68, 255, 119, 0.24)');
    grad.addColorStop(1, 'rgba(68, 255, 119, 0.01)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xAt(sampleIndices[0]), plotRect.y + plotRect.height);
    for (let s = 0; s < sampleIndices.length; s++) {
      const idx = sampleIndices[s];
      ctx.lineTo(xAt(idx), priceYAt(idx));
    }
    ctx.lineTo(xAt(sampleIndices[sampleIndices.length - 1]), plotRect.y + plotRect.height);
    ctx.closePath();
    ctx.fill();
  }

  // Outer phosphor glow beam
  ctx.strokeStyle = 'rgba(68, 255, 119, 0.34)';
  ctx.lineWidth = 4.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let s = 0; s < sampleIndices.length; s++) {
    const idx = sampleIndices[s];
    const px = xAt(idx);
    const py = priceYAt(idx);
    if (s === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Core crisp vector trace
  ctx.strokeStyle = '#E6FFEC';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  for (let s = 0; s < sampleIndices.length; s++) {
    const idx = sampleIndices[s];
    const px = xAt(idx);
    const py = priceYAt(idx);
    if (s === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Pulsing live tip beacon at right edge
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 6.0);
  ctx.fillStyle = `rgba(68, 255, 119, ${(0.22 + pulse * 0.32).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(tipX - 2, tipY, 5 + pulse * 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(tipX - 2, tipY, 2.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore(); // end plot clip

  // Plot frame outline
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  // Right-axis Live Spot Price Flag
  const flagX = plotRect.x + plotRect.width + 1;
  const flagW = Math.max(54, pad.right - 3);
  const flagH = 20;
  ctx.fillStyle = 'rgba(10, 44, 22, 0.96)';
  ctx.fillRect(flagX, clampedTipY - flagH * 0.5, flagW, flagH);
  ctx.strokeStyle = THEME.TEXT_PRIMARY;
  ctx.lineWidth = 1.3;
  ctx.strokeRect(flagX + 0.5, clampedTipY - flagH * 0.5 + 0.5, flagW - 1, flagH - 1);
  ctx.font = font('micro', 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, formatAxisPrice(lastPrice), flagX + flagW * 0.5, clampedTipY + 0.5, flagW - 4);

  // 9. Magnetic Interactive Crosshair & Smart Auto-Positioned Tooltip Card
  let hoveredIndex: number | null = null;
  if (
    props.hoverEnabled &&
    props.cursor &&
    props.cursor.x >= plotRect.x &&
    props.cursor.x <= plotRect.x + plotRect.width &&
    props.cursor.y >= plotRect.y &&
    props.cursor.y <= plotRect.y + plotRect.height
  ) {
    const frac = (props.cursor.x - plotRect.x) / Math.max(1, plotRect.width);
    hoveredIndex = Math.max(0, Math.min(n - 1, Math.round(frac * (n - 1))));
    const pt = candles[hoveredIndex];
    const hx = xAt(hoveredIndex);
    const ptPrice = hoveredIndex === n - 1 && props.liveSpotPrice > 0 ? props.liveSpotPrice : pt.close;
    const hy = Math.max(plotRect.y, Math.min(plotRect.y + plotRect.height, yAt(ptPrice)));

    ctx.strokeStyle = 'rgba(158, 247, 184, 0.58)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, plotRect.y);
    ctx.lineTo(hx, plotRect.y + plotRect.height);
    ctx.moveTo(plotRect.x, hy);
    ctx.lineTo(plotRect.x + plotRect.width, hy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = getRiskColor(pt.riskScore);
    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(hx, hy, 2.4, 0, Math.PI * 2);
    ctx.fill();

    const sthVal = pt.sthRealizedPrice ?? pt.sth155d;
    const rows: Array<[string, string, string]> = [
      ['FAIR VAL', formatUsd(pt.logFairValue, 0), THEME.TEXT_BRIGHT],
      ['STH COST', sthVal ? formatUsd(sthVal, 0) : '--', THEME.ACCENT_CYAN],
      [
        'MVRV / SOPR',
        `${pt.mvrv !== null ? pt.mvrv.toFixed(2) : '--'} / ${pt.sthSopr !== null ? pt.sthSopr.toFixed(3) : '--'}`,
        THEME.ACCENT_AMBER_HI,
      ],
    ];

    const compactTip = plotRect.height < 130;
    const activeRows = compactTip ? rows.slice(0, 2) : rows;

    ctx.font = font('micro', 12);
    const headerW =
      ctx.measureText(pt.dateStr).width + ctx.measureText(`RISK ${pt.riskScore.toFixed(3)}`).width + 18;
    let maxRowW = headerW;
    for (const [k, v] of activeRows) {
      const rw = ctx.measureText(k).width + ctx.measureText(v).width + 18;
      if (rw > maxRowW) maxRowW = rw;
    }

    const tipW = Math.min(plotRect.width - 12, Math.max(210, Math.ceil(maxRowW + 18)));
    const tipH = 48 + activeRows.length * 19;
    const preferRight = hx + 16 + tipW <= plotRect.x + plotRect.width - 4;
    const bx = preferRight ? hx + 14 : Math.max(plotRect.x + 4, hx - tipW - 14);
    const by = Math.max(
      plotRect.y + 4,
      Math.min(plotRect.y + plotRect.height - tipH - 4, hy - tipH * 0.5)
    );

    ctx.fillStyle = 'rgba(3, 12, 7, 0.96)';
    ctx.fillRect(bx, by, tipW, tipH);
    ctx.strokeStyle = getRiskColor(pt.riskScore);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 0.5, by + 0.5, tipW - 1, tipH - 1);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.ACCENT_AMBER_HI;
    ctx.fillText(pt.dateStr, bx + 9, by + 13);

    ctx.textAlign = 'right';
    ctx.fillStyle = getRiskColor(pt.riskScore);
    ctx.fillText(`RISK ${pt.riskScore.toFixed(3)}`, bx + tipW - 9, by + 13);

    ctx.textAlign = 'left';
    ctx.font = font('display', 15);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(formatUsd(ptPrice, ptPrice >= 100 ? 0 : 2), bx + 9, by + 33);

    ctx.font = font('micro', 12);
    for (let r = 0; r < activeRows.length; r++) {
      const ry = by + 54 + r * 18;
      const keyW = ctx.measureText(activeRows[r][0]).width;
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.fillText(activeRows[r][0], bx + 9, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = activeRows[r][2];
      drawEllipsizedText(ctx, activeRows[r][1], bx + tipW - 9, ry, Math.max(40, tipW - 24 - keyW));
    }
  }

  ctx.restore();
  return { hoveredIndex, plotRect };
}

function drawSeriesLine(
  ctx: CanvasRenderingContext2D,
  candles: readonly DailyBtcPoint[],
  indices: readonly number[],
  xAt: (idx: number) => number,
  yAt: (price: number) => number,
  getter: (c: DailyBtcPoint) => number | null,
  strokeStyle: string,
  lineWidth: number,
  dash?: number[]
): void {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  let started = false;
  for (let s = 0; s < indices.length; s++) {
    const idx = indices[s];
    const v = getter(candles[idx]);
    if (v === null || !Number.isFinite(v) || v <= 0) {
      started = false;
      continue;
    }
    const px = xAt(idx);
    const py = yAt(v);
    if (!started) {
      ctx.moveTo(px, py);
      started = true;
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// =============================================================================
// 2. SYNCHRONIZED LOWER OSCILLATOR CHART
//    (RISK / SHARPE / MVRV / STH_SOPR / VOL)
// =============================================================================

export interface LowerOscillatorProps {
  candles: readonly DailyBtcPoint[];
  mode: BtcLowerOscillator;
  hoveredIndex: number | null;
  padding?: ChartPlotPadding;
  /** Optional external date-value fallback if daily candle field is sparse */
  fallbackSeries?: ReadonlyArray<{ dateStr?: string; date?: string; value: number }>;
  /** Optional badge label override (e.g. "STH-SOPR ◷7D") */
  badgePrefix?: string;
}

export function drawLowerOscillatorChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: LowerOscillatorProps
): void {
  const pad = props.padding ?? {
    left: MAIN_CHART_PADDING.left,
    right: MAIN_CHART_PADDING.right,
    top: 8,
    bottom: 8,
  };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(24, rect.height - pad.top - pad.bottom),
  };

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const candles = props.candles;
  const n = candles.length;
  if (n < 2) {
    ctx.restore();
    return;
  }

  let minV = 0;
  let maxV = 1;
  let refLines: Array<{ val: number; label: string; color: string; bold?: boolean }> = [];
  let extract: (c: DailyBtcPoint) => number | null;
  let fmtVal: (v: number) => string;
  let strokeCol: string = THEME.TEXT_PRIMARY;
  let modeLabel = props.badgePrefix ?? props.mode.replace('_', '-');

  if (props.mode === 'RISK') {
    minV = 0;
    maxV = 1;
    refLines = [
      { val: 0.2, label: '0.20', color: 'rgba(76, 238, 255, 0.45)' },
      { val: 0.5, label: '0.50', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 0.75, label: '0.75', color: 'rgba(255, 98, 71, 0.45)' },
    ];
    extract = (c) => c.riskScore;
    fmtVal = (v) => v.toFixed(3);
    strokeCol = THEME.ACCENT_AMBER_HI;
  } else if (props.mode === 'SHARPE') {
    minV = -2.2;
    maxV = 3.2;
    refLines = [
      { val: -0.5, label: '-0.5', color: 'rgba(255, 98, 71, 0.45)' },
      { val: 0.0, label: '0.0', color: 'rgba(255, 176, 0, 0.65)', bold: true },
      { val: 1.5, label: '+1.5', color: 'rgba(68, 255, 119, 0.48)' },
    ];
    extract = (c) => c.sharpe90d;
    fmtVal = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
    strokeCol = THEME.ACCENT_CYAN;
    modeLabel = props.badgePrefix ?? '90D SHARPE';
  } else if (props.mode === 'MVRV') {
    minV = 0.5;
    maxV = 3.6;
    refLines = [
      { val: 1.0, label: '1.0x', color: 'rgba(76, 238, 255, 0.65)', bold: true },
      { val: 2.0, label: '2.0x', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 3.0, label: '3.0x', color: 'rgba(255, 86, 60, 0.65)', bold: true },
    ];
    extract = (c) => c.mvrv;
    fmtVal = (v) => `${v.toFixed(2)}x`;
    strokeCol = THEME.TEXT_PRIMARY;
    modeLabel = props.badgePrefix ?? 'MVRV';
  } else if (props.mode === 'STH_SOPR') {
    minV = 0.88;
    maxV = 1.12;
    refLines = [
      { val: 0.95, label: '0.95', color: 'rgba(76, 238, 255, 0.42)' },
      { val: 1.0, label: '1.00', color: 'rgba(255, 198, 74, 0.78)', bold: true },
      { val: 1.06, label: '1.06', color: 'rgba(255, 98, 71, 0.45)' },
    ];
    extract = (c) => c.sthSopr;
    fmtVal = (v) => v.toFixed(3);
    strokeCol = THEME.ACCENT_AMBER_HI;
    modeLabel = props.badgePrefix ?? 'STH-SOPR';
  } else {
    minV = 10;
    maxV = 115;
    refLines = [
      { val: 40, label: '40%', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 80, label: '80%', color: 'rgba(255, 176, 0, 0.50)' },
    ];
    extract = (c) => c.vol30d;
    fmtVal = (v) => `${Math.round(v)}%`;
    strokeCol = '#A6FFCC';
    modeLabel = props.badgePrefix ?? '30D VOL';
  }

  const xAt = (idx: number) => plotRect.x + (idx / Math.max(1, n - 1)) * plotRect.width;
  const yAt = (v: number) => {
    const clamped = Math.max(minV, Math.min(maxV, v));
    const t = (clamped - minV) / Math.max(1e-6, maxV - minV);
    return plotRect.y + plotRect.height * (1 - t);
  };

  // Mode-specific zone shading
  if (props.mode === 'RISK') {
    const bands: Array<[number, number, string]> = [
      [0, 0.2, 'rgba(76, 238, 255, 0.08)'],
      [0.2, 0.5, 'rgba(68, 255, 119, 0.05)'],
      [0.5, 0.75, 'rgba(255, 176, 0, 0.07)'],
      [0.75, 1.0, 'rgba(255, 80, 56, 0.09)'],
    ];
    for (const [lo, hi, fill] of bands) {
      ctx.fillStyle = fill;
      ctx.fillRect(plotRect.x, yAt(hi), plotRect.width, yAt(lo) - yAt(hi));
    }
  } else if (props.mode === 'MVRV') {
    ctx.fillStyle = 'rgba(76, 238, 255, 0.09)';
    ctx.fillRect(plotRect.x, yAt(1.0), plotRect.width, yAt(minV) - yAt(1.0));
    ctx.fillStyle = 'rgba(255, 68, 56, 0.10)';
    ctx.fillRect(plotRect.x, yAt(maxV), plotRect.width, yAt(3.0) - yAt(maxV));
  } else if (props.mode === 'STH_SOPR') {
    // Cowen-style STH-SOPR translucent regime bands: <0.95 cyan loss selling | 0.985..1.015 green dip-buy | >1.05 amber profit taking
    ctx.fillStyle = 'rgba(76, 238, 255, 0.11)';
    ctx.fillRect(plotRect.x, yAt(0.95), plotRect.width, Math.max(0, yAt(minV) - yAt(0.95)));
    ctx.fillStyle = 'rgba(68, 255, 119, 0.09)';
    ctx.fillRect(plotRect.x, yAt(1.015), plotRect.width, Math.max(0, yAt(0.985) - yAt(1.015)));
    ctx.fillStyle = 'rgba(255, 176, 0, 0.11)';
    ctx.fillRect(plotRect.x, yAt(maxV), plotRect.width, Math.max(0, yAt(1.05) - yAt(maxV)));
  }

  // Reference lines & right-axis tick labels
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let lastLabelY = Infinity;
  for (const rl of refLines) {
    const ry = Math.round(yAt(rl.val)) + 0.5;
    ctx.strokeStyle = rl.color;
    ctx.lineWidth = rl.bold ? 1.3 : 1;
    ctx.setLineDash(rl.bold ? [5, 3] : [3, 3]);
    ctx.beginPath();
    ctx.moveTo(plotRect.x, ry);
    ctx.lineTo(plotRect.x + plotRect.width, ry);
    ctx.stroke();
    ctx.setLineDash([]);

    if (Math.abs(ry - lastLabelY) >= 14) {
      lastLabelY = ry;
      ctx.fillStyle = rl.bold ? THEME.ACCENT_AMBER_HI : THEME.TEXT_MUTED;
      ctx.fillText(rl.label, plotRect.x + plotRect.width + 5, ry);
    }
  }

  // Plot oscillator curve
  const stride = Math.max(1, Math.floor(n / Math.max(220, Math.round(plotRect.width * 0.9))));

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  let hasAnyPoint = false;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  let started = false;
  let lastValidVal: number | null = null;
  for (let i = 0; i < n; i += stride) {
    const v = extract(candles[i]);
    if (v === null || !Number.isFinite(v)) {
      started = false;
      continue;
    }
    hasAnyPoint = true;
    lastValidVal = v;
    const px = xAt(i);
    const py = yAt(v);
    if (!started) {
      ctx.moveTo(px, py);
      started = true;
    } else {
      ctx.lineTo(px, py);
    }
  }
  const endVal = extract(candles[n - 1]);
  if (endVal !== null && Number.isFinite(endVal)) {
    lastValidVal = endVal;
    if (started) ctx.lineTo(xAt(n - 1), yAt(endVal));
  }
  ctx.stroke();

  // Fallback series plot if daily candles didn't carry the oscillator metric directly
  if (!hasAnyPoint && props.fallbackSeries && props.fallbackSeries.length >= 2) {
    const arr = props.fallbackSeries;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i++) {
      const px = plotRect.x + (i / (arr.length - 1)) * plotRect.width;
      const py = yAt(arr[i].value);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    lastValidVal = arr[arr.length - 1].value;
  }

  // Synchronized vertical crosshair from main chart
  if (props.hoveredIndex !== null && props.hoveredIndex >= 0 && props.hoveredIndex < n) {
    const hx = xAt(props.hoveredIndex);
    ctx.strokeStyle = 'rgba(158, 247, 184, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, plotRect.y);
    ctx.lineTo(hx, plotRect.y + plotRect.height);
    ctx.stroke();
    ctx.setLineDash([]);

    const hv = extract(candles[props.hoveredIndex]);
    if (hv !== null && Number.isFinite(hv)) {
      const hy = yAt(hv);
      ctx.fillStyle = getOscillatorAccent(props.mode, hv, strokeCol);
      ctx.beginPath();
      ctx.arc(hx, hy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      lastValidVal = hv;
    }
  }
  ctx.restore();

  // Frame border
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  // Current/hovered value badge top-left inside oscillator
  if (lastValidVal !== null) {
    const badgeCol = getOscillatorAccent(props.mode, lastValidVal, strokeCol);
    const tag = `${modeLabel}: ${fmtVal(lastValidVal)}`;
    ctx.font = font('micro', 12);
    const tw = Math.ceil(ctx.measureText(tag).width) + 10;
    ctx.fillStyle = 'rgba(3, 12, 7, 0.90)';
    ctx.fillRect(plotRect.x + 4, plotRect.y + 3, tw, 17);
    ctx.fillStyle = badgeCol;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, plotRect.x + 9, plotRect.y + 12);
  }

  ctx.restore();
}

function getOscillatorAccent(
  mode: BtcLowerOscillator,
  val: number,
  fallback: string
): string {
  if (mode === 'RISK') return getRiskColor(val);
  if (mode === 'MVRV') {
    if (val < 1.0) return THEME.ACCENT_CYAN;
    if (val > 3.0) return THEME.ALERT_RED_TEXT;
    return THEME.TEXT_PRIMARY;
  }
  if (mode === 'STH_SOPR') {
    if (val >= 0.985 && val <= 1.015) return THEME.TEXT_PRIMARY;
    if (val < 0.96) return THEME.ACCENT_CYAN;
    return THEME.ACCENT_AMBER_HI;
  }
  if (mode === 'SHARPE') {
    if (val >= 1.2) return THEME.TEXT_PRIMARY;
    if (val < 0) return THEME.ALERT_RED_TEXT;
    return THEME.ACCENT_CYAN;
  }
  return fallback;
}

// =============================================================================
// 3. HASHRATE & HASH RIBBONS VECTOR TREND CHART (TAB 3A — MEMPOOL.SPACE)
// =============================================================================

export function drawHashrateChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  history: readonly HashratePoint[],
  cursor: { x: number; y: number } | null = null,
  hoverEnabled = false
): void {
  const pad = { left: 8, right: 56, top: 18, bottom: 18 };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(28, rect.height - pad.top - pad.bottom),
  };

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  if (history.length < 2) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING HASH RIBBONS...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return;
  }

  let minH = Infinity;
  let maxH = -Infinity;
  for (const p of history) {
    if (p.hashrateEh > 0) {
      minH = Math.min(minH, p.hashrateEh);
      maxH = Math.max(maxH, p.hashrateEh);
    }
    if (p.sma30Eh) {
      minH = Math.min(minH, p.sma30Eh);
      maxH = Math.max(maxH, p.sma30Eh);
    }
    if (p.sma60Eh) {
      minH = Math.min(minH, p.sma60Eh);
      maxH = Math.max(maxH, p.sma60Eh);
    }
  }
  if (!Number.isFinite(minH) || !Number.isFinite(maxH)) {
    minH = 400;
    maxH = 900;
  }
  const yMin = Math.max(0, minH * 0.90);
  const yMax = maxH * 1.08;
  const xAt = (i: number) => plotRect.x + (i / (history.length - 1)) * plotRect.width;
  const yAt = (v: number) =>
    plotRect.y + plotRect.height * (1 - (v - yMin) / Math.max(1e-6, yMax - yMin));

  // Inline compact legend top-left
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let lx = plotRect.x;
  const legEntries: Array<[string, string]> = [
    ['RAW', THEME.ACCENT_CYAN],
    ['30D', THEME.TEXT_PRIMARY],
    ['60D', THEME.ACCENT_AMBER],
  ];
  for (const [lbl, col] of legEntries) {
    const w = Math.ceil(ctx.measureText(lbl).width);
    if (lx + w + 14 > rect.x + rect.width - 4) break;
    ctx.fillStyle = col;
    ctx.fillRect(lx, rect.y + 6, 7, 5);
    ctx.fillText(lbl, lx + 10, rect.y + 9);
    lx += w + 16;
  }

  // Grid + right ticks
  const ticks = generateLinearTicks(yMin, yMax, 3);
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  let lastY = Infinity;
  for (const t of ticks) {
    const py = yAt(t);
    if (py < plotRect.y + 4 || py > plotRect.y + plotRect.height - 4) continue;
    if (Math.abs(py - lastY) < 18) continue;
    lastY = py;
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, Math.round(py) + 0.5);
    ctx.lineTo(plotRect.x + plotRect.width, Math.round(py) + 0.5);
    ctx.stroke();
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText(`${Math.round(t)} EH`, plotRect.x + plotRect.width + 4, py);
  }

  // Raw daily hashrate fill + trace
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  const grad = ctx.createLinearGradient(0, plotRect.y, 0, plotRect.y + plotRect.height);
  grad.addColorStop(0, 'rgba(76, 238, 255, 0.20)');
  grad.addColorStop(1, 'rgba(76, 238, 255, 0.01)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(xAt(0), plotRect.y + plotRect.height);
  for (let i = 0; i < history.length; i++) {
    ctx.lineTo(xAt(i), yAt(history[i].hashrateEh));
  }
  ctx.lineTo(xAt(history.length - 1), plotRect.y + plotRect.height);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(76, 238, 255, 0.68)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i < history.length; i++) {
    const px = xAt(i);
    const py = yAt(history[i].hashrateEh);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const plotSma = (getter: (p: HashratePoint) => number | null, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < history.length; i++) {
      const v = getter(history[i]);
      if (v === null || !Number.isFinite(v)) continue;
      const px = xAt(i);
      const py = yAt(v);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  };
  plotSma((p) => p.sma30Eh, THEME.TEXT_PRIMARY);
  plotSma((p) => p.sma60Eh, THEME.ACCENT_AMBER);
  ctx.restore();

  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.textAlign = 'left';
  ctx.fillText(formatShortIsoDate(history[0].dateStr), plotRect.x + 2, rect.y + rect.height - 7);
  ctx.textAlign = 'right';
  ctx.fillText(
    formatShortIsoDate(history[history.length - 1].dateStr),
    plotRect.x + plotRect.width - 2,
    rect.y + rect.height - 7
  );

  // Interactive hover readout
  if (
    hoverEnabled &&
    cursor &&
    cursor.x >= plotRect.x &&
    cursor.x <= plotRect.x + plotRect.width &&
    cursor.y >= plotRect.y &&
    cursor.y <= plotRect.y + plotRect.height
  ) {
    const idx = Math.max(
      0,
      Math.min(history.length - 1, Math.round(((cursor.x - plotRect.x) / plotRect.width) * (history.length - 1)))
    );
    const pt = history[idx];
    const hx = xAt(idx);
    ctx.strokeStyle = 'rgba(158, 247, 184, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, plotRect.y);
    ctx.lineTo(hx, plotRect.y + plotRect.height);
    ctx.stroke();
    ctx.setLineDash([]);

    const tipTxt = `${formatShortIsoDate(pt.dateStr)} · ${Math.round(pt.hashrateEh)} EH (30D ${
      pt.sma30Eh ? Math.round(pt.sma30Eh) : '--'
    })`;
    ctx.font = font('micro', 12);
    const tw = Math.min(plotRect.width - 8, Math.ceil(ctx.measureText(tipTxt).width) + 12);
    const bx = Math.max(plotRect.x + 3, Math.min(plotRect.x + plotRect.width - tw - 3, hx - tw * 0.5));
    const by = plotRect.y + 4;
    ctx.fillStyle = 'rgba(3, 12, 7, 0.94)';
    ctx.fillRect(bx, by, tw, 18);
    ctx.strokeStyle = THEME.ACCENT_CYAN;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 17);
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, tipTxt, bx + tw * 0.5, by + 9.5, tw - 8);
  }

  ctx.restore();
}

// =============================================================================
// 4. MULTI-LINE / DUAL-AXIS INSTITUTIONAL MACRO & CROSS-ASSET OSCILLOSCOPE
//    (US Net Liquidity, G3 YoY%, TIPS vs USD, HY OAS, USD/JPY vs VIX, BTC/XAU, BTC/NDX)
// =============================================================================

export interface MacroScopePoint {
  dateStr?: string;
  date?: string;
  value: number;
}

export interface MacroScopeSeries {
  id: string;
  label: string;
  points: readonly MacroScopePoint[];
  color: string;
  /** Default 'right'. Use 'left' for dual-axis overlays (e.g. Broad USD vs TIPS, VIX vs USD/JPY). */
  axis?: 'right' | 'left';
  lineWidth?: number;
  dash?: number[];
  fillArea?: boolean;
  formatValue?: (v: number) => string;
}

export interface MacroScopeRefLine {
  value: number;
  label: string;
  color: string;
  axis?: 'right' | 'left';
  dash?: number[];
  shadeAbove?: string;
  shadeBelow?: string;
}

export interface MultiLineMacroScopeProps {
  series: readonly MacroScopeSeries[];
  refLines?: readonly MacroScopeRefLine[];
  cursor: { x: number; y: number } | null;
  hoverEnabled: boolean;
  timeSec: number;
  formatRightAxis?: (v: number) => string;
  formatLeftAxis?: (v: number) => string;
  emptyMessage?: string;
  /** Hide top legend strip if panel header already names the single curve */
  hideLegend?: boolean;
}

interface ParsedScopePoint {
  tsMs: number;
  dateStr: string;
  value: number;
}

function defaultAxisFmt(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1000) return `${(v / 1000).toFixed(1)}K`;
  if (abs >= 100) return `${Math.round(v)}`;
  if (abs >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

export function drawMultiLineMacroScope(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: MultiLineMacroScopeProps
): void {
  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  // Filter valid points and parse timestamps for true chronological alignment across series
  const parsedSeries: Array<{
    spec: MacroScopeSeries;
    axis: 'right' | 'left';
    pts: ParsedScopePoint[];
  }> = [];

  let minTs = Infinity;
  let maxTs = -Infinity;
  let hasLeftAxis = false;

  for (const s of props.series) {
    const pts: ParsedScopePoint[] = [];
    for (const p of s.points) {
      if (!Number.isFinite(p.value)) continue;
      const dStr = p.dateStr ?? p.date ?? '';
      const ts = parseIsoDayMs(dStr);
      if (!Number.isFinite(ts)) continue;
      pts.push({ tsMs: ts, dateStr: dStr, value: p.value });
      if (ts < minTs) minTs = ts;
      if (ts > maxTs) maxTs = ts;
    }
    if (pts.length >= 2) {
      const ax = s.axis === 'left' ? 'left' : 'right';
      if (ax === 'left') hasLeftAxis = true;
      parsedSeries.push({ spec: s, axis: ax, pts });
    }
  }

  if (parsedSeries.length === 0 || !Number.isFinite(minTs) || maxTs <= minTs) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      props.emptyMessage ?? 'AWAITING INSTITUTIONAL SERIES...',
      rect.x + rect.width * 0.5,
      rect.y + rect.height * 0.5
    );
    ctx.restore();
    return;
  }

  // Dynamic margins so dual-axis scopes never clip left/right labels
  const fmtRight = props.formatRightAxis ?? defaultAxisFmt;
  const fmtLeft = props.formatLeftAxis ?? defaultAxisFmt;
  const showLegend = !props.hideLegend && parsedSeries.length > 0;
  const topPad = showLegend ? 20 : 8;
  const botPad = 18;
  const rightPad = rect.width < 320 ? 50 : 56;
  const leftPad = hasLeftAxis ? (rect.width < 320 ? 46 : 52) : 8;

  const plotRect: ViewportRect = {
    x: rect.x + leftPad,
    y: rect.y + topPad,
    width: Math.max(40, rect.width - leftPad - rightPad),
    height: Math.max(30, rect.height - topPad - botPad),
  };

  // Compute independent Y ranges for right and left axes
  const computeAxisBounds = (axis: 'right' | 'left'): { min: number; max: number } => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const ps of parsedSeries) {
      if (ps.axis !== axis) continue;
      for (const pt of ps.pts) {
        if (pt.value < lo) lo = pt.value;
        if (pt.value > hi) hi = pt.value;
      }
    }
    if (props.refLines) {
      for (const rl of props.refLines) {
        const rAx = rl.axis ?? 'right';
        if (rAx !== axis) continue;
        // Pull range gently toward critical reference lines if within reasonable distance
        if (Number.isFinite(lo) && Number.isFinite(hi)) {
          const span = Math.max(1e-4, hi - lo);
          if (rl.value >= lo - span * 0.9 && rl.value <= hi + span * 0.9) {
            lo = Math.min(lo, rl.value);
            hi = Math.max(hi, rl.value);
          }
        }
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      return { min: 0, max: 1 };
    }
    if (Math.abs(hi - lo) < 1e-6) {
      const pad = Math.max(1, Math.abs(hi) * 0.1);
      return { min: lo - pad, max: hi + pad };
    }
    const span = hi - lo;
    return { min: lo - span * 0.10, max: hi + span * 0.12 };
  };

  const rightBounds = computeAxisBounds('right');
  const leftBounds = hasLeftAxis ? computeAxisBounds('left') : rightBounds;

  const xAtTs = (tsMs: number): number =>
    plotRect.x + ((tsMs - minTs) / Math.max(1, maxTs - minTs)) * plotRect.width;

  const yAtAxis = (val: number, axis: 'right' | 'left'): number => {
    const b = axis === 'left' ? leftBounds : rightBounds;
    const t = (val - b.min) / Math.max(1e-6, b.max - b.min);
    return plotRect.y + plotRect.height * (1 - t);
  };

  // Top Legend Strip (auto-fits without overflow)
  if (showLegend) {
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    let lx = plotRect.x;
    const maxLegX = rect.x + rect.width - 4;
    for (const ps of parsedSeries) {
      const latest = ps.pts[ps.pts.length - 1];
      const valStr = ps.spec.formatValue
        ? ps.spec.formatValue(latest.value)
        : (ps.axis === 'left' ? fmtLeft : fmtRight)(latest.value);
      const itemTxt = `${ps.spec.label} ${valStr}`;
      const tw = Math.ceil(ctx.measureText(itemTxt).width);
      if (lx > plotRect.x && lx + tw + 16 > maxLegX) break;
      ctx.fillStyle = ps.spec.color;
      ctx.fillRect(lx, rect.y + 7, 7, 5);
      ctx.fillStyle = ps.spec.color;
      drawEllipsizedText(ctx, itemTxt, lx + 10, rect.y + 10, Math.max(36, maxLegX - lx - 10));
      lx += tw + 18;
    }
  }

  // Precompute latest right-axis endpoint Y for collision guard
  const primaryRight = parsedSeries.find((ps) => ps.axis === 'right');
  const rightTipVal = primaryRight ? primaryRight.pts[primaryRight.pts.length - 1].value : null;
  const rightTipY =
    rightTipVal !== null
      ? Math.max(plotRect.y + 9, Math.min(plotRect.y + plotRect.height - 9, yAtAxis(rightTipVal, 'right')))
      : -999;

  // Horizontal Grid & Right Y-Axis Ticks
  const rightTicks = generateLinearTicks(rightBounds.min, rightBounds.max, plotRect.height < 110 ? 3 : 4);
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  let lastRightTickY = Infinity;
  for (const tv of rightTicks) {
    const py = yAtAxis(tv, 'right');
    if (py < plotRect.y + 5 || py > plotRect.y + plotRect.height - 5) continue;
    if (Math.abs(py - lastRightTickY) < 18) continue;
    lastRightTickY = py;

    ctx.strokeStyle = 'rgba(28, 92, 49, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, Math.round(py) + 0.5);
    ctx.lineTo(plotRect.x + plotRect.width, Math.round(py) + 0.5);
    ctx.stroke();

    if (Math.abs(py - rightTipY) >= 21) {
      ctx.textAlign = 'left';
      ctx.fillStyle = primaryRight && hasLeftAxis ? primaryRight.spec.color : THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, fmtRight(tv), plotRect.x + plotRect.width + 4, py, rightPad - 5);
    }
  }

  // Optional Left Y-Axis Ticks (colored to match left series)
  if (hasLeftAxis) {
    const primaryLeft = parsedSeries.find((ps) => ps.axis === 'left');
    const leftTicks = generateLinearTicks(leftBounds.min, leftBounds.max, plotRect.height < 110 ? 3 : 4);
    let lastLeftTickY = Infinity;
    ctx.textAlign = 'right';
    for (const tv of leftTicks) {
      const py = yAtAxis(tv, 'left');
      if (py < plotRect.y + 6 || py > plotRect.y + plotRect.height - 6) continue;
      if (Math.abs(py - lastLeftTickY) < 18) continue;
      lastLeftTickY = py;
      ctx.fillStyle = primaryLeft ? primaryLeft.spec.color : THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, fmtLeft(tv), plotRect.x - 4, py, leftPad - 6);
    }
  }

  // Vertical Time Grid & X-Axis Labels (non-repeating)
  const spanDays = Math.max(1, Math.round((maxTs - minTs) / 86_400_000));
  const tickCount = Math.max(2, Math.min(5, Math.floor(plotRect.width / 82)));
  ctx.textAlign = 'center';
  let lastXLabel = '';
  let lastXLabelPx = -Infinity;
  for (let i = 0; i <= tickCount; i++) {
    const frac = i / tickCount;
    const ts = minTs + frac * (maxTs - minTs);
    const px = plotRect.x + frac * plotRect.width;
    const iso = new Date(ts).toISOString().slice(0, 10);
    const lbl = formatDateTick(iso, spanDays);
    if (lbl === lastXLabel || px - lastXLabelPx < 56) continue;
    lastXLabel = lbl;
    lastXLabelPx = px;

    if (i > 0 && i < tickCount) {
      ctx.strokeStyle = 'rgba(28, 92, 49, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(px) + 0.5, plotRect.y);
      ctx.lineTo(Math.round(px) + 0.5, plotRect.y + plotRect.height);
      ctx.stroke();
    }

    ctx.fillStyle = THEME.TEXT_MUTED;
    const tx = Math.max(plotRect.x + 24, Math.min(plotRect.x + plotRect.width - 24, px));
    ctx.fillText(lbl, tx, plotRect.y + plotRect.height + 10);
  }

  // Clipped plot geometry (reference bands, area fills, vector curves)
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  // Reference danger/datum shading & dashed lines (drawn underneath curves)
  if (props.refLines) {
    for (const rl of props.refLines) {
      const rAx = rl.axis ?? 'right';
      const ry = yAtAxis(rl.value, rAx);
      if (rl.shadeAbove && ry > plotRect.y) {
        ctx.fillStyle = rl.shadeAbove;
        ctx.fillRect(plotRect.x, plotRect.y, plotRect.width, Math.min(plotRect.height, ry - plotRect.y));
      }
      if (rl.shadeBelow && ry < plotRect.y + plotRect.height) {
        const topY = Math.max(plotRect.y, ry);
        ctx.fillStyle = rl.shadeBelow;
        ctx.fillRect(plotRect.x, topY, plotRect.width, plotRect.y + plotRect.height - topY);
      }
      if (ry >= plotRect.y + 2 && ry <= plotRect.y + plotRect.height - 2) {
        ctx.strokeStyle = rl.color;
        ctx.lineWidth = 1.25;
        ctx.setLineDash(rl.dash ?? [4, 3]);
        ctx.beginPath();
        ctx.moveTo(plotRect.x, Math.round(ry) + 0.5);
        ctx.lineTo(plotRect.x + plotRect.width, Math.round(ry) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // Draw each series
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 5.0);
  for (let sIdx = 0; sIdx < parsedSeries.length; sIdx++) {
    const ps = parsedSeries[sIdx];
    const pts = ps.pts;
    const stride = Math.max(1, Math.floor(pts.length / Math.max(180, Math.round(plotRect.width * 0.9))));

    if (ps.spec.fillArea) {
      const grad = ctx.createLinearGradient(0, plotRect.y, 0, plotRect.y + plotRect.height);
      grad.addColorStop(0, ps.spec.color);
      grad.addColorStop(1, 'rgba(2, 8, 5, 0)');
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(xAtTs(pts[0].tsMs), plotRect.y + plotRect.height);
      for (let i = 0; i < pts.length; i += stride) {
        ctx.lineTo(xAtTs(pts[i].tsMs), yAtAxis(pts[i].value, ps.axis));
      }
      const lastPt = pts[pts.length - 1];
      ctx.lineTo(xAtTs(lastPt.tsMs), yAtAxis(lastPt.value, ps.axis));
      ctx.lineTo(xAtTs(lastPt.tsMs), plotRect.y + plotRect.height);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Soft phosphor halo for primary series
    if (sIdx === 0 && !ps.spec.dash) {
      ctx.save();
      ctx.strokeStyle = ps.spec.color;
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = (ps.spec.lineWidth ?? 1.8) + 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += stride) {
        const px = xAtTs(pts[i].tsMs);
        const py = yAtAxis(pts[i].value, ps.axis);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      const lastPt = pts[pts.length - 1];
      ctx.lineTo(xAtTs(lastPt.tsMs), yAtAxis(lastPt.value, ps.axis));
      ctx.stroke();
      ctx.restore();
    }

    // Crisp vector beam
    ctx.save();
    ctx.strokeStyle = ps.spec.color;
    ctx.lineWidth = ps.spec.lineWidth ?? (sIdx === 0 ? 1.85 : 1.45);
    if (ps.spec.dash) ctx.setLineDash(ps.spec.dash);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += stride) {
      const px = xAtTs(pts[i].tsMs);
      const py = yAtAxis(pts[i].value, ps.axis);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    const lastPt = pts[pts.length - 1];
    ctx.lineTo(xAtTs(lastPt.tsMs), yAtAxis(lastPt.value, ps.axis));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Pulsing endpoint dot on primary series
    if (sIdx === 0) {
      const ex = xAtTs(lastPt.tsMs) - 1;
      const ey = yAtAxis(lastPt.value, ps.axis);
      ctx.fillStyle = ps.spec.color;
      ctx.globalAlpha = 0.25 + pulse * 0.28;
      ctx.beginPath();
      ctx.arc(ex, ey, 4.5 + pulse * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Draw crisp dark-backed reference threshold pills ABOVE series curves so curves NEVER obscure labels!
  if (props.refLines) {
    for (const rl of props.refLines) {
      if (!rl.label) continue;
      const rAx = rl.axis ?? 'right';
      const ry = yAtAxis(rl.value, rAx);
      if (ry < plotRect.y + 2 || ry > plotRect.y + plotRect.height - 2) continue;
      ctx.font = font('micro', 12);
      const tw = Math.ceil(ctx.measureText(rl.label).width) + 10;
      const bx = plotRect.x + 5;
      const by = Math.max(plotRect.y + 3, Math.min(plotRect.y + plotRect.height - 19, Math.round(ry - 8)));
      ctx.fillStyle = 'rgba(2, 10, 6, 0.94)';
      ctx.fillRect(bx, by, tw, 16);
      ctx.strokeStyle = rl.color;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 15);
      ctx.globalAlpha = 1;
      ctx.fillStyle = rl.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(rl.label, bx + 5, by + 8.5);
    }
  }

  ctx.restore(); // end plot clip

  // Plot border
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  // Right-axis live endpoint tag for primary right series
  if (primaryRight && rightTipVal !== null) {
    const flagX = plotRect.x + plotRect.width + 1;
    const flagW = Math.max(46, rightPad - 2);
    const flagH = 18;
    ctx.fillStyle = 'rgba(6, 26, 15, 0.95)';
    ctx.fillRect(flagX, rightTipY - flagH * 0.5, flagW, flagH);
    ctx.strokeStyle = primaryRight.spec.color;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(flagX + 0.5, rightTipY - flagH * 0.5 + 0.5, flagW - 1, flagH - 1);
    ctx.font = font('micro', 12);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, fmtRight(rightTipVal), flagX + flagW * 0.5, rightTipY + 0.5, flagW - 4);
  }

  // Magnetic Interactive Crosshair & Auto-Positioned Tooltip
  if (
    props.hoverEnabled &&
    props.cursor &&
    props.cursor.x >= plotRect.x &&
    props.cursor.x <= plotRect.x + plotRect.width &&
    props.cursor.y >= plotRect.y &&
    props.cursor.y <= plotRect.y + plotRect.height
  ) {
    const hoverFrac = (props.cursor.x - plotRect.x) / Math.max(1, plotRect.width);
    const targetTs = minTs + hoverFrac * (maxTs - minTs);
    const hx = props.cursor.x;

    ctx.strokeStyle = 'rgba(158, 247, 184, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, plotRect.y);
    ctx.lineTo(hx, plotRect.y + plotRect.height);
    ctx.stroke();
    ctx.setLineDash([]);

    const rows: Array<{ label: string; value: string; color: string }> = [];
    let snappedDate = new Date(targetTs).toISOString().slice(0, 10);

    for (let sIdx = 0; sIdx < parsedSeries.length; sIdx++) {
      const ps = parsedSeries[sIdx];
      const nearest = findNearestByTs(ps.pts, targetTs);
      if (!nearest) continue;
      if (sIdx === 0) snappedDate = nearest.dateStr;

      const nx = xAtTs(nearest.tsMs);
      const ny = Math.max(plotRect.y + 2, Math.min(plotRect.y + plotRect.height - 2, yAtAxis(nearest.value, ps.axis)));
      ctx.fillStyle = ps.spec.color;
      ctx.beginPath();
      ctx.arc(nx, ny, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(nx, ny, 1.8, 0, Math.PI * 2);
      ctx.fill();

      const valStr = ps.spec.formatValue
        ? ps.spec.formatValue(nearest.value)
        : (ps.axis === 'left' ? fmtLeft : fmtRight)(nearest.value);
      rows.push({ label: ps.spec.label, value: valStr, color: ps.spec.color });
    }

    if (rows.length > 0) {
      ctx.font = font('micro', 12);
      let maxRowW = ctx.measureText(snappedDate).width + 16;
      for (const r of rows) {
        const w = ctx.measureText(r.label).width + ctx.measureText(r.value).width + 18;
        if (w > maxRowW) maxRowW = w;
      }
      const tipW = Math.min(plotRect.width - 10, Math.max(148, Math.ceil(maxRowW + 16)));
      const tipH = 24 + rows.length * 17;
      const preferRight = hx + 12 + tipW <= plotRect.x + plotRect.width - 3;
      const bx = preferRight ? hx + 10 : Math.max(plotRect.x + 3, hx - tipW - 10);
      const by = Math.max(
        plotRect.y + 4,
        Math.min(plotRect.y + plotRect.height - tipH - 4, props.cursor.y - tipH * 0.5)
      );

      ctx.fillStyle = 'rgba(3, 12, 7, 0.96)';
      ctx.fillRect(bx, by, tipW, tipH);
      ctx.strokeStyle = parsedSeries[0].spec.color;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(bx + 0.5, by + 0.5, tipW - 1, tipH - 1);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = THEME.ACCENT_AMBER_HI;
      ctx.fillText(snappedDate, bx + 8, by + 12);

      for (let i = 0; i < rows.length; i++) {
        const ry = by + 29 + i * 17;
        const kw = ctx.measureText(rows[i].label).width;
        ctx.textAlign = 'left';
        ctx.fillStyle = THEME.TEXT_MUTED;
        ctx.fillText(rows[i].label, bx + 8, ry);
        ctx.textAlign = 'right';
        ctx.fillStyle = rows[i].color;
        drawEllipsizedText(ctx, rows[i].value, bx + tipW - 8, ry, Math.max(40, tipW - 22 - kw));
      }
    }
  }

  ctx.restore();
}

function findNearestByTs(
  pts: readonly ParsedScopePoint[],
  targetTs: number
): ParsedScopePoint | null {
  if (pts.length === 0) return null;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].tsMs < targetTs) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(pts[lo - 1].tsMs - targetTs) < Math.abs(pts[lo].tsMs - targetTs)) {
    return pts[lo - 1];
  }
  return pts[lo];
}

// =============================================================================
// 5. COMPACT VECTOR SPARKLINE PLOT (TAB 2 OI 30D & TAB 3 STABLECOIN 90D)
// =============================================================================

export interface SparklinePlotOptions {
  color: string;
  labelLeft?: string;
  labelRight?: string;
  zeroLine?: boolean;
  fillArea?: boolean;
}

export function drawSparklinePlot(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  values: readonly number[],
  options: SparklinePlotOptions
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(2, 10, 6, 0.92)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const valid = values.filter((v) => Number.isFinite(v));
  const topLabelH = options.labelLeft || options.labelRight ? 15 : 4;
  const plotX = rect.x + 4;
  const plotY = rect.y + topLabelH;
  const plotW = Math.max(20, rect.width - 8);
  const plotH = Math.max(12, rect.height - topLabelH - 4);

  if (options.labelLeft || options.labelRight) {
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    if (options.labelLeft) {
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, options.labelLeft, rect.x + 5, rect.y + 8, rect.width * 0.55);
    }
    if (options.labelRight) {
      ctx.textAlign = 'right';
      ctx.fillStyle = options.color;
      drawEllipsizedText(ctx, options.labelRight, rect.x + rect.width - 5, rect.y + 8, rect.width * 0.45);
    }
  }

  if (valid.length < 2) {
    ctx.restore();
    return;
  }

  let lo = Infinity;
  let hi = -Infinity;
  for (const v of valid) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (options.zeroLine) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const span = Math.max(1e-6, hi - lo);
  const yMin = lo - span * 0.08;
  const yMax = hi + span * 0.10;

  const xAt = (i: number) => plotX + (i / (valid.length - 1)) * plotW;
  const yAt = (v: number) => plotY + plotH * (1 - (safeNum(v, yMin) - yMin) / Math.max(1e-6, yMax - yMin));

  if (options.zeroLine) {
    const zy = yAt(0);
    if (zy >= plotY && zy <= plotY + plotH) {
      ctx.strokeStyle = 'rgba(255, 176, 0, 0.42)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(plotX, zy);
      ctx.lineTo(plotX + plotW, zy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  if (options.fillArea !== false) {
    const grad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    grad.addColorStop(0, options.color);
    grad.addColorStop(1, 'rgba(2, 10, 6, 0)');
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xAt(0), plotY + plotH);
    for (let i = 0; i < valid.length; i++) {
      ctx.lineTo(xAt(i), yAt(valid[i]));
    }
    ctx.lineTo(xAt(valid.length - 1), plotY + plotH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.strokeStyle = options.color;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < valid.length; i++) {
    const px = xAt(i);
    const py = yAt(valid[i]);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Live endpoint dot
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(xAt(valid.length - 1), yAt(valid[valid.length - 1]), 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =============================================================================
// 6. ZONED MINI OSCILLOSCOPE SPARKLINE (30D FUNDING, 30D OI, 1Y MVRV, 30D SOFR-IORB)
// =============================================================================

export interface ZonedSparklineBand {
  from: number;
  to: number;
  fill: string;
}

export interface ZonedSparklineRefLine {
  val: number;
  label: string;
  color: string;
  dash?: number[];
}

export interface ZonedSparklineProps {
  values: readonly number[];
  color: string;
  labelLeft?: string;
  labelRight?: string;
  rightColor?: string;
  minVal?: number;
  maxVal?: number;
  bands?: readonly ZonedSparklineBand[];
  refLines?: readonly ZonedSparklineRefLine[];
  fillArea?: boolean;
  /** Optional subtle cue when a live session buffer has < 3 ticks so plot never looks blank */
  sessionTrackingCue?: string;
}

export function drawZonedSparkline(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: ZonedSparklineProps
): void {
  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const hasHdr = Boolean(props.labelLeft || props.labelRight);
  const topH = hasHdr ? 16 : 4;
  if (hasHdr) {
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    if (props.labelLeft) {
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, props.labelLeft, rect.x + 5, rect.y + 8, rect.width * 0.58);
    }
    if (props.labelRight) {
      ctx.textAlign = 'right';
      ctx.fillStyle = props.rightColor ?? props.color;
      drawEllipsizedText(ctx, props.labelRight, rect.x + rect.width - 5, rect.y + 8, rect.width * 0.44);
    }
  }

  const valid = props.values.filter((v) => Number.isFinite(v));
  const hasRefLabels = Boolean(props.refLines && props.refLines.some((r) => Boolean(r.label)));
  let rightPad = 4;
  if (hasRefLabels && props.refLines) {
    ctx.font = font('micro', 12);
    let maxW = 0;
    for (const rl of props.refLines) {
      if (!rl.label) continue;
      const w = Math.ceil(ctx.measureText(rl.label).width);
      if (w > maxW) maxW = w;
    }
    rightPad = Math.min(Math.floor(rect.width * 0.34), Math.max(38, maxW + 8));
  }

  const plotX = rect.x + 4;
  const plotY = rect.y + topH;
  const plotW = Math.max(24, rect.width - 4 - rightPad);
  const plotH = Math.max(18, rect.height - topH - 4);

  if (valid.length < 2) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING SERIES...', plotX + plotW * 0.5, plotY + plotH * 0.5);
    ctx.restore();
    return;
  }

  let lo = props.minVal !== undefined ? props.minVal : Infinity;
  let hi = props.maxVal !== undefined ? props.maxVal : -Infinity;
  for (const v of valid) {
    if (props.minVal === undefined && v < lo) lo = v;
    if (props.maxVal === undefined && v > hi) hi = v;
  }
  if (props.refLines) {
    for (const rl of props.refLines) {
      if (props.minVal === undefined) lo = Math.min(lo, rl.val);
      if (props.maxVal === undefined) hi = Math.max(hi, rl.val);
    }
  }
  const span = Math.max(1e-4, hi - lo);
  const yMin = props.minVal !== undefined ? props.minVal : lo - span * 0.12;
  const yMax = props.maxVal !== undefined ? props.maxVal : hi + span * 0.12;

  const xAt = (i: number) => plotX + (i / (valid.length - 1)) * plotW;
  const yAt = (v: number) => {
    const c = Math.max(yMin, Math.min(yMax, v));
    return plotY + plotH * (1 - (c - yMin) / Math.max(1e-6, yMax - yMin));
  };

  // Clipped interior: translucent regime bands + dashed lines + vector curve
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotX, plotY, plotW, plotH);
  ctx.clip();

  if (props.bands) {
    for (const b of props.bands) {
      const yTop = yAt(Math.max(b.from, b.to));
      const yBot = yAt(Math.min(b.from, b.to));
      ctx.fillStyle = b.fill;
      ctx.fillRect(plotX, yTop, plotW, Math.max(0, yBot - yTop));
    }
  }

  if (props.refLines) {
    for (const rl of props.refLines) {
      const ry = Math.round(yAt(rl.val)) + 0.5;
      if (ry < plotY || ry > plotY + plotH) continue;
      ctx.strokeStyle = rl.color;
      ctx.lineWidth = 1.1;
      ctx.setLineDash(rl.dash ?? [3, 3]);
      ctx.beginPath();
      ctx.moveTo(plotX, ry);
      ctx.lineTo(plotX + plotW, ry);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  if (props.fillArea !== false) {
    const grad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    grad.addColorStop(0, props.color);
    grad.addColorStop(1, 'rgba(2, 8, 5, 0)');
    ctx.save();
    ctx.globalAlpha = 0.20;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xAt(0), plotY + plotH);
    for (let i = 0; i < valid.length; i++) {
      ctx.lineTo(xAt(i), yAt(valid[i]));
    }
    ctx.lineTo(xAt(valid.length - 1), plotY + plotH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.strokeStyle = props.color;
  ctx.lineWidth = 1.65;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < valid.length; i++) {
    const px = xAt(i);
    const py = yAt(valid[i]);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(xAt(valid.length - 1) - 1, yAt(valid[valid.length - 1]), 2.3, 0, Math.PI * 2);
  ctx.fill();

  if (props.sessionTrackingCue) {
    const liveY = yAt(valid[valid.length - 1]);
    ctx.strokeStyle = props.color;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(plotX, Math.round(liveY) + 0.5);
    ctx.lineTo(plotX + plotW, Math.round(liveY) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    ctx.font = font('micro', 12);
    const cueW = Math.min(plotW - 8, Math.ceil(ctx.measureText(props.sessionTrackingCue).width) + 12);
    const cueX = plotX + Math.round((plotW - cueW) * 0.5);
    const cueY = plotY + Math.max(3, Math.round((plotH - 16) * 0.5));
    ctx.fillStyle = 'rgba(2, 10, 6, 0.88)';
    ctx.fillRect(cueX, cueY, cueW, 16);
    ctx.strokeStyle = props.color;
    ctx.globalAlpha = 0.55;
    ctx.strokeRect(cueX + 0.5, cueY + 0.5, cueW - 1, 15);
    ctx.globalAlpha = 1;
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, props.sessionTrackingCue, cueX + cueW * 0.5, cueY + 8.5, cueW - 8);
  }
  ctx.restore();

  // Plot frame border
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(plotX + 0.5, plotY + 0.5, plotW - 1, plotH - 1);

  // Right-axis threshold labels (anti-collision spaced!)
  if (hasRefLabels && props.refLines) {
    const sortedRefs = [...props.refLines]
      .filter((r) => Boolean(r.label))
      .map((r) => ({ ...r, py: yAt(r.val) }))
      .sort((a, b) => a.py - b.py);
    let lastY = -Infinity;
    ctx.font = font('micro', 12);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const rl of sortedRefs) {
      let drawY = Math.max(plotY + 6, Math.min(plotY + plotH - 6, rl.py));
      if (drawY - lastY < 13) drawY = Math.min(plotY + plotH - 5, lastY + 13);
      if (drawY - lastY < 11) continue;
      lastY = drawY;
      ctx.fillStyle = rl.color;
      drawEllipsizedText(ctx, rl.label, plotX + plotW + 3, drawY, Math.max(24, rightPad - 4));
    }
  }

  ctx.restore();
}

// =============================================================================
// 7. SIGNED NET-FLOW MINI HISTOGRAM (TAB 3: 90D COLD STORAGE NET FLOWS)
// =============================================================================

export interface SignedHistogramProps {
  values: readonly number[];
  labelLeft?: string;
  labelRight?: string;
  positiveColor?: string;
  negativeColor?: string;
}

export function drawSignedHistogram(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: SignedHistogramProps
): void {
  const posCol = props.positiveColor ?? THEME.TEXT_PRIMARY;
  const negCol = props.negativeColor ?? THEME.ALERT_RED_TEXT;

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const hasHdr = Boolean(props.labelLeft || props.labelRight);
  const topH = hasHdr ? 16 : 4;
  if (hasHdr) {
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    if (props.labelLeft) {
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, props.labelLeft, rect.x + 5, rect.y + 8, rect.width * 0.60);
    }
    if (props.labelRight) {
      ctx.textAlign = 'right';
      ctx.fillStyle = THEME.TEXT_BRIGHT;
      drawEllipsizedText(ctx, props.labelRight, rect.x + rect.width - 5, rect.y + 8, rect.width * 0.42);
    }
  }

  const valid = props.values.filter((v) => Number.isFinite(v));
  const plotX = rect.x + 4;
  const plotY = rect.y + topH;
  const plotW = Math.max(24, rect.width - 8);
  const plotH = Math.max(18, rect.height - topH - 4);

  if (valid.length < 2) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING FLOWS...', plotX + plotW * 0.5, plotY + plotH * 0.5);
    ctx.restore();
    return;
  }

  // Downsample cleanly to crisp vertical bars (~36 bars max so each bar is readable)
  const targetBars = Math.min(valid.length, Math.max(12, Math.floor(plotW / 5)));
  const sampled: number[] = [];
  if (valid.length <= targetBars) {
    sampled.push(...valid);
  } else {
    for (let i = 0; i < targetBars; i++) {
      const idx = Math.min(valid.length - 1, Math.round((i / (targetBars - 1)) * (valid.length - 1)));
      sampled.push(valid[idx]);
    }
  }

  let maxAbs = 1;
  for (const v of sampled) {
    if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  }
  const yMin = -maxAbs * 1.08;
  const yMax = maxAbs * 1.08;
  const yAt = (v: number) => plotY + plotH * (1 - (v - yMin) / (yMax - yMin));
  const zeroY = yAt(0);

  // Subtle top green / bottom red background strata
  ctx.fillStyle = 'rgba(68, 255, 119, 0.05)';
  ctx.fillRect(plotX, plotY, plotW, Math.max(0, zeroY - plotY));
  ctx.fillStyle = 'rgba(255, 68, 56, 0.05)';
  ctx.fillRect(plotX, zeroY, plotW, Math.max(0, plotY + plotH - zeroY));

  const step = plotW / sampled.length;
  const bw = Math.max(1.5, step - 1.4);
  for (let i = 0; i < sampled.length; i++) {
    const v = sampled[i];
    const bx = plotX + i * step + 0.5;
    const by = yAt(v);
    const top = Math.min(zeroY, by);
    const h = Math.max(1.5, Math.abs(by - zeroY));
    ctx.fillStyle = v >= 0 ? posCol : negCol;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(bx, top, bw, h);
  }
  ctx.globalAlpha = 1;

  // Crisp zero datum
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX, Math.round(zeroY) + 0.5);
  ctx.lineTo(plotX + plotW, Math.round(zeroY) + 0.5);
  ctx.stroke();

  ctx.restore();
}

// =============================================================================
// 8. LIVE 30D DERIBIT VOLATILITY SMILE OSCILLOSCOPE (TAB 2B: 25Δ PUT-CALL SKEW)
// =============================================================================

export interface VolSmileChartProps {
  call10dIv: number | null;
  call25dIv: number | null;
  atmIv: number | null;
  put25dIv: number | null;
  put10dIv: number | null;
  skew25d: number | null;
  timeSec: number;
}

export function drawVolSmileChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: VolSmileChartProps
): void {
  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const skew = safeNum(props.skew25d, 0);
  const atmBase = safeNum(props.atmIv, 52);
  // Synthesize smooth fallback smile only if live wing IVs are temporarily unavailable during boot
  const rawPts: Array<{ label: string; iv: number | null; isKey?: boolean }> = [
    {
      label: '10ΔC',
      iv: props.call10dIv ?? (props.atmIv !== null ? Math.max(15, atmBase - skew * 0.7 + 4.5) : null),
    },
    {
      label: '25ΔC',
      iv: props.call25dIv ?? (props.atmIv !== null ? Math.max(15, atmBase - skew * 0.45 + 1.2) : null),
      isKey: true,
    },
    {
      label: 'ATM',
      iv: props.atmIv,
      isKey: true,
    },
    {
      label: '25ΔP',
      iv: props.put25dIv ?? (props.atmIv !== null ? Math.max(15, atmBase + skew * 0.55 + 1.2) : null),
      isKey: true,
    },
    {
      label: '10ΔP',
      iv: props.put10dIv ?? (props.atmIv !== null ? Math.max(15, atmBase + skew * 0.95 + 5.0) : null),
    },
  ];

  const valid = rawPts.filter((p): p is { label: string; iv: number; isKey?: boolean } => p.iv !== null && Number.isFinite(p.iv));
  if (valid.length < 3) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING DERIBIT 30D SMILE...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return;
  }

  const skewCol = skew >= 8 ? THEME.ALERT_RED_TEXT : skew >= 3 ? THEME.ACCENT_AMBER_HI : skew <= -4 ? THEME.ACCENT_CYAN : THEME.TEXT_PRIMARY;

  // Top live callout strip: 25ΔC vs 25ΔP -> SKEW +XX.Xv
  const topH = 18;
  const botH = 16;
  const rightPad = 38;
  const leftPad = 8;
  const plotX = rect.x + leftPad;
  const plotY = rect.y + topH;
  const plotW = Math.max(60, rect.width - leftPad - rightPad);
  const plotH = Math.max(36, rect.height - topH - botH);

  const c25 = rawPts[1].iv;
  const p25 = rawPts[3].iv;
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  const wingsTxt =
    c25 !== null && p25 !== null
      ? `25ΔC ${c25.toFixed(0)}% · 25ΔP ${p25.toFixed(0)}%`
      : '30D VOLATILITY SMILE';
  drawEllipsizedText(ctx, wingsTxt, plotX, rect.y + 9, rect.width * 0.58);

  ctx.textAlign = 'right';
  ctx.fillStyle = skewCol;
  const skewTxt = props.skew25d !== null ? `SKEW ${skew >= 0 ? '+' : ''}${skew.toFixed(1)}v` : 'SKEW --';
  drawEllipsizedText(ctx, skewTxt, rect.x + rect.width - 6, rect.y + 9, rect.width * 0.42);

  // Y bounds
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of valid) {
    if (p.iv < lo) lo = p.iv;
    if (p.iv > hi) hi = p.iv;
  }
  const span = Math.max(8, hi - lo);
  const yMin = Math.max(5, lo - span * 0.22);
  const yMax = hi + span * 0.26;

  const xAtIdx = (idx: number) => plotX + (idx / (rawPts.length - 1)) * plotW;
  const yAt = (iv: number) => plotY + plotH * (1 - (iv - yMin) / Math.max(1e-4, yMax - yMin));

  // Right Y-axis IV% ticks
  const yTicks = generateLinearTicks(yMin, yMax, 3);
  let lastTickY = Infinity;
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  for (const tv of yTicks) {
    const py = yAt(tv);
    if (py < plotY + 5 || py > plotY + plotH - 5 || Math.abs(py - lastTickY) < 16) continue;
    lastTickY = py;
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotX, Math.round(py) + 0.5);
    ctx.lineTo(plotX + plotW, Math.round(py) + 0.5);
    ctx.stroke();
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText(`${Math.round(tv)}%`, plotX + plotW + 4, py);
  }

  // Build valid plotted coordinates
  const coords: Array<{ idx: number; x: number; y: number; iv: number; label: string; isKey?: boolean }> = [];
  rawPts.forEach((p, idx) => {
    if (p.iv !== null && Number.isFinite(p.iv)) {
      coords.push({ idx, x: xAtIdx(idx), y: yAt(p.iv), iv: p.iv, label: p.label, isKey: p.isKey });
    }
  });

  // Dashed horizontal ATM symmetry hairline + translucent asymmetry fill under higher wing!
  const atmPt = coords.find((c) => c.label === 'ATM');
  if (atmPt) {
    const atmY = atmPt.y;
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotX, plotY, plotW, plotH);
    ctx.clip();

    // Shade Put wing vs ATM (right half) and Call wing vs ATM (left half)
    const rightCoords = coords.filter((c) => c.idx >= 2);
    const leftCoords = coords.filter((c) => c.idx <= 2);

    if (rightCoords.length >= 2) {
      ctx.fillStyle = skew >= 0 ? 'rgba(255, 118, 56, 0.22)' : 'rgba(68, 255, 119, 0.12)';
      ctx.beginPath();
      ctx.moveTo(rightCoords[0].x, atmY);
      for (const c of rightCoords) ctx.lineTo(c.x, c.y);
      ctx.lineTo(rightCoords[rightCoords.length - 1].x, atmY);
      ctx.closePath();
      ctx.fill();
    }
    if (leftCoords.length >= 2) {
      ctx.fillStyle = skew < 0 ? 'rgba(76, 238, 255, 0.22)' : 'rgba(76, 238, 255, 0.10)';
      ctx.beginPath();
      ctx.moveTo(leftCoords[0].x, atmY);
      for (const c of leftCoords) ctx.lineTo(c.x, c.y);
      ctx.lineTo(leftCoords[leftCoords.length - 1].x, atmY);
      ctx.closePath();
      ctx.fill();
    }

    // Dashed ATM horizontal symmetry hairline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(plotX, Math.round(atmY) + 0.5);
    ctx.lineTo(plotX + plotW, Math.round(atmY) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical ATM centerline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(Math.round(atmPt.x) + 0.5, plotY);
    ctx.lineTo(Math.round(atmPt.x) + 0.5, plotY + plotH);
    ctx.stroke();

    // Glowing curve halo + crisp trace
    ctx.strokeStyle = skewCol;
    ctx.globalAlpha = 0.30;
    ctx.lineWidth = 4.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = '#E8FFF0';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.stroke();

    // Wing bias cue inside plot corner
    ctx.font = font('micro', 12);
    ctx.textAlign = skew >= 0 ? 'right' : 'left';
    ctx.fillStyle = skewCol;
    const biasTag = skew >= 6 ? 'PUT FEAR ▲' : skew <= -3 ? '▲ CALL FOMO' : 'SYMMETRIC';
    ctx.fillText(biasTag, skew >= 0 ? plotX + plotW - 4 : plotX + 4, plotY + 10);

    ctx.restore();
  }

  // Nodes + X-axis delta labels
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 4.5);
  for (const c of coords) {
    const nodeCol = c.idx > 2 ? THEME.ACCENT_AMBER_HI : c.idx < 2 ? THEME.ACCENT_CYAN : '#FFFFFF';
    ctx.fillStyle = nodeCol;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.isKey ? 3.8 + pulse * 0.7 : 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#020805';
    ctx.beginPath();
    ctx.arc(c.x, c.y, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // X-axis strike delta ticks
    ctx.font = font('micro', 12);
    ctx.textAlign = c.idx === 0 ? 'left' : c.idx === rawPts.length - 1 ? 'right' : 'center';
    ctx.fillStyle = c.isKey ? THEME.TEXT_BRIGHT : THEME.TEXT_MUTED;
    ctx.fillText(c.label, c.x, plotY + plotH + 9);
  }

  ctx.strokeStyle = 'rgba(28, 92, 49, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(plotX + 0.5, plotY + 0.5, plotW - 1, plotH - 1);
  ctx.restore();
}

// =============================================================================
// 9. LIVE MULTI-EXPIRY DERIBIT IV TERM STRUCTURE CURVE (TAB 2B: 7D -> 90D)
// =============================================================================

export interface IvTermCurvePoint {
  tenorDays: number;
  label: string;
  ivPct: number;
}

export interface IvTermCurveChartProps {
  curve: readonly IvTermCurvePoint[];
  iv7d: number | null;
  iv30d: number | null;
  spreadPct: number | null;
  timeSec: number;
}

export function drawIvTermCurveChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: IvTermCurveChartProps
): void {
  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  // Use live curve or fall back to 7D/30D anchor points if fewer than 2 points arrived
  const pts: IvTermCurvePoint[] =
    props.curve.length >= 2
      ? [...props.curve]
      : props.iv7d !== null && props.iv30d !== null
        ? [
            { tenorDays: 7, label: '7D', ivPct: props.iv7d },
            { tenorDays: 30, label: '30D', ivPct: props.iv30d },
          ]
        : [];

  if (pts.length < 2) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING DERIBIT IV CURVE...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return;
  }

  const spread = props.spreadPct ?? (props.iv7d !== null && props.iv30d !== null ? props.iv7d - props.iv30d : pts[0].ivPct - pts[pts.length - 1].ivPct);
  const isBackward = spread > 0.5;
  const slopeCol = isBackward ? THEME.ACCENT_CYAN : THEME.TEXT_PRIMARY;

  const topH = 18;
  const botH = 16;
  const rightPad = 38;
  const leftPad = 8;
  const plotX = rect.x + leftPad;
  const plotY = rect.y + topH;
  const plotW = Math.max(60, rect.width - leftPad - rightPad);
  const plotH = Math.max(36, rect.height - topH - botH);

  // Header summary strip (adaptive compact text at 1024x720 so left/right NEVER touch!)
  const compactHdr = rect.width < 325;
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  const hdrRight = isBackward
    ? compactHdr
      ? `▼ ${spread >= 0 ? '+' : ''}${spread.toFixed(1)}v`
      : `▼ BACKWARD ${spread >= 0 ? '+' : ''}${spread.toFixed(1)}v`
    : compactHdr
      ? `▲ ${spread.toFixed(1)}v`
      : `▲ CONTANGO ${spread.toFixed(1)}v`;
  const rightW = Math.min(Math.floor(rect.width * 0.45), Math.ceil(ctx.measureText(hdrRight).width) + 6);
  const leftMaxW = Math.max(60, rect.width - rightW - leftPad - 10);

  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  const hdrLeft =
    props.iv7d !== null && props.iv30d !== null
      ? compactHdr
        ? `7D ${props.iv7d.toFixed(1)}% / 30D ${props.iv30d.toFixed(1)}%`
        : `7D ${props.iv7d.toFixed(1)}% vs 30D ${props.iv30d.toFixed(1)}%`
      : 'IV TERM STRUCTURE';
  drawEllipsizedText(ctx, hdrLeft, plotX, rect.y + 9, leftMaxW);

  ctx.textAlign = 'right';
  ctx.fillStyle = slopeCol;
  drawEllipsizedText(ctx, hdrRight, rect.x + rect.width - 6, rect.y + 9, rightW);

  // Bounds
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) {
    if (p.ivPct < lo) lo = p.ivPct;
    if (p.ivPct > hi) hi = p.ivPct;
  }
  const span = Math.max(6, hi - lo);
  const yMin = Math.max(5, lo - span * 0.22);
  const yMax = hi + span * 0.25;

  const xAtIdx = (i: number) => plotX + (i / Math.max(1, pts.length - 1)) * plotW;
  const yAt = (iv: number) => plotY + plotH * (1 - (iv - yMin) / Math.max(1e-4, yMax - yMin));

  // Right Y-axis ticks
  const yTicks = generateLinearTicks(yMin, yMax, 3);
  let lastY = Infinity;
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  for (const tv of yTicks) {
    const py = yAt(tv);
    if (py < plotY + 5 || py > plotY + plotH - 5 || Math.abs(py - lastY) < 16) continue;
    lastY = py;
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotX, Math.round(py) + 0.5);
    ctx.lineTo(plotX + plotW, Math.round(py) + 0.5);
    ctx.stroke();
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText(`${Math.round(tv)}%`, plotX + plotW + 4, py);
  }

  // Highlighted 7D -> 30D slope wedge!
  const idx7 = pts.findIndex((p) => p.tenorDays === 7);
  const idx30 = pts.findIndex((p) => p.tenorDays === 30);
  const wStart = idx7 >= 0 ? idx7 : 0;
  const wEnd = idx30 > wStart ? idx30 : Math.min(pts.length - 1, wStart + 1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotX, plotY, plotW, plotH);
  ctx.clip();

  // Translucent wedge fill between 7D & 30D tenors
  ctx.fillStyle = isBackward ? 'rgba(76, 238, 255, 0.22)' : 'rgba(68, 255, 119, 0.16)';
  ctx.beginPath();
  ctx.moveTo(xAtIdx(wStart), plotY + plotH);
  for (let i = wStart; i <= wEnd; i++) {
    ctx.lineTo(xAtIdx(i), yAt(pts[i].ivPct));
  }
  ctx.lineTo(xAtIdx(wEnd), plotY + plotH);
  ctx.closePath();
  ctx.fill();

  // Dashed horizontal reference line from 30D anchor back to 7D to visually accentuate inversion/contango!
  const y30 = yAt(pts[wEnd].ivPct);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.40)';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(plotX, Math.round(y30) + 0.5);
  ctx.lineTo(plotX + plotW, Math.round(y30) + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Outer phosphor glow + crisp curve
  ctx.strokeStyle = slopeCol;
  ctx.globalAlpha = 0.30;
  ctx.lineWidth = 4.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xAtIdx(i), yAt(p.ivPct)) : ctx.lineTo(xAtIdx(i), yAt(p.ivPct))));
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xAtIdx(i), yAt(p.ivPct)) : ctx.lineTo(xAtIdx(i), yAt(p.ivPct))));
  ctx.stroke();

  // Inline slope callout inside plot
  ctx.font = font('micro', 12);
  ctx.textAlign = 'right';
  ctx.fillStyle = isBackward ? THEME.ACCENT_CYAN : THEME.TEXT_PRIMARY;
  ctx.fillText(isBackward ? 'INVERTED · FLUSH' : 'NORMAL CONTANGO', plotX + plotW - 4, plotY + 10);

  ctx.restore();

  // Tenor nodes + X-axis labels
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 4.5);
  pts.forEach((p, i) => {
    const px = xAtIdx(i);
    const py = yAt(p.ivPct);
    const isAnchor = i === wStart || i === wEnd;
    ctx.fillStyle = isAnchor ? slopeCol : THEME.ACCENT_AMBER_HI;
    ctx.beginPath();
    ctx.arc(px, py, isAnchor ? 4.0 + pulse * 0.8 : 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#020805';
    ctx.beginPath();
    ctx.arc(px, py, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = font('micro', 12);
    ctx.textAlign = i === 0 ? 'left' : i === pts.length - 1 ? 'right' : 'center';
    ctx.fillStyle = isAnchor ? THEME.TEXT_BRIGHT : THEME.TEXT_MUTED;
    ctx.fillText(p.label, px, plotY + plotH + 9);
  });

  ctx.strokeStyle = 'rgba(28, 92, 49, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(plotX + 0.5, plotY + 0.5, plotW - 1, plotH - 1);
  ctx.restore();
}
