import {
  drawChromeButton,
  drawCornerBrackets,
  drawEllipsizedText,
  font,
  SEMIOTIC_ICONS,
  THEME,
  type ChromeButtonHitbox,
} from '../../render/chrome';
import type { ViewportRect } from '../../types';

// =============================================================================
// FORMATTING & RISK COLOR HELPERS (NaN/Infinity Safe)
// =============================================================================

export function safeNum(value: number | null | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function formatUsd(price: number | null | undefined, decimals?: number): string {
  const v = safeNum(price, NaN);
  if (!Number.isFinite(v) || v <= 0) return '--';
  const abs = Math.abs(v);
  const dec =
    decimals !== undefined ? decimals : abs >= 1000 ? 0 : abs >= 10 ? 2 : abs >= 1 ? 2 : 4;
  return (
    '$' +
    v.toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    })
  );
}

export function formatUsdCompact(value: number | null | undefined): string {
  const v = safeNum(value, NaN);
  if (!Number.isFinite(v) || v <= 0) return '--';
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 100e9 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 100e6 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(abs >= 100e3 ? 0 : 1)}K`;
  return `${sign}$${abs.toFixed(abs >= 10 ? 0 : 2)}`;
}

export function formatPct(
  value: number | null | undefined,
  decimals = 1,
  showPlus = true
): string {
  const v = safeNum(value, NaN);
  if (!Number.isFinite(v)) return '--';
  const prefix = showPlus && v > 0 ? '+' : '';
  return `${prefix}${v.toFixed(decimals)}%`;
}

export function formatBtcAmount(value: number | null | undefined): string {
  const v = safeNum(value, NaN);
  if (!Number.isFinite(v)) return '--';
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(2)}M BTC`;
  if (Math.abs(v) >= 1e3) return `${Math.round(v).toLocaleString('en-US')} BTC`;
  return `${v.toFixed(2)} BTC`;
}

export function formatSatsPerDollar(price: number | null | undefined): string {
  const p = safeNum(price, NaN);
  if (!Number.isFinite(p) || p <= 0) return '--';
  const sats = Math.round(1e8 / p);
  return `${sats.toLocaleString('en-US')} SATS`;
}

export function formatFeeRate(satVb: number | null | undefined): string {
  const v = safeNum(satVb, NaN);
  if (!Number.isFinite(v) || v <= 0) return '0.1';
  if (v < 10) {
    const rounded1 = Math.round(v * 10) / 10;
    return Number.isInteger(rounded1) ? `${rounded1}` : rounded1.toFixed(1);
  }
  return `${Math.round(v)}`;
}

export function getRiskColor(risk: number): string {
  const r = clamp01(risk);
  if (r < 0.2) return THEME.ACCENT_CYAN;
  if (r < 0.5) return THEME.TEXT_PRIMARY;
  if (r < 0.75) return THEME.ACCENT_AMBER;
  return THEME.ALERT_RED_TEXT;
}

export function getRiskBandLabel(risk: number): string {
  const r = clamp01(risk);
  if (r < 0.2) return 'DEEP VALUE';
  if (r < 0.35) return 'ACCUMULATE';
  if (r < 0.5) return 'EQUILIBRIUM';
  if (r < 0.65) return 'EXPANSION';
  if (r < 0.8) return 'HEATING';
  return 'EUPHORIA';
}

export function getFearGreedColor(val: number): string {
  const v = safeNum(val, 50);
  if (v <= 25) return THEME.ACCENT_CYAN;
  if (v <= 45) return THEME.TEXT_PRIMARY;
  if (v <= 60) return THEME.TEXT_BRIGHT;
  if (v <= 78) return THEME.ACCENT_AMBER;
  return THEME.ALERT_RED_TEXT;
}

// =============================================================================
// 1. NOSTROMO BACKLIT PANEL FRAME (with CAD grid micro-texture & status LED)
// =============================================================================

export type PanelLedTone = 'live' | 'sync' | 'cached' | 'amber' | 'red' | 'cyan';

export interface NostromoPanelOptions {
  title: string;
  subtitle?: string;
  badgeText?: string;
  badgeTone?: PanelLedTone;
  accentColor?: string;
  showGrid?: boolean;
  headerHeight?: number;
  timeSec?: number;
  elevated?: boolean;
}

