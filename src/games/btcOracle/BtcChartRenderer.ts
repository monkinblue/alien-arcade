import {
  drawEllipsizedText,
  font,
  SEMIOTIC_ICONS,
  THEME,
} from '../../render/chrome';
import type { ViewportRect } from '../../types';
import {
  clamp01,
  formatFeeRate,
  formatPct,
  formatUsd,
  formatUsdCompact,
  getFearGreedColor,
  getRiskColor,
  safeNum,
} from './BtcDialPrimitives';
import {
  BTC_HALVINGS,
  type BtcChartOverlays,
  type BtcChartScale,
  type BtcLowerOscillator,
  type BtcTimeframe,
  type CycleEpochSeries,
  type CycleSimState,
  type DailyBtcPoint,
  type DcaBacktestResult,
  type FearGreedPoint,
  type HashratePoint,
  type RecommendedFees,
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
    // Tighter range (e.g. 30D log chart) — fall back to clean linear-spaced ticks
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
    ticks.push(v);
  }
  return ticks;
}

// =============================================================================
// 1. MAIN BTC PRICE & OVERLAY CHART (LOG/LIN, RAINBOW, BMSB, PI CYCLE, CROSSHAIR)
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
    if (props.overlays.logBands && candles.length >= 180) {
      // Include outer rainbow envelope on multi-month/multi-year views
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

  // Precompute live tip price flag Y so right-axis grid labels within 16px yield cleanly to the live flag!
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

  // 2. Vertical Time Grid & Bottom X-Axis Labels (deduplicated & spaced so adjacent ticks NEVER repeat!)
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

  // Downsample stride for huge ALL series so rendering stays razor-fast 60fps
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
      // Binary search nearest candle index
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

      // Top beacon pill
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

      // 20W SMA stroke (green-bright) & 21W EMA stroke (amber)
      drawSeriesLine(ctx, candles, validIdx, xAt, yAt, (c) => c.bmsb20wSma, '#6BFF95', 1.4);
      drawSeriesLine(ctx, candles, validIdx, xAt, yAt, (c) => c.bmsb21wEma, THEME.ACCENT_AMBER, 1.4);
    }
  }

  // 6. 200D SMA, 200W SMA Floor, and Pi Cycle Top Overlays
  if (props.overlays.sma200d) {
    drawSeriesLine(ctx, candles, sampleIndices, xAt, yAt, (c) => c.sma200d, THEME.ACCENT_CYAN, 1.4);
  }
  if (props.overlays.sma200w) {
    drawSeriesLine(ctx, candles, sampleIndices, xAt, yAt, (c) => c.sma200w, THEME.ACCENT_AMBER_HI, 1.9);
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

    // Dashed phosphor crosshairs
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

    // Glowing bullseye dot
    ctx.fillStyle = getRiskColor(pt.riskScore);
    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(hx, hy, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Measure tooltip rows in active font (automatically widens cleanly in 1979 CRT typography!)
    const rows: Array<[string, string, string]> = [
      ['FAIR VAL', formatUsd(pt.logFairValue, 0), THEME.TEXT_BRIGHT],
      [
        'BMSB 20W',
        pt.bmsb20wSma ? formatUsd(pt.bmsb20wSma, 0) : '--',
        THEME.ACCENT_AMBER_HI,
      ],
      [
        'MAYER/PUELL',
        `${pt.mayerMultiple ? pt.mayerMultiple.toFixed(2) : '--'} / ${pt.puellMultiple ? pt.puellMultiple.toFixed(2) : '--'}`,
        THEME.ACCENT_CYAN,
      ],
    ];

    ctx.font = font('micro', 12);
    const headerW =
      ctx.measureText(pt.dateStr).width + ctx.measureText(`RISK ${pt.riskScore.toFixed(3)}`).width + 18;
    let maxRowW = headerW;
    for (const [k, v] of rows) {
      const rw = ctx.measureText(k).width + ctx.measureText(v).width + 18;
      if (rw > maxRowW) maxRowW = rw;
    }

    const tipW = Math.min(plotRect.width - 12, Math.max(212, Math.ceil(maxRowW + 18)));
    const tipH = 108;
    const preferRight = hx + 16 + tipW <= plotRect.x + plotRect.width - 4;
    const bx = preferRight ? hx + 14 : Math.max(plotRect.x + 4, hx - tipW - 14);
    const by = Math.max(
      plotRect.y + 6,
      Math.min(plotRect.y + plotRect.height - tipH - 6, hy - tipH * 0.5)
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
    ctx.font = font('display', 16);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(formatUsd(ptPrice, ptPrice >= 100 ? 0 : 2), bx + 9, by + 34);

    ctx.font = font('micro', 12);
    for (let r = 0; r < rows.length; r++) {
      const ry = by + 56 + r * 18;
      const keyW = ctx.measureText(rows[r][0]).width;
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.fillText(rows[r][0], bx + 9, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = rows[r][2];
      drawEllipsizedText(ctx, rows[r][1], bx + tipW - 9, ry, Math.max(40, tipW - 24 - keyW));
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
// 2. SYNCHRONIZED LOWER OSCILLATOR CHART (RISK / MAYER / PUELL / FNG / VOL)
// =============================================================================

export interface LowerOscillatorProps {
  candles: readonly DailyBtcPoint[];
  mode: BtcLowerOscillator;
  hoveredIndex: number | null;
  fngFallback?: readonly FearGreedPoint[];
  padding?: ChartPlotPadding;
}

export function drawLowerOscillatorChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: LowerOscillatorProps
): void {
  const pad = props.padding ?? {
    left: MAIN_CHART_PADDING.left,
    right: MAIN_CHART_PADDING.right,
    top: 10,
    bottom: 10,
  };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(26, rect.height - pad.top - pad.bottom),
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
  let refLines: Array<{ val: number; label: string; color: string }> = [];
  let extract: (c: DailyBtcPoint) => number | null;
  let fmtVal: (v: number) => string;

  if (props.mode === 'RISK') {
    minV = 0;
    maxV = 1;
    refLines = [
      { val: 0.2, label: '0.20', color: 'rgba(76, 238, 255, 0.45)' },
      { val: 0.5, label: '0.50', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 0.75, label: '0.75', color: 'rgba(255, 98, 71, 0.45)' },
    ];
    extract = (c) => c.riskScore;
    fmtVal = (v) => v.toFixed(2);
  } else if (props.mode === 'MAYER') {
    minV = 0.4;
    maxV = 3.0;
    refLines = [
      { val: 0.8, label: '0.8x', color: 'rgba(76, 238, 255, 0.45)' },
      { val: 1.0, label: '1.0x', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 2.4, label: '2.4x', color: 'rgba(255, 98, 71, 0.48)' },
    ];
    extract = (c) => c.mayerMultiple;
    fmtVal = (v) => `${v.toFixed(2)}x`;
  } else if (props.mode === 'PUELL') {
    minV = 0.2;
    maxV = 4.2;
    refLines = [
      { val: 0.5, label: '0.5', color: 'rgba(76, 238, 255, 0.48)' },
      { val: 1.0, label: '1.0', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 3.5, label: '3.5', color: 'rgba(255, 98, 71, 0.48)' },
    ];
    extract = (c) => c.puellMultiple;
    fmtVal = (v) => v.toFixed(2);
  } else if (props.mode === 'FNG') {
    minV = 0;
    maxV = 100;
    refLines = [
      { val: 25, label: '25', color: 'rgba(76, 238, 255, 0.45)' },
      { val: 50, label: '50', color: 'rgba(68, 255, 119, 0.32)' },
      { val: 75, label: '75', color: 'rgba(255, 98, 71, 0.45)' },
    ];
    extract = (c) => c.fngValue;
    fmtVal = (v) => `${Math.round(v)}`;
  } else {
    minV = 10;
    maxV = 120;
    refLines = [
      { val: 40, label: '40%', color: 'rgba(68, 255, 119, 0.35)' },
      { val: 80, label: '80%', color: 'rgba(255, 176, 0, 0.48)' },
    ];
    extract = (c) => c.vol30d;
    fmtVal = (v) => `${Math.round(v)}%`;
  }

  const xAt = (idx: number) => plotRect.x + (idx / Math.max(1, n - 1)) * plotRect.width;
  const yAt = (v: number) => {
    const clamped = Math.max(minV, Math.min(maxV, v));
    const t = (clamped - minV) / Math.max(1e-6, maxV - minV);
    return plotRect.y + plotRect.height * (1 - t);
  };

  // Risk mode subtle background bands
  if (props.mode === 'RISK') {
    const bands: Array<[number, number, string]> = [
      [0, 0.2, 'rgba(76, 238, 255, 0.08)'],
      [0.2, 0.5, 'rgba(68, 255, 119, 0.05)'],
      [0.5, 0.75, 'rgba(255, 176, 0, 0.07)'],
      [0.75, 1.0, 'rgba(255, 80, 56, 0.09)'],
    ];
    for (const [lo, hi, fill] of bands) {
      const y1 = yAt(hi);
      const y2 = yAt(lo);
      ctx.fillStyle = fill;
      ctx.fillRect(plotRect.x, y1, plotRect.width, y2 - y1);
    }
  }

  // Reference lines & right-axis tick labels
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const rl of refLines) {
    const ry = Math.round(yAt(rl.val)) + 0.5;
    ctx.strokeStyle = rl.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(plotRect.x, ry);
    ctx.lineTo(plotRect.x + plotRect.width, ry);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText(rl.label, plotRect.x + plotRect.width + 5, ry);
  }

  // Plot oscillator curve
  const stride = Math.max(1, Math.floor(n / Math.max(220, Math.round(plotRect.width * 0.9))));
  const strokeCol =
    props.mode === 'RISK'
      ? THEME.ACCENT_AMBER_HI
      : props.mode === 'MAYER'
        ? THEME.ACCENT_CYAN
        : props.mode === 'PUELL'
          ? THEME.TEXT_PRIMARY
          : props.mode === 'FNG'
            ? THEME.ACCENT_AMBER
            : '#A6FFCC';

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  let hasAnyPoint = false;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.7;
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

  // If FNG selected and history slice had no aligned fngValue, render fngFallback directly
  if (!hasAnyPoint && props.mode === 'FNG' && props.fngFallback && props.fngFallback.length >= 2) {
    const arr = props.fngFallback;
    ctx.strokeStyle = THEME.ACCENT_AMBER;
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
      ctx.fillStyle = props.mode === 'RISK' ? getRiskColor(hv) : props.mode === 'FNG' ? getFearGreedColor(hv) : strokeCol;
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
    const badgeCol =
      props.mode === 'RISK'
        ? getRiskColor(lastValidVal)
        : props.mode === 'FNG'
          ? getFearGreedColor(lastValidVal)
          : strokeCol;
    const tag = `${props.mode}: ${fmtVal(lastValidVal)}`;
    ctx.font = font('micro', 12);
    const tw = Math.ceil(ctx.measureText(tag).width) + 10;
    ctx.fillStyle = 'rgba(3, 12, 7, 0.88)';
    ctx.fillRect(plotRect.x + 4, plotRect.y + 3, tw, 17);
    ctx.fillStyle = badgeCol;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, plotRect.x + 9, plotRect.y + 12);
  }

  ctx.restore();
}

// =============================================================================
// 3. CYCLE EPOCH ROI COMPARATOR (Halving Day 0 -> Day 1460, Log Multiples)
// =============================================================================

export interface CycleRoiChartProps {
  epochs: readonly CycleEpochSeries[];
  cursor: { x: number; y: number } | null;
  hoverEnabled: boolean;
  timeSec: number;
}

const EPOCH_COLORS: Record<number, string> = {
  1: '#4CEEFF', // Epoch 1 (2012) Cyan
  2: '#52B872', // Epoch 2 (2016) Muted Green
  3: '#FFB000', // Epoch 3 (2020) Amber
  4: '#E6FFEC', // Epoch 4 (2024 Current) Bright Phosphor
};

export function drawCycleRoiChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: CycleRoiChartProps
): void {
  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  if (props.epochs.length === 0) {
    ctx.font = font('data', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('COMPUTING HALVING EPOCHS...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return;
  }

  // Build adaptive legend items so ALL 4 epochs (including live H4!) ALWAYS render cleanly!
  ctx.font = font('micro', 12);
  const availLegW = rect.width - 16;
  const fullLabels = props.epochs.map((ep) => ({
    ep,
    txt: `${ep.shortLabel} (${ep.isCurrent ? ep.currentRoi.toFixed(2) : ep.peakRoi.toFixed(1)}x)`,
  }));
  const compactLabels = props.epochs.map((ep) => ({
    ep,
    txt: `H${ep.epoch} ${ep.isCurrent ? ep.currentRoi.toFixed(2) : ep.peakRoi >= 10 ? Math.round(ep.peakRoi) : ep.peakRoi.toFixed(1)}x`,
  }));

  const measureRow = (items: ReadonlyArray<{ txt: string }>): number =>
    items.reduce((acc, it) => acc + Math.ceil(ctx.measureText(it.txt).width) + 22, 0);

  const chosenItems = measureRow(fullLabels) <= availLegW ? fullLabels : compactLabels;
  const needsTwoRows = measureRow(chosenItems) > availLegW;

  const pad = { left: 10, right: 54, top: needsTwoRows ? 38 : 24, bottom: 22 };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(40, rect.height - pad.top - pad.bottom),
  };

  const maxDay = 1460;
  let maxRoi = 8;
  let minRoi = 0.7;
  for (const ep of props.epochs) {
    for (const pt of ep.points) {
      if (pt.roiMultiplier > maxRoi) maxRoi = pt.roiMultiplier;
      if (pt.roiMultiplier > 0.1 && pt.roiMultiplier < minRoi) minRoi = pt.roiMultiplier;
    }
  }
  const logMin = Math.log10(Math.max(0.3, minRoi * 0.85));
  const logMax = Math.log10(Math.min(180, maxRoi * 1.25));

  const xAt = (day: number) => plotRect.x + (Math.min(maxDay, Math.max(0, day)) / maxDay) * plotRect.width;
  const yAt = (roi: number) => {
    const t = (Math.log10(Math.max(0.2, roi)) - logMin) / Math.max(1e-6, logMax - logMin);
    return plotRect.y + plotRect.height * (1 - t);
  };

  // Y-axis multiplier ticks
  const yTicks = [0.5, 1, 2, 5, 10, 20, 50, 100];
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let lastY = Infinity;
  for (const m of yTicks) {
    const py = yAt(m);
    if (py < plotRect.y + 4 || py > plotRect.y + plotRect.height - 4) continue;
    if (Math.abs(py - lastY) < 18) continue;
    lastY = py;

    ctx.strokeStyle = m === 1 ? 'rgba(255, 176, 0, 0.38)' : 'rgba(28, 92, 49, 0.25)';
    ctx.lineWidth = m === 1 ? 1.2 : 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, Math.round(py) + 0.5);
    ctx.lineTo(plotRect.x + plotRect.width, Math.round(py) + 0.5);
    ctx.stroke();

    ctx.fillStyle = m === 1 ? THEME.ACCENT_AMBER_HI : THEME.TEXT_MUTED;
    ctx.fillText(`${m}x`, plotRect.x + plotRect.width + 5, py);
  }

  // X-axis days since halving ticks
  const xTicks = [0, 365, 730, 1095, 1460];
  ctx.textAlign = 'center';
  for (const d of xTicks) {
    const px = xAt(d);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(px) + 0.5, plotRect.y);
    ctx.lineTo(Math.round(px) + 0.5, plotRect.y + plotRect.height);
    ctx.stroke();
    ctx.fillStyle = THEME.TEXT_MUTED;
    const tx = Math.max(plotRect.x + 18, Math.min(plotRect.x + plotRect.width - 18, px));
    ctx.fillText(`D+${d}`, tx, plotRect.y + plotRect.height + 12);
  }

  // Top Legend Pills (1 row if fits, clean 2 rows when ultra-narrow — NEVER drops H3/H4!)
  let legX = plotRect.x;
  let legY = rect.y + 11;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = font('micro', 12);
  for (const item of chosenItems) {
    const ep = item.ep;
    const col = EPOCH_COLORS[ep.epoch] ?? THEME.TEXT_PRIMARY;
    const tw = Math.ceil(ctx.measureText(item.txt).width);
    if (needsTwoRows && legX > plotRect.x && legX + tw + 16 > rect.x + rect.width - 4) {
      legX = plotRect.x;
      legY += 16;
    }
    ctx.fillStyle = col;
    ctx.fillRect(legX, legY - 3, 7, 6);
    ctx.fillStyle = ep.isCurrent ? '#FFFFFF' : col;
    ctx.fillText(item.txt, legX + 10, legY);
    legX += tw + 18;
  }

  // Plot curves clipped to plotRect
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 5.2);
  for (const ep of props.epochs) {
    if (ep.points.length < 2) continue;
    const col = EPOCH_COLORS[ep.epoch] ?? THEME.TEXT_PRIMARY;
    const stride = Math.max(1, Math.floor(ep.points.length / 240));

    if (ep.isCurrent) {
      ctx.strokeStyle = 'rgba(68, 255, 119, 0.38)';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      for (let i = 0; i < ep.points.length; i += stride) {
        const pt = ep.points[i];
        const px = xAt(pt.daysSinceHalving);
        const py = yAt(pt.roiMultiplier);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      const last = ep.points[ep.points.length - 1];
      ctx.lineTo(xAt(last.daysSinceHalving), yAt(last.roiMultiplier));
      ctx.stroke();
    }

    ctx.strokeStyle = col;
    ctx.lineWidth = ep.isCurrent ? 2.2 : 1.3;
    ctx.globalAlpha = ep.isCurrent ? 1 : 0.78;
    ctx.beginPath();
    for (let i = 0; i < ep.points.length; i += stride) {
      const pt = ep.points[i];
      const px = xAt(pt.daysSinceHalving);
      const py = yAt(pt.roiMultiplier);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    const last = ep.points[ep.points.length - 1];
    ctx.lineTo(xAt(last.daysSinceHalving), yAt(last.roiMultiplier));
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Pulsing beacon on current Epoch 4 live tip
    if (ep.isCurrent) {
      const tx = xAt(last.daysSinceHalving);
      const ty = yAt(last.roiMultiplier);
      ctx.fillStyle = `rgba(68, 255, 119, ${(0.25 + pulse * 0.35).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(tx, ty, 5 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(tx, ty, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  // Interactive Day Crosshair Tooltip
  if (
    props.hoverEnabled &&
    props.cursor &&
    props.cursor.x >= plotRect.x &&
    props.cursor.x <= plotRect.x + plotRect.width &&
    props.cursor.y >= plotRect.y &&
    props.cursor.y <= plotRect.y + plotRect.height
  ) {
    const day = Math.round(((props.cursor.x - plotRect.x) / plotRect.width) * maxDay);
    const hx = xAt(day);
    ctx.strokeStyle = 'rgba(158, 247, 184, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, plotRect.y);
    ctx.lineTo(hx, plotRect.y + plotRect.height);
    ctx.stroke();
    ctx.setLineDash([]);

    const tipW = 148;
    const tipH = 22 + props.epochs.length * 16;
    const bx = hx + 12 + tipW <= plotRect.x + plotRect.width ? hx + 10 : Math.max(plotRect.x + 4, hx - tipW - 10);
    const by = plotRect.y + 6;
    ctx.fillStyle = 'rgba(3, 12, 7, 0.95)';
    ctx.fillRect(bx, by, tipW, tipH);
    ctx.strokeStyle = THEME.ACCENT_AMBER;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx + 0.5, by + 0.5, tipW - 1, tipH - 1);

    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.ACCENT_AMBER_HI;
    ctx.textAlign = 'left';
    ctx.fillText(`HALVING DAY +${day}`, bx + 7, by + 11);

    props.epochs.forEach((ep, idx) => {
      const col = EPOCH_COLORS[ep.epoch] ?? THEME.TEXT_PRIMARY;
      const near = ep.points.find((p) => p.daysSinceHalving >= day);
      const valStr = near ? `${near.roiMultiplier.toFixed(2)}x` : '--';
      const ry = by + 27 + idx * 16;
      ctx.textAlign = 'left';
      ctx.fillStyle = col;
      ctx.fillText(ep.shortLabel, bx + 7, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = ep.isCurrent ? '#FFFFFF' : THEME.TEXT_BRIGHT;
      ctx.fillText(valStr, bx + tipW - 7, ry);
    });
  }

  ctx.restore();
}

// =============================================================================
// 4. RISK-BAND DCA BACKTESTER EQUITY CURVE CHART
// =============================================================================

export function drawDcaEquityChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  result: DcaBacktestResult
): void {
  const pad = { left: 6, right: 54, top: 20, bottom: 18 };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(32, rect.height - pad.top - pad.bottom),
  };

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const curve = result.curve;
  if (curve.length < 2) {
    ctx.restore();
    return;
  }

  let maxUsd = 100;
  for (const pt of curve) {
    maxUsd = Math.max(maxUsd, pt.dynamicUsd, pt.flatDcaUsd, pt.lumpSumUsd);
  }
  const yMax = maxUsd * 1.08;
  const xAt = (i: number) => plotRect.x + (i / (curve.length - 1)) * plotRect.width;
  const yAt = (v: number) => plotRect.y + plotRect.height * (1 - clamp01(v / Math.max(1, yMax)));

  // Legend top strip
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let lx = plotRect.x + 2;
  const legItems: Array<[string, string]> = [
    ['RISK DCA', THEME.TEXT_PRIMARY],
    ['FLAT DCA', THEME.ACCENT_AMBER],
    ['LUMP SUM', THEME.ACCENT_CYAN],
  ];
  for (const [label, col] of legItems) {
    const tw = Math.ceil(ctx.measureText(label).width);
    if (lx + tw + 16 > rect.x + rect.width - 4) break;
    ctx.fillStyle = col;
    ctx.fillRect(lx, rect.y + 7, 8, 5);
    ctx.fillText(label, lx + 11, rect.y + 10);
    lx += tw + 18;
  }

  // Horizontal guide lines
  const ticks = generateLinearTicks(0, yMax, 3);
  ctx.textAlign = 'left';
  for (const v of ticks) {
    const py = yAt(v);
    if (py < plotRect.y + 4 || py > plotRect.y + plotRect.height - 4) continue;
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, py);
    ctx.lineTo(plotRect.x + plotRect.width, py);
    ctx.stroke();
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText(formatUsdCompact(v), plotRect.x + plotRect.width + 4, py);
  }

  const drawCurve = (getter: (p: typeof curve[number]) => number, col: string, lw: number, dash?: number[]) => {
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    for (let i = 0; i < curve.length; i++) {
      const px = xAt(i);
      const py = yAt(getter(curve[i]));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  };

  drawCurve((p) => p.lumpSumUsd, THEME.ACCENT_CYAN, 1.2, [3, 3]);
  drawCurve((p) => p.flatDcaUsd, THEME.ACCENT_AMBER, 1.5, [5, 3]);
  drawCurve((p) => p.dynamicUsd, THEME.TEXT_PRIMARY, 2.2);

  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.textAlign = 'left';
  ctx.fillText(result.startDateStr, plotRect.x + 2, rect.y + rect.height - 7);
  ctx.textAlign = 'right';
  ctx.fillText(result.endDateStr, plotRect.x + plotRect.width - 2, rect.y + rect.height - 7);

  ctx.restore();
}

// =============================================================================
// 5. HASHRATE & HASH RIBBONS VECTOR TREND CHART
// =============================================================================

export function drawHashrateChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  history: readonly HashratePoint[]
): void {
  const pad = { left: 8, right: 56, top: 14, bottom: 18 };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(30, rect.height - pad.top - pad.bottom),
  };

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  if (history.length < 2) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING HASHRATE...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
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

  // Grid + right ticks
  const ticks = generateLinearTicks(yMin, yMax, 4);
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const t of ticks) {
    const py = yAt(t);
    if (py < plotRect.y + 4 || py > plotRect.y + plotRect.height - 4) continue;
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, py);
    ctx.lineTo(plotRect.x + plotRect.width, py);
    ctx.stroke();
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText(`${Math.round(t)} EH`, plotRect.x + plotRect.width + 4, py);
  }

  // Raw daily hashrate fill + trace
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

  ctx.strokeStyle = 'rgba(76, 238, 255, 0.72)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let i = 0; i < history.length; i++) {
    const px = xAt(i);
    const py = yAt(history[i].hashrateEh);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // 30D SMA (phosphor green) & 60D SMA (amber) Hash Ribbons
  const plotSma = (getter: (p: HashratePoint) => number | null, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.6;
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

  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.textAlign = 'left';
  ctx.fillText(history[0].dateStr, plotRect.x + 2, rect.y + rect.height - 7);
  ctx.textAlign = 'right';
  ctx.fillText(history[history.length - 1].dateStr, plotRect.x + plotRect.width - 2, rect.y + rect.height - 7);

  ctx.restore();
}

// =============================================================================
// 6. FEE MARKET PRIORITY LADDER HISTOGRAM
// =============================================================================

export function drawFeeHistogramChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  fees: RecommendedFees
): void {
  const tiers: Array<{ label: string; value: number; color: string }> = [
    { label: 'FAST', value: safeNum(fees.fastest, 0.1), color: THEME.ALERT_RED_TEXT },
    { label: '30M', value: safeNum(fees.halfHour, 0.1), color: THEME.ACCENT_AMBER },
    { label: '60M', value: safeNum(fees.hour, 0.1), color: THEME.ACCENT_AMBER_HI },
    { label: 'ECON', value: safeNum(fees.economy, 0.1), color: THEME.TEXT_PRIMARY },
    { label: 'MIN', value: safeNum(fees.minimum, 0.1), color: THEME.ACCENT_CYAN },
  ];

  const maxFee = Math.max(2, ...tiers.map((t) => t.value));
  const padX = 6;
  const topPad = 18;
  const botPad = 20;
  const barAreaH = Math.max(24, rect.height - topPad - botPad);
  const gap = 8;
  const barW = Math.max(18, (rect.width - padX * 2 - gap * (tiers.length - 1)) / tiers.length);

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  tiers.forEach((tier, i) => {
    const bx = rect.x + padX + i * (barW + gap);
    const ratio = clamp01(Math.sqrt(Math.max(0.05, tier.value) / maxFee)); // mild sqrt compression so sub-1 fees remain clearly visible
    const bh = Math.max(7, Math.round(ratio * barAreaH));
    const by = rect.y + topPad + (barAreaH - bh);

    // Recessed column track
    ctx.fillStyle = 'rgba(12, 32, 20, 0.36)';
    ctx.fillRect(bx, rect.y + topPad, barW, barAreaH);

    // Glowing phosphor column fill
    ctx.fillStyle = tier.color;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(bx, by, barW, bh);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = tier.color;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(bx + 0.5, by + 0.5, barW - 1, bh - 1);

    // Bright top cap
    ctx.fillStyle = tier.color;
    ctx.fillRect(bx, by, barW, 3);

    // Value label above bar (formats fractional sub-10 sat/vB cleanly to 1 decimal!)
    ctx.font = font('data', 12);
    ctx.fillStyle = tier.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, formatFeeRate(tier.value), bx + barW * 0.5, by - 9, barW + 10);

    // Tier label below bar
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    drawEllipsizedText(ctx, tier.label, bx + barW * 0.5, rect.y + rect.height - 9, barW + 4);
  });

  ctx.restore();
}

// =============================================================================
// 7. CYCLE PILOT SIMULATOR SCOPE CHART (STATION 5 PLAYABLE FLIGHT SCOPE)
// =============================================================================

export function drawCyclePilotScopeChart(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  sim: CycleSimState,
  timeSec: number
): void {
  const pad = { left: 10, right: 64, top: 14, bottom: 22 };
  const plotRect: ViewportRect = {
    x: rect.x + pad.left,
    y: rect.y + pad.top,
    width: Math.max(40, rect.width - pad.left - pad.right),
    height: Math.max(40, rect.height - pad.top - pad.bottom),
  };

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const candles = sim.candles;
  if (candles.length < 2) {
    ctx.font = font('data', 13);
    ctx.fillStyle = THEME.ACCENT_AMBER;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LOADING HISTORICAL FLIGHT TAPE...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return;
  }

  const endIdx = Math.max(1, Math.min(candles.length - 1, sim.currentIndex));
  // Show a sliding window of up to 320 candles (or full flown trail if < 320) so action stays crisp!
  const windowLen = Math.min(candles.length, Math.max(160, endIdx + 24));
  const startIdx = Math.max(0, endIdx - windowLen + 24);
  const visibleEnd = Math.min(candles.length - 1, startIdx + windowLen - 1);
  const spanCount = Math.max(2, visibleEnd - startIdx + 1);

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    rawMin = Math.min(rawMin, c.low > 0 ? c.low : c.close);
    rawMax = Math.max(rawMax, c.high > 0 ? c.high : c.close);
    if (c.bmsb20wSma && c.bmsb20wSma > 0) {
      rawMin = Math.min(rawMin, c.bmsb20wSma);
      rawMax = Math.max(rawMax, c.bmsb20wSma);
    }
  }
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMin <= 0) {
    rawMin = 1000;
    rawMax = 100000;
  }
  const logMin = Math.log10(rawMin * 0.80);
  const logMax = Math.log10(rawMax * 1.24);

  const xAt = (idx: number) =>
    plotRect.x + ((idx - startIdx) / Math.max(1, spanCount - 1)) * plotRect.width;
  const yAt = (price: number) => {
    const t = (Math.log10(Math.max(0.01, price)) - logMin) / Math.max(1e-6, logMax - logMin);
    return plotRect.y + plotRect.height * (1 - t);
  };

  const curCandle = candles[endIdx];
  const probeY = yAt(curCandle.close);
  const flagY = Math.max(plotRect.y + 10, Math.min(plotRect.y + plotRect.height - 10, probeY));

  // Price grid (skip right-axis text label within 16px of live probe price flag)
  const ticks = generateLogTicks(rawMin * 0.80, rawMax * 1.24);
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let lastY = Infinity;
  for (const v of ticks) {
    const py = yAt(v);
    if (py < plotRect.y + 6 || py > plotRect.y + plotRect.height - 6) continue;
    if (Math.abs(py - lastY) < 22) continue;
    lastY = py;
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRect.x, Math.round(py) + 0.5);
    ctx.lineTo(plotRect.x + plotRect.width, Math.round(py) + 0.5);
    ctx.stroke();
    if (Math.abs(py - flagY) >= 16) {
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.fillText(formatAxisPrice(v), plotRect.x + plotRect.width + 5, py);
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotRect.x, plotRect.y, plotRect.width, plotRect.height);
  ctx.clip();

  // Subtle Cowen Fair Value + outer floor/ceiling envelope up to currentIndex
  const drawBand = (bandIdx: number, col: string, dash?: number[]) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    for (let i = startIdx; i <= endIdx; i++) {
      const px = xAt(i);
      const py = yAt(candles[i].logBandValues[bandIdx]);
      if (i === startIdx) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  };
  drawBand(1, 'rgba(76, 238, 255, 0.35)', [3, 4]);
  drawBand(3, 'rgba(68, 255, 119, 0.40)', [5, 4]);
  drawBand(5, 'rgba(255, 176, 0, 0.42)', [3, 4]);

  // BMSB Ribbon up to endIdx
  ctx.fillStyle = 'rgba(255, 176, 0, 0.18)';
  ctx.beginPath();
  let bmsbStarted = false;
  const bmsbPts: number[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (c.bmsb20wSma && c.bmsb21wEma && c.bmsb20wSma > 0 && c.bmsb21wEma > 0) {
      bmsbPts.push(i);
      const px = xAt(i);
      const py = yAt(Math.max(c.bmsb20wSma, c.bmsb21wEma));
      if (!bmsbStarted) {
        ctx.moveTo(px, py);
        bmsbStarted = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
  }
  for (let k = bmsbPts.length - 1; k >= 0; k--) {
    const i = bmsbPts[k];
    const c = candles[i];
    ctx.lineTo(xAt(i), yAt(Math.min(c.bmsb20wSma!, c.bmsb21wEma!)));
  }
  if (bmsbStarted) {
    ctx.closePath();
    ctx.fill();
  }

  // Price flight trace colored dynamically by risk zone!
  for (let i = startIdx + 1; i <= endIdx; i++) {
    const c0 = candles[i - 1];
    const c1 = candles[i];
    ctx.strokeStyle = getRiskColor(c1.riskScore);
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(xAt(i - 1), yAt(c0.close));
    ctx.lineTo(xAt(i), yAt(c1.close));
    ctx.stroke();
  }

  // Pilot allocation throttle event markers on chart
  for (const tr of sim.trades) {
    if (tr.dayIndex < startIdx || tr.dayIndex > endIdx) continue;
    const tx = xAt(tr.dayIndex);
    const ty = yAt(tr.price);
    const up = tr.toAllocPct > tr.fromAllocPct;
    ctx.fillStyle = up ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER;
    ctx.beginPath();
    if (up) {
      ctx.moveTo(tx, ty + 6);
      ctx.lineTo(tx - 5, ty + 14);
      ctx.lineTo(tx + 5, ty + 14);
    } else {
      ctx.moveTo(tx, ty - 6);
      ctx.lineTo(tx - 5, ty - 14);
      ctx.lineTo(tx + 5, ty - 14);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Leading Nostromo Telemetry Probe Ship Icon at live frontier candle!
  const probeX = xAt(endIdx);
  const allocFrac = sim.targetAllocPct / 100;
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 9.0);

  // Thruster exhaust cone proportional to BTC exposure (0% = dormant cyan, 100% = full amber/green!)
  if (allocFrac > 0.01) {
    const flameLen = 10 + allocFrac * 22 + pulse * 6;
    ctx.fillStyle = allocFrac >= 0.75 ? 'rgba(255, 176, 0, 0.55)' : 'rgba(68, 255, 119, 0.45)';
    ctx.beginPath();
    ctx.moveTo(probeX - 7, probeY - 3.5);
    ctx.lineTo(probeX - 7 - flameLen, probeY);
    ctx.lineTo(probeX - 7, probeY + 3.5);
    ctx.closePath();
    ctx.fill();
  }

  // Vertical radar scan frontier line
  ctx.strokeStyle = 'rgba(76, 238, 255, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(probeX, plotRect.y);
  ctx.lineTo(probeX, plotRect.y + plotRect.height);
  ctx.stroke();
  ctx.setLineDash([]);

  // Wireframe Nostromo Probe Delta Hull
  ctx.fillStyle = '#06150C';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(probeX + 11, probeY);
  ctx.lineTo(probeX - 7, probeY - 6.5);
  ctx.lineTo(probeX - 4, probeY);
  ctx.lineTo(probeX - 7, probeY + 6.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Probe exposure readout pill right above ship
  const shipTag = `${sim.targetAllocPct}% BTC · ${curCandle.dateStr}`;
  ctx.font = font('micro', 12);
  const stw = Math.ceil(ctx.measureText(shipTag).width) + 12;
  const stx = Math.max(plotRect.x + 6, Math.min(plotRect.x + plotRect.width - stw - 6, probeX - stw * 0.5));
  const sty = Math.max(plotRect.y + 6, probeY - 28);
  ctx.fillStyle = 'rgba(4, 14, 9, 0.92)';
  ctx.fillRect(stx, sty, stw, 18);
  ctx.strokeStyle = getRiskColor(curCandle.riskScore);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(stx + 0.5, sty + 0.5, stw - 1, 17);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(shipTag, stx + stw * 0.5, sty + 9.5);

  ctx.restore(); // end clip

  // Progress bar along bottom of scope
  const progress = endIdx / Math.max(1, candles.length - 1);
  ctx.fillStyle = 'rgba(8, 22, 13, 0.92)';
  ctx.fillRect(plotRect.x, plotRect.y + plotRect.height + 5, plotRect.width, 10);
  ctx.fillStyle = THEME.ACCENT_AMBER;
  ctx.fillRect(plotRect.x + 1, plotRect.y + plotRect.height + 6, Math.round((plotRect.width - 2) * progress), 8);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotRect.x + 0.5, plotRect.y + 0.5, plotRect.width - 1, plotRect.height - 1);

  // Live price flag on right axis
  const flagX = plotRect.x + plotRect.width + 1;
  const flagW = Math.max(54, pad.right - 3);
  ctx.fillStyle = 'rgba(46, 26, 4, 0.96)';
  ctx.fillRect(flagX, flagY - 10, flagW, 20);
  ctx.strokeStyle = THEME.ACCENT_AMBER;
  ctx.lineWidth = 1.3;
  ctx.strokeRect(flagX + 0.5, flagY - 9.5, flagW - 1, 19);
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.ACCENT_AMBER_HI;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, formatAxisPrice(curCandle.close), flagX + flagW * 0.5, flagY + 0.5, flagW - 4);

  // Top-left live flight HUD overlay (Pilot ROI vs HODL)
  const hudStr = `${SEMIOTIC_ICONS.DIAMOND} PILOT ${formatPct(sim.pilotRoiPct, 1)}  |  HODL ${formatPct(sim.hodlRoiPct, 1)}  |  ALPHA ${formatPct(sim.alphaVsHodlPct, 1)}`;
  ctx.font = font('micro', 12);
  const hw = Math.min(plotRect.width - 16, Math.ceil(ctx.measureText(hudStr).width) + 16);
  ctx.fillStyle = 'rgba(3, 12, 7, 0.90)';
  ctx.fillRect(plotRect.x + 6, plotRect.y + 6, hw, 20);
  ctx.strokeStyle = sim.alphaVsHodlPct >= 0 ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER;
  ctx.lineWidth = 1.1;
  ctx.strokeRect(plotRect.x + 6.5, plotRect.y + 6.5, hw - 1, 19);
  ctx.fillStyle = sim.alphaVsHodlPct >= 0 ? THEME.TEXT_BRIGHT : THEME.ACCENT_AMBER_HI;
  ctx.textAlign = 'left';
  drawEllipsizedText(ctx, hudStr, plotRect.x + 12, plotRect.y + 16.5, hw - 12);

  ctx.restore();
}