export interface NostromoPanelInnerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function drawNostromoPanelFrame(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  opts: NostromoPanelOptions
): NostromoPanelInnerRect {
  const headerH = opts.headerHeight ?? 26;
  const accent = opts.accentColor ?? THEME.BORDER_SUBTLE;
  const timeSec = opts.timeSec ?? 0;

  ctx.save();

  // Panel dark CRT glass background
  ctx.fillStyle = opts.elevated ? THEME.BG_PANEL_ELEVATED : THEME.BG_PANEL;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  // Subtle Nostromo CAD micro-grid texture inside body
  if (opts.showGrid !== false && rect.width > 80 && rect.height > 60) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x + 1, rect.y + headerH, rect.width - 2, Math.max(0, rect.height - headerH - 1));
    ctx.clip();
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.14)';
    ctx.lineWidth = 1;
    const step = 28;
    ctx.beginPath();
    for (let gx = rect.x + step; gx < rect.x + rect.width; gx += step) {
      ctx.moveTo(gx + 0.5, rect.y + headerH);
      ctx.lineTo(gx + 0.5, rect.y + rect.height);
    }
    for (let gy = rect.y + headerH + step; gy < rect.y + rect.height; gy += step) {
      ctx.moveTo(rect.x, gy + 0.5);
      ctx.lineTo(rect.x + rect.width, gy + 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Outer recessed perimeter border + crisp corner brackets
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
  drawCornerBrackets(ctx, rect.x, rect.y, rect.width, rect.height, 10, accent, 1.8);

  // Recessed header band
  ctx.fillStyle = 'rgba(9, 25, 15, 0.84)';
  ctx.fillRect(rect.x + 1, rect.y + 1, Math.max(0, rect.width - 2), headerH - 1);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rect.x + 1, rect.y + headerH - 0.5);
  ctx.lineTo(rect.x + rect.width - 1, rect.y + headerH - 0.5);
  ctx.stroke();

  // Header left accent tick
  ctx.fillStyle = accent === THEME.BORDER_SUBTLE ? THEME.TEXT_PRIMARY : accent;
  ctx.fillRect(rect.x + 4, rect.y + 5, 3, headerH - 10);

  const midY = rect.y + headerH * 0.5 + 0.5;
  let rightReserved = 8;

  // Optional right status LED badge
  if (opts.badgeText) {
    const tone = opts.badgeTone ?? 'live';
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * 5.0);
    const badgePalette: Record<
      PanelLedTone,
      { text: string; dot: string; bg: string; border: string }
    > = {
      live: {
        text: THEME.TEXT_BRIGHT,
        dot: THEME.TEXT_PRIMARY,
        bg: 'rgba(10, 34, 18, 0.92)',
        border: 'rgba(68, 255, 119, 0.65)',
      },
      sync: {
        text: THEME.ACCENT_AMBER_HI,
        dot: THEME.ACCENT_AMBER,
        bg: 'rgba(44, 24, 4, 0.92)',
        border: 'rgba(255, 176, 0, 0.65)',
      },
      cached: {
        text: THEME.TEXT_SECONDARY,
        dot: THEME.TEXT_MUTED,
        bg: 'rgba(10, 22, 15, 0.92)',
        border: THEME.BORDER_SUBTLE,
      },
      amber: {
        text: THEME.ACCENT_AMBER_HI,
        dot: THEME.ACCENT_AMBER,
        bg: 'rgba(46, 26, 4, 0.92)',
        border: THEME.ACCENT_AMBER,
      },
      red: {
        text: THEME.ALERT_RED_TEXT,
        dot: THEME.ALERT_RED_STROKE,
        bg: THEME.ALERT_RED_BG,
        border: THEME.ALERT_RED_STROKE,
      },
      cyan: {
        text: THEME.ACCENT_CYAN,
        dot: THEME.ACCENT_CYAN,
        bg: THEME.ACCENT_CYAN_BG,
        border: THEME.ACCENT_CYAN,
      },
    };
    const bp = badgePalette[tone];
    ctx.font = font('micro', 12);
    const tw = Math.ceil(ctx.measureText(opts.badgeText).width);
    const pillW = Math.min(Math.floor(rect.width * 0.5), tw + 14);
    const pillH = Math.max(16, headerH - 8);
    const px = rect.x + rect.width - 6 - pillW;
    const py = rect.y + Math.round((headerH - pillH) * 0.5);

    ctx.fillStyle = bp.bg;
    ctx.fillRect(px, py, pillW, pillH);
    ctx.strokeStyle = bp.border;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(px + 0.5, py + 0.5, pillW - 1, pillH - 1);

    if (tone === 'live' || tone === 'sync') {
      ctx.globalAlpha = 0.72 + pulse * 0.28;
    }
    ctx.fillStyle = bp.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, opts.badgeText, px + pillW * 0.5, midY, pillW - 8);
    ctx.globalAlpha = 1;
    rightReserved = pillW + 14;
  }

  // Title + optional subtitle
  const titleX = rect.x + 12;
  const maxTitleW = Math.max(40, rect.width - 14 - rightReserved);
  ctx.font = font('head', 13);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const usedW = drawEllipsizedText(ctx, opts.title, titleX, midY, maxTitleW);

  if (opts.subtitle && maxTitleW - usedW > 64) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    drawEllipsizedText(
      ctx,
      `// ${opts.subtitle}`,
      titleX + usedW + 7,
      midY,
      maxTitleW - usedW - 9
    );
  }

  ctx.restore();

  const pad = 8;
  return {
    x: rect.x + pad,
    y: rect.y + headerH + 6,
    width: Math.max(20, rect.width - pad * 2),
    height: Math.max(20, rect.height - headerH - 12),
  };
}

// =============================================================================
// 2. MASTER COWEN RISK DIAL (0.000 - 1.000, 240° Segmented Phosphor Arc)
// =============================================================================

export interface CowenRiskDialProps {
  risk: number; // 0..1
  bandLabel?: string;
  delta7d?: number | null;
  subLabel?: string;
  timeSec: number;
}

export function drawCowenRiskDial(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: CowenRiskDialProps
): void {
  const risk = clamp01(props.risk);
  const color = getRiskColor(risk);
  const band = props.bandLabel || getRiskBandLabel(risk);
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 4.2);

  const cx = rect.x + rect.width * 0.5;
  const compact = rect.height < 155 || rect.width < 190;
  const outerR = Math.max(36, Math.min(rect.width * 0.43, rect.height * (compact ? 0.50 : 0.48)));
  const cy = rect.y + Math.min(rect.height * 0.56, outerR + (compact ? 14 : 20));
  const arcW = Math.max(7, Math.round(outerR * 0.17));

  // 240° sweep: starts at 150° (bottom-left) and sweeps clockwise to 390° (bottom-right)
  const startDeg = 150;
  const sweepDeg = 240;
  const startRad = (startDeg * Math.PI) / 180;
  const sweepRad = (sweepDeg * Math.PI) / 180;
  const endRad = startRad + sweepRad;
  const needleRad = startRad + risk * sweepRad;

  ctx.save();

  // Recessed instrument dial face
  ctx.fillStyle = '#020905';
  ctx.beginPath();
  ctx.arc(cx, cy, outerR + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Subtle concentric CAD rings inside gauge face
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR - arcW - 6, startRad, endRad);
  ctx.stroke();

  // 40 glowing segmented phosphor arc blocks across the 4 Cowen risk zones
  const segments = 40;
  const segGapRad = 0.018;
  const segStep = sweepRad / segments;
  const arcR = outerR - arcW * 0.5 - 2;

  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const tMid = (i + 0.5) / segments;
    const a0 = startRad + i * segStep + segGapRad * 0.5;
    const a1 = startRad + (i + 1) * segStep - segGapRad * 0.5;
    const segColor = getRiskColor(tMid);
    const isLit = t0 <= risk + 0.005;

    ctx.beginPath();
    ctx.arc(cx, cy, arcR, a0, a1);
    ctx.lineWidth = arcW;
    ctx.lineCap = 'butt';
    if (isLit) {
      ctx.strokeStyle = segColor;
      ctx.globalAlpha = 0.72 + (tMid / Math.max(0.08, risk)) * 0.28;
    } else {
      ctx.strokeStyle = segColor;
      ctx.globalAlpha = 0.14;
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Phosphor trail sweep behind active needle
  const trailSpan = Math.min(risk * sweepRad, 0.42);
  if (trailSpan > 0.02) {
    const trailSteps = 8;
    for (let s = 0; s < trailSteps; s++) {
      const f0 = s / trailSteps;
      const f1 = (s + 1) / trailSteps;
      const ta0 = needleRad - trailSpan * (1 - f0);
      const ta1 = needleRad - trailSpan * (1 - f1);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - arcW - 10, ta0, ta1);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.05 + f1 * 0.28;
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Precision vernier tick marks & major scale numerals (0.0 .. 1.0)
  // On compact dials (outerR < 88), omit bottom 0.0 / 1.0 inner numerals so they never touch the center readout!
  const tickR0 = outerR - arcW - 4;
  for (let i = 0; i <= 20; i++) {
    const frac = i / 20;
    const a = startRad + frac * sweepRad;
    const major = i % 4 === 0;
    const len = major ? 7 : 3.5;
    ctx.strokeStyle = major ? THEME.TEXT_BRIGHT : THEME.TEXT_MUTED;
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * tickR0, cy + Math.sin(a) * tickR0);
    ctx.lineTo(cx + Math.cos(a) * (tickR0 - len), cy + Math.sin(a) * (tickR0 - len));
    ctx.stroke();

    const isBottomEnd = i === 0 || i === 20;
    const showNumeral = major && outerR >= 66 && (!isBottomEnd || outerR >= 88);
    if (showNumeral) {
      const labelR = tickR0 - (outerR >= 88 ? 15 : 13);
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frac.toFixed(1), cx + Math.cos(a) * labelR, cy + Math.sin(a) * labelR);
    }
  }

  // Illuminated vector needle + glowing phosphor tip
  const tipR = outerR - 2;
  const tailR = Math.max(8, outerR * 0.18);
  const cosN = Math.cos(needleRad);
  const sinN = Math.sin(needleRad);
  const perpX = -sinN;
  const perpY = cosN;

  // Soft outer needle glow
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.35 + pulse * 0.15;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(cx - cosN * tailR, cy - sinN * tailR);
  ctx.lineTo(cx + cosN * tipR, cy + sinN * tipR);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Crisp core needle polygon
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx + cosN * tipR, cy + sinN * tipR);
  ctx.lineTo(cx + perpX * 2.8, cy + perpY * 2.8);
  ctx.lineTo(cx - cosN * tailR, cy - sinN * tailR);
  ctx.lineTo(cx - perpX * 2.8, cy - perpY * 2.8);
  ctx.closePath();
  ctx.fill();

  // Center pivot cap
  ctx.fillStyle = '#06150C';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(5, outerR * 0.1), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Central Digital Risk Readout (scaled proportionally to outerR for crisp 1024x720 + 1979 fit)
  const readoutY = cy + outerR * 0.32;
  const readoutFontPx = Math.round(Math.max(16, Math.min(25, outerR * 0.29)));
  ctx.font = font('display', readoutFontPx);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(risk.toFixed(3), cx, readoutY);

  // Risk Band Pill below readout
  const pillW = Math.min(rect.width - 12, Math.max(106, outerR * 1.45));
  const pillH = 20;
  const pillX = Math.round(cx - pillW * 0.5);
  const pillY = Math.min(
    rect.y + rect.height - pillH - 2,
    Math.round(readoutY + Math.max(15, readoutFontPx * 0.8))
  );

  ctx.fillStyle = 'rgba(4, 14, 9, 0.94)';
  ctx.fillRect(pillX, pillY, pillW, pillH);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.strokeRect(pillX + 0.5, pillY + 0.5, pillW - 1, pillH - 1);

  ctx.font = font('micro', 12);
  ctx.fillStyle = color;
  drawEllipsizedText(ctx, band, cx, pillY + pillH * 0.5 + 0.5, pillW - 8);

  // Optional 7D Delta or Subtitle at top of dial opening
  const deltaText =
    props.delta7d !== undefined && props.delta7d !== null && Number.isFinite(props.delta7d)
      ? `7D ${props.delta7d >= 0 ? '+' : ''}${props.delta7d.toFixed(3)}`
      : props.subLabel;
  if (deltaText && !compact && pillY + pillH + 13 <= rect.y + rect.height) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    drawEllipsizedText(ctx, deltaText, cx, pillY + pillH + 9, rect.width - 10);
  }

  ctx.restore();
}

// =============================================================================
// 3. BMSB ARTIFICIAL HORIZON (20W SMA / 21W EMA Attitude Indicator)
// =============================================================================

export interface BmsbHorizonProps {
  spotPrice: number;
  sma20w: number | null;
  ema21w: number | null;
  pctAboveBand: number; // + above, 0 inside, - below
  regime: 'ABOVE' | 'TESTING' | 'BELOW';
  timeSec: number;
}

export function drawBmsbHorizon(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: BmsbHorizonProps
): void {
  const sma = safeNum(props.sma20w, 0);
  const ema = safeNum(props.ema21w, 0);
  const bandHi = Math.max(sma, ema);
  const bandLo = Math.min(sma, ema);
  const bandMid = bandHi > 0 && bandLo > 0 ? (bandHi + bandLo) * 0.5 : safeNum(props.spotPrice, 1);
  const pct = safeNum(props.pctAboveBand, 0);

  const regimeColor =
    props.regime === 'ABOVE'
      ? THEME.TEXT_PRIMARY
      : props.regime === 'TESTING'
        ? THEME.ACCENT_AMBER
        : THEME.ALERT_RED_TEXT;

  const compact = rect.height < 120 || rect.width < 220;
  const horizonW = Math.max(96, Math.round(rect.width * (compact ? 0.50 : 0.52)));
  const horizonH = Math.max(66, rect.height - 6);
  const hx = rect.x + 2;
  const hy = rect.y + Math.round((rect.height - horizonH) * 0.5);
  const hCx = hx + horizonW * 0.5;
  const hCy = hy + horizonH * 0.5;

  // Map % offset (-40% .. +40%) to vertical pixel shift of horizon line
  const clampedPct = Math.max(-42, Math.min(42, pct));
  const pxPerPct = (horizonH * 0.36) / 25;
  // When BTC is ABOVE band (+pct), the horizon drops below center reticle (climbing skyward!)
  const horizonOffsetY = clampedPct * pxPerPct;
  const horizonLineY = hCy + horizonOffsetY;

  // Band thickness in pixels (visual corridor between 20W SMA and 21W EMA)
  const bandWidthPct = bandMid > 0 ? ((bandHi - bandLo) / bandMid) * 100 : 2;
  const bandPxH = Math.max(7, Math.min(horizonH * 0.24, bandWidthPct * pxPerPct * 1.4));

  ctx.save();

  // Clip to recessed gyro attitude screen
  ctx.save();
  ctx.beginPath();
  ctx.rect(hx, hy, horizonW, horizonH);
  ctx.clip();

  // Upper sky (Bull zone above BMSB)
  ctx.fillStyle = 'rgba(6, 30, 16, 0.94)';
  ctx.fillRect(hx, hy, horizonW, Math.max(0, horizonLineY - hy));

  // Lower terrain (Bear zone below BMSB)
  ctx.fillStyle = 'rgba(34, 11, 8, 0.92)';
  ctx.fillRect(hx, horizonLineY, horizonW, Math.max(0, hy + horizonH - horizonLineY));

  // Amber BMSB corridor ribbon right across the artificial horizon!
  const bandTop = horizonLineY - bandPxH * 0.5;
  ctx.fillStyle = 'rgba(255, 176, 0, 0.26)';
  ctx.fillRect(hx, bandTop, horizonW, bandPxH);

  // Dashed upper/lower edges of BMSB (20W SMA & 21W EMA lines)
  ctx.strokeStyle = THEME.ACCENT_AMBER;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(hx, bandTop);
  ctx.lineTo(hx + horizonW, bandTop);
  ctx.moveTo(hx, bandTop + bandPxH);
  ctx.lineTo(hx + horizonW, bandTop + bandPxH);
  ctx.stroke();

  // Aerospace pitch ladder rungs (+10%, +20%, +30% green above; -10%, -20%, -30% red chevrons below)
  const rungs = [-30, -20, -10, 10, 20, 30];
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  for (const rPct of rungs) {
    const ry = horizonLineY - rPct * pxPerPct;
    if (ry < hy + 6 || ry > hy + horizonH - 6) continue;
    const isBull = rPct > 0;
    const halfSpan = Math.abs(rPct) === 20 ? horizonW * 0.28 : horizonW * 0.19;
    ctx.strokeStyle = isBull ? 'rgba(68, 255, 119, 0.55)' : 'rgba(255, 98, 71, 0.58)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (isBull) {
      // Solid climb bracket
      ctx.moveTo(hCx - halfSpan, ry + 3);
      ctx.lineTo(hCx - halfSpan, ry);
      ctx.lineTo(hCx - 10, ry);
      ctx.moveTo(hCx + 10, ry);
      ctx.lineTo(hCx + halfSpan, ry);
      ctx.lineTo(hCx + halfSpan, ry + 3);
    } else {
      // Dashed descent chevron
      ctx.setLineDash([4, 3]);
      ctx.moveTo(hCx - halfSpan, ry - 3);
      ctx.lineTo(hCx - halfSpan, ry);
      ctx.lineTo(hCx - 10, ry);
      ctx.moveTo(hCx + 10, ry);
      ctx.lineTo(hCx + halfSpan, ry);
      ctx.lineTo(hCx + halfSpan, ry - 3);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Fixed center Nostromo Spot Price Reticle (`── ◈ ──`)
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 6.0);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(hCx - 24, hCy);
  ctx.lineTo(hCx - 7, hCy);
  ctx.lineTo(hCx - 7, hCy + 4);
  ctx.moveTo(hCx + 24, hCy);
  ctx.lineTo(hCx + 7, hCy);
  ctx.lineTo(hCx + 7, hCy + 4);
  ctx.stroke();

  ctx.fillStyle = pulse > 0.4 ? regimeColor : '#FFFFFF';
  ctx.beginPath();
  ctx.arc(hCx, hCy, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Top-left mini tag inside gyro glass
  ctx.fillStyle = 'rgba(2, 8, 5, 0.78)';
  ctx.fillRect(hx + 3, hy + 3, Math.min(horizonW - 6, 86), 16);
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.ACCENT_AMBER_HI;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, 'BMSB ATT', hx + 6, hy + 11, 80);

  ctx.restore();

  // Gyro housing border
  ctx.strokeStyle = regimeColor;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(hx + 0.5, hy + 0.5, horizonW - 1, horizonH - 1);

  // Right Digital Tapes Stack: Offset %, Regime Badge, 20W SMA, 21W EMA
  const rx = hx + horizonW + 8;
  const rw = Math.max(60, rect.x + rect.width - rx);
  const topY = hy;

  // Big % Offset readout
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = font('display', compact ? 16 : 19);
  ctx.fillStyle = regimeColor;
  drawEllipsizedText(ctx, formatPct(pct, 1, true), rx, topY + 12, rw);

  // Regime pill
  const regText =
    props.regime === 'ABOVE'
      ? `${SEMIOTIC_ICONS.TRIANGLE} ABOVE BAND`
      : props.regime === 'TESTING'
        ? `${SEMIOTIC_ICONS.DIAMOND} TESTING BAND`
        : `▼ BELOW BAND`;
  ctx.font = font('micro', 12);
  ctx.fillStyle = regimeColor;
  drawEllipsizedText(ctx, regText, rx, topY + 30, rw);

  // Digital tapes for 20W SMA and 21W EMA
  const tape1Y = topY + Math.max(42, horizonH - 36);
  const tape2Y = topY + Math.max(60, horizonH - 16);

  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.fillText('20W SMA', rx, tape1Y);
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  drawEllipsizedText(ctx, formatUsd(sma, 0), rx + rw, tape1Y, rw * 0.56);

  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.fillText('21W EMA', rx, tape2Y);
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.ACCENT_AMBER_HI;
  drawEllipsizedText(ctx, formatUsd(ema, 0), rx + rw, tape2Y, rw * 0.56);

  ctx.restore();
}

// =============================================================================
// 4. PRECISION AVIONICS MINI ARC GAUGE (Mayer, Puell, F&G, Vol, STH)
// =============================================================================

export interface AvionicsArcGaugeProps {
  label: string;
  valueText: string;
  subText?: string;
  normalized: number; // 0..1 position along gauge
  accentColor: string;
  zones?: ReadonlyArray<{ from: number; to: number; color: string }>;
  timeSec?: number;
}

export function drawAvionicsArcGauge(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: AvionicsArcGaugeProps
): void {
  const norm = clamp01(props.normalized);
  const cx = rect.x + rect.width * 0.5;
  const compact = rect.height < 104 || rect.width < 100;
  const r = Math.max(20, Math.min(rect.width * 0.38, rect.height * (compact ? 0.30 : 0.33)));
  const cy = rect.y + (compact ? r + 21 : r + 24);
  const arcW = Math.max(4, Math.round(r * 0.19));

  const startRad = (145 * Math.PI) / 180;
  const sweepRad = (250 * Math.PI) / 180;
  const endRad = startRad + sweepRad;
  const valRad = startRad + norm * sweepRad;

  ctx.save();

  // Subtle recessed housing box
  ctx.fillStyle = 'rgba(3, 10, 6, 0.90)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  // Top label
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, props.label, cx, rect.y + 10, rect.width - 8);

  // Background track or multi-zone track
  ctx.lineWidth = arcW;
  ctx.lineCap = 'butt';
  if (props.zones && props.zones.length > 0) {
    for (const z of props.zones) {
      const a0 = startRad + clamp01(z.from) * sweepRad;
      const a1 = startRad + clamp01(z.to) * sweepRad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.strokeStyle = z.color;
      ctx.globalAlpha = 0.22;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r, startRad, endRad);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.35)';
    ctx.stroke();
  }

  // Active glowing phosphor fill arc
  if (norm > 0.005) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, startRad, valRad);
    ctx.strokeStyle = props.accentColor;
    ctx.lineWidth = arcW;
    ctx.stroke();
  }

  // Crisp bright pointer dot at arc tip
  const tipX = cx + Math.cos(valRad) * r;
  const tipY = cy + Math.sin(valRad) * r;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(tipX, tipY, Math.max(2.5, arcW * 0.48), 0, Math.PI * 2);
  ctx.fill();

  // Digital value inside arc
  ctx.font = font('data', compact ? 13 : 15);
  ctx.fillStyle = props.accentColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, props.valueText, cx, cy + 2, r * 1.85);

  // Bottom zone tag / subtitle
  if (props.subText) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, props.subText, cx, rect.y + rect.height - 10, rect.width - 8);
  }

  ctx.restore();
}

// =============================================================================
// 5. DIFFICULTY RETARGET PROGRESS RING (2016-block Epoch Dial)
// =============================================================================

export interface DifficultyRingProps {
  progressPct: number; // 0..100
  estimatedRetargetPct: number;
  remainingBlocks: number;
  avgBlockTimeSec: number;
  timeSec: number;
}

export function drawDifficultyRing(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: DifficultyRingProps
): void {
  const prog = clamp01(safeNum(props.progressPct, 0) / 100);
  const est = safeNum(props.estimatedRetargetPct, 0);
  const col = est >= 0 ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER;

  const ringR = Math.max(26, Math.min(rect.height * 0.42, rect.width * 0.24));
  const cx = rect.x + ringR + 12;
  const cy = rect.y + rect.height * 0.5;
  const startRad = -Math.PI * 0.5;
  const endRad = startRad + prog * Math.PI * 2;

  ctx.save();

  // Ring base + ticks
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.35)';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Progress phosphor sweep
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, startRad, endRad);
  ctx.strokeStyle = col;
  ctx.lineWidth = 6;
  ctx.stroke();

  // Center % text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font('data', 13);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  ctx.fillText(`${Math.round(prog * 100)}%`, cx, cy - 5);
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.fillText('EPOCH', cx, cy + 10);

  // Right telemetry readout block
  const rx = cx + ringR + 14;
  const rw = Math.max(60, rect.x + rect.width - rx - 4);
  ctx.textAlign = 'left';

  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, 'EST RETARGET', rx, cy - 22, rw);

  ctx.font = font('display', 17);
  ctx.fillStyle = col;
  drawEllipsizedText(ctx, formatPct(est, 2, true), rx, cy - 3, rw);

  const avgMin = safeNum(props.avgBlockTimeSec, 600) / 60;
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  drawEllipsizedText(
    ctx,
    `${Math.max(0, Math.round(safeNum(props.remainingBlocks, 0))).toLocaleString()} BLK · ${avgMin.toFixed(1)}m`,
    rx,
    cy + 18,
    rw
  );

  ctx.restore();
}

// =============================================================================
// 6. 21M SUPPLY SCARCITY REACTOR RING
// =============================================================================

export interface ScarcityReactorProps {
  circulatingBtc: number;
  pctMined: number; // e.g. 94.4
  annualInflationPct: number;
  blocksToHalving: number;
  estDaysToHalving: number;
  timeSec: number;
}

export function drawScarcityReactorRing(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: ScarcityReactorProps
): void {
  const pct = clamp01(safeNum(props.pctMined, 94.5) / 100);
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 3.8);

  const ringR = Math.max(24, Math.min(rect.height * 0.38, rect.width * (rect.width < 340 ? 0.175 : 0.21)));
  const cx = rect.x + ringR + 10;
  const cy = rect.y + rect.height * 0.5;
  const startRad = -Math.PI * 0.5;
  const minedEnd = startRad + pct * Math.PI * 2;

  ctx.save();

  // Outer fine reactor reticle ring
  ctx.beginPath();
  ctx.arc(cx, cy, ringR + 4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 176, 0, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Remaining unmined pulsing amber sliver
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, minedEnd, startRad + Math.PI * 2);
  ctx.strokeStyle = `rgba(255, 176, 0, ${(0.55 + pulse * 0.45).toFixed(3)})`;
  ctx.lineWidth = 6.5;
  ctx.stroke();

  // Mined solid phosphor green ring
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, startRad, minedEnd);
  ctx.strokeStyle = THEME.TEXT_PRIMARY;
  ctx.lineWidth = 6.5;
  ctx.stroke();

  // Center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font('data', 12);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  ctx.fillText(`${(pct * 100).toFixed(1)}%`, cx, cy - 5);
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.ACCENT_AMBER;
  ctx.fillText('21M', cx, cy + 9);

  // Right data column (4 clean non-truncating lines!)
  const rx = cx + ringR + 12;
  const rw = Math.max(60, rect.x + rect.width - rx - 2);
  const circM = safeNum(props.circulatingBtc, 19_850_000) / 1e6;
  const remM = Math.max(0, 21 - circM);
  const infl = safeNum(props.annualInflationPct, 0.83);
  const days = Math.max(0, Math.round(safeNum(props.estDaysToHalving, 0)));
  const blks = Math.max(0, Math.round(safeNum(props.blocksToHalving, 0)));

  const lineGap = Math.max(16, Math.min(21, Math.floor((rect.height - 10) / 4)));
  const topLineY = cy - lineGap * 1.5;

  ctx.textAlign = 'left';
  ctx.font = font('data', 13);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  drawEllipsizedText(ctx, `${circM.toFixed(3)}M MINED`, rx, topLineY, rw);

  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.ACCENT_AMBER_HI;
  drawEllipsizedText(ctx, `${remM.toFixed(3)}M LEFT · ${infl.toFixed(2)}%/Y`, rx, topLineY + lineGap, rw);

  ctx.fillStyle = THEME.ACCENT_CYAN;
  drawEllipsizedText(ctx, `HALVING: ~${days.toLocaleString()} DAYS`, rx, topLineY + lineGap * 2, rw);

  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, `${blks.toLocaleString()} BLK TO #1.05M`, rx, topLineY + lineGap * 3, rw);

  ctx.restore();
}

// =============================================================================
// 7. LIVE MEMPOOL VECTOR BLOCK CONVEYOR (Isometric CAD Cubes + Block Airlock)
// =============================================================================

export interface ConveyorBlockItem {
  id: string; // button hitbox id, e.g. 'btc-block-pending-0' or 'btc-block-confirmed-0'
  kind: 'PENDING' | 'CONFIRMED';
  topLabel: string; // e.g. 'NEXT +1' or '#891245'
  midLabel: string; // e.g. '12 sat/vB'
  botLabel: string; // e.g. '3.1k TX' or '1.68 MB'
  fillRatio: number; // 0..1 block fullness (weight/4MWU)
}

export interface MempoolConveyorProps {
  pendingBlocks: readonly ConveyorBlockItem[];
  confirmedBlocks: readonly ConveyorBlockItem[];
  tipHeight: number;
  selectedBlockId: string | null;
  hoveredButtonId: string | null;
  timeSec: number;
  compact?: boolean;
}

export function drawMempoolBlockConveyor(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: MempoolConveyorProps,
  buttons: ChromeButtonHitbox[]
): void {
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 4.5);
  const compact = Boolean(props.compact || rect.height < 82);
  const airlockX = Math.round(rect.x + rect.width * 0.44);

  ctx.save();

  // Horizontal telemetry conveyor rail tracks
  const railY = rect.y + rect.height * 0.5;
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(rect.x + 6, railY - 12);
  ctx.lineTo(rect.x + rect.width - 6, railY - 12);
  ctx.moveTo(rect.x + 6, railY + 12);
  ctx.lineTo(rect.x + rect.width - 6, railY + 12);
  ctx.stroke();

  // Animated directional chevrons flowing left -> right into the Block Airlock
  const chevOffset = (props.timeSec * 22) % 24;
  ctx.strokeStyle = 'rgba(255, 176, 0, 0.28)';
  ctx.lineWidth = 1.2;
  for (let cx = rect.x + 14 + chevOffset; cx < airlockX - 16; cx += 24) {
    ctx.beginPath();
    ctx.moveTo(cx - 4, railY - 5);
    ctx.lineTo(cx + 2, railY);
    ctx.lineTo(cx - 4, railY + 5);
    ctx.stroke();
  }

  // Helper to draw a single 1979 CAD beveled wireframe block cube with fullness fill
  const drawBlockCube = (
    item: ConveyorBlockItem,
    bx: number,
    by: number,
    bw: number,
    bh: number
  ) => {
    const isPending = item.kind === 'PENDING';
    const isHovered = props.hoveredButtonId === item.id;
    const isSelected = props.selectedBlockId === item.id;
    const depth = compact ? 5 : 7;

    buttons.push({
      id: item.id,
      rect: { x: bx, y: by - depth, width: bw + depth, height: bh + depth },
      label: `${item.topLabel} ${item.midLabel}`,
    });

    const baseStroke = isSelected
      ? THEME.ACCENT_CYAN
      : isHovered
        ? '#FFFFFF'
        : isPending
          ? THEME.ACCENT_AMBER
          : THEME.TEXT_PRIMARY;
    const baseFill = isSelected
      ? 'rgba(10, 44, 54, 0.94)'
      : isPending
        ? `rgba(48, 26, 4, ${(0.76 + pulse * 0.16).toFixed(3)})`
        : 'rgba(8, 30, 16, 0.94)';

    ctx.save();

    // 3D isometric top face
    ctx.fillStyle = isPending ? 'rgba(88, 48, 6, 0.55)' : 'rgba(18, 64, 34, 0.60)';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + depth, by - depth);
    ctx.lineTo(bx + bw + depth, by - depth);
    ctx.lineTo(bx + bw, by);
    ctx.closePath();
    ctx.fill();

    // 3D isometric right face
    ctx.fillStyle = isPending ? 'rgba(34, 18, 3, 0.72)' : 'rgba(5, 20, 11, 0.78)';
    ctx.beginPath();
    ctx.moveTo(bx + bw, by);
    ctx.lineTo(bx + bw + depth, by - depth);
    ctx.lineTo(bx + bw + depth, by + bh - depth);
    ctx.lineTo(bx + bw, by + bh);
    ctx.closePath();
    ctx.fill();

    // Front face body
    ctx.fillStyle = baseFill;
    ctx.fillRect(bx, by, bw, bh);

    // Block weight fullness rising fluid meter along bottom
    const fillH = Math.round(clamp01(item.fillRatio) * (bh - 4));
    if (fillH > 1) {
      ctx.fillStyle = isPending ? 'rgba(255, 176, 0, 0.18)' : 'rgba(68, 255, 119, 0.16)';
      ctx.fillRect(bx + 2, by + bh - 2 - fillH, bw - 4, fillH);
    }

    // Wireframe edges (dashed for projected mempool, solid for confirmed chain!)
    ctx.strokeStyle = baseStroke;
    ctx.lineWidth = isHovered || isSelected ? 1.8 : 1.3;
    if (isPending && !isSelected) {
      ctx.setLineDash([4, 3]);
    }
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + depth, by - depth);
    ctx.lineTo(bx + bw + depth, by - depth);
    ctx.lineTo(bx + bw + depth, by + bh - depth);
    ctx.lineTo(bx + bw, by + bh);
    ctx.moveTo(bx + bw, by);
    ctx.lineTo(bx + bw + depth, by - depth);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crisp labels inside front face
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = bx + bw * 0.5;

    ctx.font = font('micro', 12);
    ctx.fillStyle = isHovered ? '#FFFFFF' : isPending ? THEME.ACCENT_AMBER_HI : THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, item.topLabel, cx, by + bh * 0.25, bw - 6);

    ctx.font = font('data', 12);
    ctx.fillStyle = isPending ? THEME.ACCENT_AMBER : THEME.TEXT_PRIMARY;
    drawEllipsizedText(ctx, item.midLabel, cx, by + bh * 0.54, bw - 6);

    if (!compact || bh >= 52) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, item.botLabel, cx, by + bh * 0.82, bw - 6);
    }

    ctx.restore();
  };

  // Measure Airlock tip badge width FIRST so cubes clear the center badge horizontally with zero overlap!
  const tipLabel = props.tipHeight > 0 ? `#${props.tipHeight.toLocaleString()}` : 'AIRLOCK';
  ctx.font = font('micro', 12);
  const badgeW = Math.min(104, Math.ceil(ctx.measureText(tipLabel).width) + 14);
  const badgeH = 17;
  const airlockHalfGap = Math.max(20, Math.ceil(badgeW * 0.5) + 7);

  // Compute cube sizing so pending & confirmed arrays never collide with the Block Airlock badge
  const leftAvail = Math.max(74, airlockX - rect.x - airlockHalfGap - 4);
  const rightAvail = Math.max(90, rect.x + rect.width - airlockX - airlockHalfGap - 6);
  const depth = compact ? 4 : 7;
  const cubeH = Math.max(38, Math.min(compact ? 52 : 70, rect.height - depth - 8));
  const cubeY = Math.round(rect.y + (rect.height - cubeH + depth) * 0.5);

  const pendingCount = Math.min(props.pendingBlocks.length, Math.max(1, Math.floor(leftAvail / 90)));
  const pendingGap = 10;
  const pendingW = Math.min(
    114,
    Math.max(66, Math.floor((leftAvail - pendingGap * Math.max(0, pendingCount - 1)) / Math.max(1, pendingCount)) - depth)
  );

  // Pending blocks align right-to-left approaching the airlock (index 0 = NEXT block closest to airlock!)
  for (let i = 0; i < pendingCount; i++) {
    const item = props.pendingBlocks[i];
    const bx = airlockX - airlockHalfGap - (i + 1) * (pendingW + depth) - i * (pendingGap - depth);
    if (bx < rect.x + 2) break;
    drawBlockCube(item, bx, cubeY, pendingW, cubeH);
  }

  // Confirmed blocks align left-to-right moving away from the airlock (index 0 = latest tip block!)
  const confCount = Math.min(props.confirmedBlocks.length, Math.max(1, Math.floor(rightAvail / 90)));
  const confGap = 10;
  const confW = Math.min(
    118,
    Math.max(68, Math.floor((rightAvail - confGap * Math.max(0, confCount - 1)) / Math.max(1, confCount)) - depth)
  );
  for (let i = 0; i < confCount; i++) {
    const item = props.confirmedBlocks[i];
    const bx = airlockX + airlockHalfGap + i * (confW + confGap);
    if (bx + confW + depth > rect.x + rect.width - 2) break;
    drawBlockCube(item, bx, cubeY, confW, cubeH);
  }

  // Central Vertical "BLOCK AIRLOCK" Glowing Divider
  ctx.strokeStyle = `rgba(76, 238, 255, ${(0.55 + pulse * 0.45).toFixed(3)})`;
  ctx.lineWidth = 2.0;
  ctx.setLineDash([5, 4]);
  ctx.lineDashOffset = -props.timeSec * 16;
  ctx.beginPath();
  ctx.moveTo(airlockX + 0.5, rect.y + 3);
  ctx.lineTo(airlockX + 0.5, rect.y + rect.height - 3);
  ctx.stroke();
  ctx.setLineDash([]);

  // Airlock center badge pill cleanly nested in the open horizontal channel
  const badgeY = Math.round(rect.y + (compact ? 2 : (rect.height - badgeH) * 0.5));
  ctx.fillStyle = 'rgba(4, 24, 30, 0.96)';
  ctx.fillRect(Math.round(airlockX - badgeW * 0.5), badgeY, badgeW, badgeH);
  ctx.strokeStyle = THEME.ACCENT_CYAN;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(Math.round(airlockX - badgeW * 0.5) + 0.5, badgeY + 0.5, badgeW - 1, badgeH - 1);
  ctx.fillStyle = THEME.ACCENT_CYAN;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, tipLabel, airlockX, badgeY + badgeH * 0.5 + 0.5, badgeW - 6);

  ctx.restore();
}

// =============================================================================
// 8. INSTITUTIONAL KPI TELEMETRY RIBBON (Strategy.com x 1979 Nostromo Tape)
// =============================================================================

export interface KpiRibbonItem {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}

export interface TelemetryRibbonProps {
  spotPrice: number;
  change24hPct: number;
  tickFlash: number; // -1..+1 decaying pulse on live trade
  wsStatus: 'LIVE' | 'CONNECTING' | 'POLLING' | 'OFFLINE';
  wsSource: string;
  kpis: readonly KpiRibbonItem[];
  timeSec: number;
}

export function drawTelemetryRibbon(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: TelemetryRibbonProps
): void {
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 5.0);
  const compact = rect.width < 1100;

  ctx.save();

  // Recessed terminal strip frame
  ctx.fillStyle = THEME.BG_PANEL_ELEVATED;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
  drawCornerBrackets(ctx, rect.x, rect.y, rect.width, rect.height, 8, THEME.ACCENT_AMBER, 1.8);

  // Left giant live streaming BTC price block with tick flash halo
  const priceBoxW = Math.min(compact ? 236 : 292, Math.floor(rect.width * 0.30));
  const flashMag = Math.min(1, Math.abs(props.tickFlash));
  if (flashMag > 0.02) {
    ctx.fillStyle =
      props.tickFlash > 0
        ? `rgba(68, 255, 119, ${(flashMag * 0.24).toFixed(3)})`
        : `rgba(255, 80, 56, ${(flashMag * 0.24).toFixed(3)})`;
    ctx.fillRect(rect.x + 2, rect.y + 2, priceBoxW - 4, rect.height - 4);
  }

  // Live LED + Source tag
  const ledColor =
    props.wsStatus === 'LIVE'
      ? THEME.TEXT_PRIMARY
      : props.wsStatus === 'POLLING' || props.wsStatus === 'CONNECTING'
        ? THEME.ACCENT_AMBER
        : THEME.ALERT_RED_TEXT;
  const ledIcon =
    props.wsStatus === 'LIVE'
      ? SEMIOTIC_ICONS.DOT_LIVE
      : props.wsStatus === 'OFFLINE'
        ? SEMIOTIC_ICONS.DOT_LOCAL
        : SEMIOTIC_ICONS.DOT_SYNC;

  const topY = rect.y + 12;
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ledColor;
  ctx.globalAlpha = props.wsStatus === 'LIVE' ? 0.72 + pulse * 0.28 : 1;
  drawEllipsizedText(
    ctx,
    `${ledIcon} BTC/USD · ${props.wsStatus}${props.wsSource ? ` (${props.wsSource})` : ''}`,
    rect.x + 10,
    topY,
    priceBoxW - 18
  );
  ctx.globalAlpha = 1;

  // Giant live spot price
  const priceStr = formatUsd(props.spotPrice, props.spotPrice >= 1000 ? 0 : 2);
  const priceY = rect.y + rect.height * 0.64;
  ctx.font = font('display', compact ? 23 : 28);
  ctx.fillStyle =
    flashMag > 0.25
      ? props.tickFlash > 0
        ? '#E6FFEC'
        : '#FFE2DC'
      : THEME.ACCENT_AMBER_HI;
  const priceW = drawEllipsizedText(ctx, priceStr, rect.x + 10, priceY, priceBoxW - 92);

  // 24h % badge right beside spot price
  const chg = safeNum(props.change24hPct, 0);
  const chgCol = chg >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT;
  const chgStr = `${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(2)}%`;
  const chgX = rect.x + 16 + priceW;
  const chgAvail = Math.max(40, rect.x + priceBoxW - 8 - chgX);
  ctx.font = font('data', compact ? 12 : 13);
  ctx.fillStyle = chgCol;
  drawEllipsizedText(ctx, chgStr, chgX, priceY + 1, chgAvail);

  // Vertical divider after spot price block
  const divX = rect.x + priceBoxW;
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(divX + 0.5, rect.y + 6);
  ctx.lineTo(divX + 0.5, rect.y + rect.height - 6);
  ctx.stroke();

  // Right KPI cells (auto-fit count based on available width so zero clipping occurs)
  const kpiAreaW = Math.max(80, rect.width - priceBoxW - 8);
  const minCellW = compact ? 102 : 122;
  const maxVisible = Math.max(1, Math.min(props.kpis.length, Math.floor(kpiAreaW / minCellW)));
  const cellW = kpiAreaW / maxVisible;

  for (let i = 0; i < maxVisible; i++) {
    const kpi = props.kpis[i];
    const cx = divX + 4 + i * cellW;
    if (i > 0) {
      ctx.strokeStyle = 'rgba(28, 92, 49, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + 0.5, rect.y + 9);
      ctx.lineTo(cx + 0.5, rect.y + rect.height - 9);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    drawEllipsizedText(ctx, kpi.label, cx + 8, rect.y + 13, cellW - 14);

    ctx.font = font('data', compact ? 13 : 15);
    ctx.fillStyle = kpi.accent ?? THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, kpi.value, cx + 8, rect.y + rect.height * 0.54, cellW - 14);

    if (kpi.sub && rect.height >= 54) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, kpi.sub, cx + 8, rect.y + rect.height - 10, cellW - 14);
    }
  }

  ctx.restore();
}

// =============================================================================
// 9. SEGMENTED LED BAR GAUGE (Hurdle Rates, BTC vs Gold, Thruster Allocation)
// =============================================================================

export interface SegmentedBarProps {
  label: string;
  valueText: string;
  ratio: number; // 0..1
  color: string;
  segments?: number;
  markerRatio?: number; // optional benchmark notch (e.g. hurdle rate)
  markerColor?: string;
}

export function drawSegmentedBarGauge(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: SegmentedBarProps
): void {
  const ratio = clamp01(props.ratio);
  const segCount = Math.max(8, props.segments ?? 24);
  const barH = Math.max(9, Math.min(14, rect.height - 18));
  const barY = rect.y + rect.height - barH - 1;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, props.label, rect.x, rect.y + 8, rect.width * 0.62);

  ctx.textAlign = 'right';
  ctx.font = font('data', 12);
  ctx.fillStyle = props.color;
  drawEllipsizedText(ctx, props.valueText, rect.x + rect.width, rect.y + 8, rect.width * 0.40);

  // Recessed LED track
  ctx.fillStyle = 'rgba(3, 10, 6, 0.94)';
  ctx.fillRect(rect.x, barY, rect.width, barH);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, barY + 0.5, rect.width - 1, barH - 1);

  const innerW = Math.max(8, rect.width - 4);
  const gap = 2;
  const segW = (innerW - gap * (segCount - 1)) / segCount;
  const litSegs = Math.round(ratio * segCount);

  for (let i = 0; i < segCount; i++) {
    const sx = rect.x + 2 + i * (segW + gap);
    const isLit = i < litSegs;
    ctx.fillStyle = props.color;
    ctx.globalAlpha = isLit ? 0.85 : 0.14;
    ctx.fillRect(sx, barY + 2, Math.max(1.5, segW), barH - 4);
  }
  ctx.globalAlpha = 1;

  // Optional benchmark hurdle notch
  if (props.markerRatio !== undefined && Number.isFinite(props.markerRatio)) {
    const mx = rect.x + 2 + clamp01(props.markerRatio) * innerW;
    ctx.strokeStyle = props.markerColor ?? '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx, barY - 2);
    ctx.lineTo(mx, barY + barH + 2);
    ctx.stroke();
  }

  ctx.restore();
}

// =============================================================================
// 10. STATION NAVIGATION TABS STRIP ([1] COMMAND .. [5] CYCLE PILOT)
// =============================================================================

export interface StationTabDef {
  id: string;
  buttonId: string;
  keyNum: string;
  label: string;
  shortLabel: string;
}

export function drawStationTabsStrip(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  tabs: readonly StationTabDef[],
  activeTabId: string,
  hoveredButtonId: string | null,
  buttons: ChromeButtonHitbox[],
  rightPill?: { id: string; label: string; accent: 'green' | 'amber' | 'cyan' | 'muted' }
): void {
  const compact = rect.width < 1040;
  const gap = compact ? 4 : 6;

  let rightW = 0;
  if (rightPill) {
    ctx.save();
    ctx.font = font('micro', 12);
    rightW = Math.max(88, Math.ceil(ctx.measureText(rightPill.label).width) + 20);
    ctx.restore();
  }

  const tabsAreaW = rect.width - (rightPill ? rightW + gap : 0);
  const tabW = Math.floor((tabsAreaW - gap * (tabs.length - 1)) / tabs.length);

  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    const tx = rect.x + i * (tabW + gap);
    const tw = i === tabs.length - 1 ? tabsAreaW - (tabW + gap) * (tabs.length - 1) : tabW;
    const isAct = t.id === activeTabId;
    const text = compact ? `[${t.keyNum}] ${t.shortLabel}` : `[${t.keyNum}] ${t.label}`;
    drawChromeButton(
      ctx,
      { x: tx, y: rect.y, width: tw, height: rect.height },
      text,
      {
        id: t.buttonId,
        accent: isAct ? 'amber' : 'green',
        active: isAct,
        hovered: hoveredButtonId === t.buttonId,
        fontPx: compact ? 12 : 13,
      },
      buttons
    );
  }

  if (rightPill) {
    drawChromeButton(
      ctx,
      { x: rect.x + tabsAreaW + gap, y: rect.y, width: rightW, height: rect.height },
      rightPill.label,
      {
        id: rightPill.id,
        accent: rightPill.accent,
        hovered: hoveredButtonId === rightPill.id,
        fontPx: 12,
      },
      buttons
    );
  }
}
