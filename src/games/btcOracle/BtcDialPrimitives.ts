import {
  drawChromeButton,
  drawCornerBrackets,
  drawEllipsizedText,
  font,
  SEMIOTIC_ICONS,
  THEME,
  wrapTextLines,
  type ChromeButtonHitbox,
} from '../../render/chrome';
import type { ViewportRect } from '../../types';

// =============================================================================
// FORMATTING & COLOR HELPERS (NaN/Infinity Safe)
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
  if (!Number.isFinite(v)) return '--';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const dec =
    decimals !== undefined ? decimals : abs >= 1000 ? 0 : abs >= 10 ? 2 : abs >= 1 ? 2 : 4;
  return (
    `${sign}$` +
    abs.toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    })
  );
}

export function formatUsdCompact(value: number | null | undefined): string {
  const v = safeNum(value, NaN);
  if (!Number.isFinite(v)) return '--';
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 100e9 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 100e6 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(abs >= 100e3 ? 0 : 1)}K`;
  return `${sign}$${abs.toFixed(abs >= 10 ? 0 : 2)}`;
}

export function formatBillions(billions: number | null | undefined, showPlus = false): string {
  const v = safeNum(billions, NaN);
  if (!Number.isFinite(v)) return '--';
  const sign = v < 0 ? '-' : showPlus && v > 0 ? '+' : '';
  const abs = Math.abs(v);
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(2)}T`;
  return `${sign}$${abs.toFixed(abs >= 100 ? 0 : 1)}B`;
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

export function formatBps(
  bps: number | null | undefined,
  decimals = 0,
  showPlus = true
): string {
  const v = safeNum(bps, NaN);
  if (!Number.isFinite(v)) return '--';
  const prefix = showPlus && v > 0 ? '+' : '';
  return `${prefix}${v.toFixed(decimals)} bps`;
}

export function formatBtcAmount(value: number | null | undefined, showPlus = false): string {
  const v = safeNum(value, NaN);
  if (!Number.isFinite(v)) return '--';
  const sign = v < 0 ? '-' : showPlus && v > 0 ? '+' : '';
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M BTC`;
  if (abs >= 1e4) return `${sign}${(abs / 1e3).toFixed(1)}K BTC`;
  if (abs >= 1e3) return `${sign}${Math.round(abs).toLocaleString('en-US')} BTC`;
  return `${sign}${abs.toFixed(abs >= 10 ? 0 : 1)} BTC`;
}

export function formatTimestampUtcShort(ms: number | null | undefined, fallbackDate?: string): string {
  if (typeof ms === 'number' && Number.isFinite(ms) && ms > 1_000_000_000_000) {
    const d = new Date(ms);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}Z`;
  }
  if (fallbackDate && fallbackDate.length >= 10) {
    return formatShortIsoDate(fallbackDate);
  }
  return '--';
}

const MONTHS_SHORT = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

export function formatShortIsoDate(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr.length < 10) return dateStr || '--';
  const mo = Math.max(0, Math.min(11, Number(dateStr.slice(5, 7)) - 1));
  const dd = dateStr.slice(8, 10);
  return `${MONTHS_SHORT[mo]} ${dd}`;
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
  if (r < 0.4) return 'ACCUMULATE';
  if (r < 0.55) return 'EQUILIBRIUM';
  if (r < 0.72) return 'EXPANSION';
  if (r < 0.85) return 'EUPHORIA';
  return 'BUBBLE';
}

export function getRegimeColor(score0to100: number): string {
  const s = safeNum(score0to100, 50);
  if (s >= 60) return THEME.TEXT_PRIMARY;
  if (s <= 40) return THEME.ALERT_RED_TEXT;
  return THEME.ACCENT_AMBER;
}

export function getStanceColor(stance: 'BULLISH' | 'NEUTRAL' | 'BEARISH'): string {
  if (stance === 'BULLISH') return THEME.TEXT_PRIMARY;
  if (stance === 'BEARISH') return THEME.ALERT_RED_TEXT;
  return THEME.ACCENT_AMBER;
}

// =============================================================================
// 1. NOSTROMO BACKLIT PANEL FRAME (with Cadence + "Last Updated" Pill)
// =============================================================================

export type PanelLedTone = 'live' | 'sync' | 'cached' | 'amber' | 'red' | 'cyan';

export interface NostromoPanelOptions {
  title: string;
  subtitle?: string;
  /** Primary right status pill — e.g. '● LIVE 14:22Z', '◈ DAILY DEC 15', '⬡ H.4.1 DEC 10', '◷ 7D LAG', '▲ STALE' */
  badgeText?: string;
  badgeTone?: PanelLedTone;
  accentColor?: string;
  showGrid?: boolean;
  headerHeight?: number;
  timeSec?: number;
  elevated?: boolean;
  /** Optional clickable [?] beginner-intel badge button id tucked cleanly left of the cadence pill */
  helpButtonId?: string;
  helpHovered?: boolean;
  buttons?: ChromeButtonHitbox[];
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
  const headerH = opts.headerHeight ?? 25;
  const accent = opts.accentColor ?? THEME.BORDER_SUBTLE;
  const timeSec = opts.timeSec ?? 0;

  ctx.save();

  ctx.fillStyle = opts.elevated ? THEME.BG_PANEL_ELEVATED : THEME.BG_PANEL;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  if (opts.showGrid !== false && rect.width > 80 && rect.height > 60) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x + 1, rect.y + headerH, rect.width - 2, Math.max(0, rect.height - headerH - 1));
    ctx.clip();
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.13)';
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

  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
  drawCornerBrackets(ctx, rect.x, rect.y, rect.width, rect.height, 9, accent, 1.8);

  // Recessed header band
  ctx.fillStyle = 'rgba(9, 25, 15, 0.86)';
  ctx.fillRect(rect.x + 1, rect.y + 1, Math.max(0, rect.width - 2), headerH - 1);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rect.x + 1, rect.y + headerH - 0.5);
  ctx.lineTo(rect.x + rect.width - 1, rect.y + headerH - 0.5);
  ctx.stroke();

  ctx.fillStyle = accent === THEME.BORDER_SUBTLE ? THEME.TEXT_PRIMARY : accent;
  ctx.fillRect(rect.x + 4, rect.y + 5, 3, headerH - 10);

  const midY = rect.y + headerH * 0.5 + 0.5;
  let rightEdgeX = rect.x + rect.width - 5;

  if (opts.badgeText) {
    const tone = opts.badgeTone ?? 'live';
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * 5.0);
    const badgePalette: Record<
      PanelLedTone,
      { text: string; bg: string; border: string }
    > = {
      live: {
        text: THEME.TEXT_BRIGHT,
        bg: 'rgba(10, 34, 18, 0.92)',
        border: 'rgba(68, 255, 119, 0.65)',
      },
      sync: {
        text: THEME.ACCENT_AMBER_HI,
        bg: 'rgba(44, 24, 4, 0.92)',
        border: 'rgba(255, 176, 0, 0.65)',
      },
      cached: {
        text: THEME.TEXT_SECONDARY,
        bg: 'rgba(10, 22, 15, 0.92)',
        border: THEME.BORDER_SUBTLE,
      },
      amber: {
        text: THEME.ACCENT_AMBER_HI,
        bg: 'rgba(46, 26, 4, 0.92)',
        border: THEME.ACCENT_AMBER,
      },
      red: {
        text: THEME.ALERT_RED_TEXT,
        bg: THEME.ALERT_RED_BG,
        border: THEME.ALERT_RED_STROKE,
      },
      cyan: {
        text: THEME.ACCENT_CYAN,
        bg: THEME.ACCENT_CYAN_BG,
        border: THEME.ACCENT_CYAN,
      },
    };
    const bp = badgePalette[tone];
    ctx.font = font('micro', 12);
    const tw = Math.ceil(ctx.measureText(opts.badgeText).width);
    const maxPillW = Math.max(
      60,
      Math.floor(rect.width * (opts.helpButtonId ? (rect.width < 240 ? 0.35 : 0.40) : 0.48))
    );
    const pillW = Math.min(maxPillW, tw + 14);
    const pillH = Math.max(16, headerH - 7);
    const px = rightEdgeX - pillW;
    const py = rect.y + Math.round((headerH - pillH) * 0.5);

    ctx.fillStyle = bp.bg;
    ctx.fillRect(px, py, pillW, pillH);
    ctx.strokeStyle = bp.border;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(px + 0.5, py + 0.5, pillW - 1, pillH - 1);

    if (tone === 'live' || tone === 'sync') {
      ctx.globalAlpha = 0.74 + pulse * 0.26;
    }
    ctx.fillStyle = bp.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, opts.badgeText, px + pillW * 0.5, midY, pillW - 8);
    ctx.globalAlpha = 1;
    rightEdgeX = px - 4;
  }

  // Sleek cyan [?] beginner-intel micro-keycap tucked immediately left of the cadence pill
  if (opts.helpButtonId && opts.buttons) {
    const helpW = 20;
    const helpH = Math.max(16, headerH - 7);
    const hx = rightEdgeX - helpW;
    const hy = rect.y + Math.round((headerH - helpH) * 0.5);
    const hov = Boolean(opts.helpHovered);

    ctx.fillStyle = hov ? 'rgba(18, 66, 78, 0.98)' : 'rgba(6, 28, 36, 0.92)';
    ctx.fillRect(hx, hy, helpW, helpH);
    ctx.strokeStyle = hov ? '#B2F7FF' : THEME.ACCENT_CYAN;
    ctx.lineWidth = hov ? 1.5 : 1.05;
    ctx.strokeRect(hx + 0.5, hy + 0.5, helpW - 1, helpH - 1);

    ctx.font = font('micro', 12);
    ctx.fillStyle = hov ? '#FFFFFF' : THEME.ACCENT_CYAN;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', hx + helpW * 0.5, midY);

    opts.buttons.push({
      id: opts.helpButtonId,
      rect: { x: hx - 2, y: hy - 2, width: helpW + 4, height: helpH + 4 },
      label: '?',
    });
    rightEdgeX = hx - 5;
  }

  const titleX = rect.x + 11;
  const maxTitleW = Math.max(40, rightEdgeX - titleX - 2);
  ctx.font = font('head', 13);
  ctx.fillStyle = THEME.TEXT_BRIGHT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const usedW = drawEllipsizedText(ctx, opts.title, titleX, midY, maxTitleW);

  if (opts.subtitle && maxTitleW - usedW > 76) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    drawEllipsizedText(
      ctx,
      `// ${opts.subtitle}`,
      titleX + usedW + 6,
      midY,
      maxTitleW - usedW - 8
    );
  }

  ctx.restore();

  const pad = 7;
  return {
    x: rect.x + pad,
    y: rect.y + headerH + 5,
    width: Math.max(20, rect.width - pad * 2),
    height: Math.max(20, rect.height - headerH - 10),
  };
}

// =============================================================================
// 2. STATION NAVIGATION TABS STRIP ([1] COMMAND .. [5] CROSS-ASSET)
// =============================================================================

export interface StationTabDef {
  id: string;
  buttonId: string;
  keyNum: string;
  label: string;
  shortLabel: string;
}

export interface StationRightPillDef {
  id: string;
  label: string;
  accent: 'green' | 'amber' | 'cyan' | 'muted';
  active?: boolean;
}

export function drawStationTabsStrip(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  tabs: readonly StationTabDef[],
  activeTabId: string,
  hoveredButtonId: string | null,
  buttons: ChromeButtonHitbox[],
  rightPills?: readonly StationRightPillDef[]
): void {
  const compact = rect.width < 1140;
  const gap = compact ? 4 : 6;

  const pills = rightPills ?? [];
  const pillWidths: number[] = [];
  let totalRightW = 0;
  if (pills.length > 0) {
    ctx.save();
    ctx.font = font('micro', 12);
    for (const p of pills) {
      const pw = Math.max(82, Math.ceil(ctx.measureText(p.label).width) + 18);
      pillWidths.push(pw);
      totalRightW += pw + gap;
    }
    ctx.restore();
  }

  const tabsAreaW = Math.max(200, rect.width - totalRightW);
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

  let rx = rect.x + tabsAreaW + gap;
  for (let i = 0; i < pills.length; i++) {
    const p = pills[i];
    const pw = pillWidths[i];
    drawChromeButton(
      ctx,
      { x: rx, y: rect.y, width: pw, height: rect.height },
      p.label,
      {
        id: p.id,
        accent: p.accent,
        active: p.active,
        hovered: hoveredButtonId === p.id,
        fontPx: 12,
      },
      buttons
    );
    rx += pw + gap;
  }
}

// =============================================================================
// 3. LIVE SPOT TELEMETRY RIBBON (TAB 1 TOP STRIP)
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
  tickFlash: number;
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
  ctx.fillStyle = THEME.BG_PANEL_ELEVATED;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
  drawCornerBrackets(ctx, rect.x, rect.y, rect.width, rect.height, 8, THEME.ACCENT_AMBER, 1.8);

  const priceBoxW = Math.min(compact ? 238 : 292, Math.floor(rect.width * 0.30));
  const flashMag = Math.min(1, Math.abs(props.tickFlash));
  if (flashMag > 0.02) {
    ctx.fillStyle =
      props.tickFlash > 0
        ? `rgba(68, 255, 119, ${(flashMag * 0.24).toFixed(3)})`
        : `rgba(255, 80, 56, ${(flashMag * 0.24).toFixed(3)})`;
    ctx.fillRect(rect.x + 2, rect.y + 2, priceBoxW - 4, rect.height - 4);
  }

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

  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ledColor;
  ctx.globalAlpha = props.wsStatus === 'LIVE' ? 0.74 + pulse * 0.26 : 1;
  drawEllipsizedText(
    ctx,
    `${ledIcon} BTC/USD · ${props.wsStatus}${props.wsSource ? ` (${props.wsSource})` : ''}`,
    rect.x + 10,
    rect.y + 12,
    priceBoxW - 18
  );
  ctx.globalAlpha = 1;

  const priceStr = formatUsd(props.spotPrice, props.spotPrice >= 1000 ? 0 : 2);
  const priceY = rect.y + rect.height * 0.65;
  ctx.font = font('display', compact ? 22 : 27);
  ctx.fillStyle =
    flashMag > 0.25
      ? props.tickFlash > 0
        ? '#E6FFEC'
        : '#FFE2DC'
      : THEME.ACCENT_AMBER_HI;
  const priceW = drawEllipsizedText(ctx, priceStr, rect.x + 10, priceY, priceBoxW - 90);

  const chg = safeNum(props.change24hPct, 0);
  const chgCol = chg >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT;
  const chgStr = `${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(2)}%`;
  const chgX = rect.x + 15 + priceW;
  const chgAvail = Math.max(40, rect.x + priceBoxW - 8 - chgX);
  ctx.font = font('data', compact ? 12 : 13);
  ctx.fillStyle = chgCol;
  drawEllipsizedText(ctx, chgStr, chgX, priceY + 1, chgAvail);

  const divX = rect.x + priceBoxW;
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(divX + 0.5, rect.y + 6);
  ctx.lineTo(divX + 0.5, rect.y + rect.height - 6);
  ctx.stroke();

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
      ctx.moveTo(cx + 0.5, rect.y + 8);
      ctx.lineTo(cx + 0.5, rect.y + rect.height - 8);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    drawEllipsizedText(ctx, kpi.label, cx + 8, rect.y + 12, cellW - 14);

    ctx.font = font('data', compact ? 13 : 15);
    ctx.fillStyle = kpi.accent ?? THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, kpi.value, cx + 8, rect.y + rect.height * 0.54, cellW - 14);

    if (kpi.sub && rect.height >= 52) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, kpi.sub, cx + 8, rect.y + rect.height - 10, cellW - 14);
    }
  }

  ctx.restore();
}

// =============================================================================
// 4. MASTER COMPOSITE REGIME DIAL (0 - 100, TAB 1 HERO INSTRUMENT)
// =============================================================================

export interface RegimeWeightItem {
  shortLabel: string;
  weightPct: number;
  score: number;
  stance: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
}

export interface CompositeRegimeDialProps {
  score: number; // 0..100
  stance: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  headline: string;
  pillars: readonly RegimeWeightItem[];
  timeSec: number;
}

export function drawCompositeRegimeDial(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: CompositeRegimeDialProps
): void {
  const score = Math.max(0, Math.min(100, safeNum(props.score, 50)));
  const fracVal = score / 100;
  const col = getStanceColor(props.stance);
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 4.0);

  const showBarsRight = rect.width >= 540 && rect.height < 280;
  const dialW = showBarsRight ? Math.round(rect.width * 0.54) : rect.width;
  const headlineH = !showBarsRight && props.headline && rect.height >= 250 ? 22 : 0;
  const barsH = showBarsRight
    ? 0
    : Math.min(156, Math.max(82, Math.round(rect.height * 0.34)));
  const dialH = showBarsRight
    ? rect.height
    : Math.max(124, rect.height - barsH - headlineH - 6);

  const cx = rect.x + dialW * 0.5;
  const outerR = Math.max(40, Math.min(dialW * 0.42, dialH * 0.47));
  const cy = rect.y + Math.min(dialH * 0.54, outerR + 12);
  const arcW = Math.max(8, Math.round(outerR * 0.17));

  const startRad = (150 * Math.PI) / 180;
  const sweepRad = (240 * Math.PI) / 180;
  const endRad = startRad + sweepRad;
  const needleRad = startRad + fracVal * sweepRad;

  ctx.save();

  // Dial bezel
  ctx.fillStyle = '#020905';
  ctx.beginPath();
  ctx.arc(cx, cy, outerR + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // 40 segmented phosphor blocks (0..40 RED BEARISH, 40..60 AMBER NEUTRAL, 60..100 GREEN BULLISH)
  const segments = 40;
  const segStep = sweepRad / segments;
  const arcR = outerR - arcW * 0.5 - 2;
  for (let i = 0; i < segments; i++) {
    const tMid = ((i + 0.5) / segments) * 100;
    const segCol = getRegimeColor(tMid);
    const a0 = startRad + i * segStep + 0.009;
    const a1 = startRad + (i + 1) * segStep - 0.009;
    const lit = (i / segments) <= fracVal + 0.005;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, a0, a1);
    ctx.lineWidth = arcW;
    ctx.strokeStyle = segCol;
    ctx.globalAlpha = lit ? 0.84 : 0.14;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Inner CAD ring & major vernier ticks (0, 25, 50, 75, 100)
  const tickR0 = outerR - arcW - 4;
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.30)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, tickR0 - 1, startRad, endRad);
  ctx.stroke();

  for (let i = 0; i <= 20; i++) {
    const f = i / 20;
    const a = startRad + f * sweepRad;
    const major = i % 5 === 0;
    const len = major ? 7 : 3.5;
    ctx.strokeStyle = major ? THEME.TEXT_BRIGHT : THEME.TEXT_MUTED;
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * tickR0, cy + Math.sin(a) * tickR0);
    ctx.lineTo(cx + Math.cos(a) * (tickR0 - len), cy + Math.sin(a) * (tickR0 - len));
    ctx.stroke();

    const isBottomEnd = i === 0 || i === 20;
    if (major && outerR >= 68 && (!isBottomEnd || outerR >= 92)) {
      const lr = tickR0 - 14;
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(f * 100)}`, cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
    }
  }

  // Illuminated needle
  const tipR = outerR - 2;
  const tailR = Math.max(8, outerR * 0.18);
  const cosN = Math.cos(needleRad);
  const sinN = Math.sin(needleRad);
  const perpX = -sinN;
  const perpY = cosN;

  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.34 + pulse * 0.16;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(cx - cosN * tailR, cy - sinN * tailR);
  ctx.lineTo(cx + cosN * tipR, cy + sinN * tipR);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx + cosN * tipR, cy + sinN * tipR);
  ctx.lineTo(cx + perpX * 2.8, cy + perpY * 2.8);
  ctx.lineTo(cx - cosN * tailR, cy - sinN * tailR);
  ctx.lineTo(cx - perpX * 2.8, cy - perpY * 2.8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#06150C';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(5, outerR * 0.1), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Giant Digital Regime Score + Stance Pill
  const readoutY = cy + outerR * 0.30;
  const readoutPx = Math.round(Math.max(18, Math.min(28, outerR * 0.31)));
  ctx.font = font('display', readoutPx);
  ctx.fillStyle = col;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(score)}`, cx, readoutY);

  const pillW = Math.min(dialW - 14, Math.max(96, outerR * 1.4));
  const pillH = 20;
  const pillX = Math.round(cx - pillW * 0.5);
  const pillY = Math.min(
    rect.y + dialH - pillH - 2,
    Math.round(readoutY + Math.max(16, readoutPx * 0.78))
  );
  ctx.fillStyle = 'rgba(4, 14, 9, 0.96)';
  ctx.fillRect(pillX, pillY, pillW, pillH);
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(pillX + 0.5, pillY + 0.5, pillW - 1, pillH - 1);
  ctx.font = font('micro', 12);
  ctx.fillStyle = col;
  drawEllipsizedText(ctx, `${props.stance} REGIME`, cx, pillY + pillH * 0.5 + 0.5, pillW - 8);

  // Full-width regime headline cleanly centered below dial pill in stacked mode (zero truncation!)
  if (!showBarsRight && headlineH > 0 && props.headline) {
    const headY = rect.y + dialH + Math.round(headlineH * 0.5);
    ctx.font = font('micro', 12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, props.headline, cx, headY, rect.width - 12);
  }

  // Pillar weight breakdown bars (right side when ultra-wide/short, stacked cleanly below dial otherwise)
  const bx = showBarsRight ? rect.x + dialW + 8 : rect.x + 2;
  const by = showBarsRight ? rect.y + 6 : rect.y + dialH + headlineH + 4;
  const bw = showBarsRight ? Math.max(110, rect.width - dialW - 10) : rect.width - 4;
  const bh = showBarsRight ? rect.height - 10 : Math.max(54, rect.height - dialH - headlineH - 6);

  if (props.pillars.length > 0 && bh >= 50) {
    const headerOff = showBarsRight || bh >= 122 ? 17 : 0;
    if (headerOff > 0) {
      ctx.textAlign = 'left';
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.ACCENT_AMBER_HI;
      drawEllipsizedText(ctx, 'WEIGHTED PILLAR SCORES', bx, by + 6, bw);
    }

    const rowH = Math.max(18, Math.floor((bh - headerOff - (showBarsRight ? 26 : 0)) / props.pillars.length));
    props.pillars.forEach((p, idx) => {
      const ry = by + headerOff + idx * rowH;
      const pCol = getStanceColor(p.stance);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_BRIGHT;
      drawEllipsizedText(ctx, `${p.shortLabel} (${p.weightPct}%)`, bx, ry + 7, bw - 36);

      ctx.textAlign = 'right';
      ctx.fillStyle = pCol;
      ctx.fillText(`${Math.round(p.score)}`, bx + bw, ry + 7);

      const trackY = ry + 15;
      const trackH = Math.max(5, Math.min(9, rowH - 18));
      if (trackH >= 4 && trackY + trackH <= by + bh) {
        ctx.fillStyle = '#020805';
        ctx.fillRect(bx, trackY, bw, trackH);
        ctx.fillStyle = pCol;
        ctx.fillRect(bx + 1, trackY + 1, Math.round((bw - 2) * clamp01(p.score / 100)), Math.max(2, trackH - 2));
        ctx.strokeStyle = 'rgba(28, 92, 49, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, trackY + 0.5, bw - 1, trackH - 1);
      }
    });

    if (showBarsRight && props.headline) {
      const footY = by + bh - 10;
      ctx.textAlign = 'left';
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, props.headline, bx, footY, bw);
    }
  }

  ctx.restore();
}

// =============================================================================
// 5. CLICKABLE INSTITUTIONAL PILLAR STATUS CARD (TAB 1 -> JUMPS TO TABS 2-5)
// =============================================================================

export interface PillarStatusCardProps {
  buttonId: string;
  tabKeyNum: string;
  title: string;
  stance: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  score: number; // 0..100
  weightPct: number;
  headlineTrigger: string;
  subDetail: string;
  freshnessBadge: string;
  hovered: boolean;
}

export function drawPillarStatusCard(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: PillarStatusCardProps,
  buttons: ChromeButtonHitbox[]
): void {
  buttons.push({
    id: props.buttonId,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    label: `${props.title}: ${props.stance}`,
  });

  const col = getStanceColor(props.stance);
  const compact = rect.height < 118 || rect.width < 260;

  ctx.save();

  // Backlit card glass
  ctx.fillStyle = props.hovered ? 'rgba(14, 38, 22, 0.96)' : THEME.BG_PANEL_ELEVATED;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  // Left glowing stance rail
  ctx.fillStyle = col;
  ctx.fillRect(rect.x, rect.y, 4, rect.height);

  ctx.strokeStyle = props.hovered ? '#FFFFFF' : col;
  ctx.lineWidth = props.hovered ? 1.8 : 1.2;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
  drawCornerBrackets(ctx, rect.x, rect.y, rect.width, rect.height, 8, props.hovered ? '#FFFFFF' : col, 1.6);

  const ix = rect.x + 10;
  const iw = Math.max(60, rect.width - 18);

  // Row 1: Tab Key + Pillar Title (left) | Backlit Stance Lamp (right)
  ctx.font = font('micro', 12);
  const stanceW = Math.max(64, Math.ceil(ctx.measureText(props.stance).width) + 14);
  const stanceH = 18;
  const sx = rect.x + rect.width - 7 - stanceW;
  const sy = rect.y + 7;

  ctx.fillStyle =
    props.stance === 'BULLISH'
      ? 'rgba(12, 48, 24, 0.94)'
      : props.stance === 'BEARISH'
        ? THEME.ALERT_RED_BG
        : THEME.ACCENT_AMBER_BG;
  ctx.fillRect(sx, sy, stanceW, stanceH);
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(sx + 0.5, sy + 0.5, stanceW - 1, stanceH - 1);
  ctx.fillStyle = props.stance === 'BEARISH' ? '#FFE4DE' : col;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(props.stance, sx + stanceW * 0.5, sy + stanceH * 0.5 + 0.5);

  ctx.font = font('head', compact ? 12 : 13);
  ctx.textAlign = 'left';
  ctx.fillStyle = props.hovered ? '#FFFFFF' : THEME.TEXT_BRIGHT;
  drawEllipsizedText(ctx, `[${props.tabKeyNum}] ${props.title}`, ix, sy + 9, Math.max(50, sx - ix - 6));

  // Row 2: Score Segmented Bar (0..100) + Numeric Score
  const barY = sy + stanceH + 7;
  const barH = 8;
  const scoreTxt = `${Math.round(props.score)}/100`;
  ctx.font = font('data', 12);
  const scoreW = Math.ceil(ctx.measureText(scoreTxt).width) + 6;
  const trackW = Math.max(40, iw - scoreW);

  ctx.fillStyle = '#020805';
  ctx.fillRect(ix, barY, trackW, barH);
  const segs = 20;
  const litSegs = Math.round(clamp01(props.score / 100) * segs);
  const segStep = (trackW - 4) / segs;
  for (let s = 0; s < segs; s++) {
    ctx.fillStyle = col;
    ctx.globalAlpha = s < litSegs ? 0.88 : 0.15;
    ctx.fillRect(ix + 2 + s * segStep, barY + 1.5, Math.max(1.5, segStep - 1.5), barH - 3);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(ix + 0.5, barY + 0.5, trackW - 1, barH - 1);

  ctx.textAlign = 'right';
  ctx.fillStyle = col;
  ctx.fillText(scoreTxt, ix + iw, barY + barH * 0.5 + 0.5);

  // Row 3: Headline Trigger (wrapped up to 2 lines cleanly!)
  const trigTop = barY + barH + 10;
  const footY = rect.y + rect.height - 11;
  ctx.textAlign = 'left';
  ctx.font = font('data', 12);
  ctx.fillStyle = '#FFFFFF';
  const maxLines = footY - trigTop >= 36 ? 2 : 1;
  const lines = wrapTextLines(ctx, props.headlineTrigger, iw, maxLines);
  lines.forEach((line, idx) => {
    const ly = trigTop + idx * 15;
    if (ly < footY - 8) {
      ctx.fillText(line, ix, ly);
    }
  });

  // Optional Sub Detail line if tall enough
  const subY = trigTop + lines.length * 15 + 3;
  if (props.subDetail && subY < footY - 12) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    drawEllipsizedText(ctx, props.subDetail, ix, subY, iw);
  }

  // Bottom Row: Cadence / Last Updated left | Inspect link right
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_MUTED;
  drawEllipsizedText(ctx, props.freshnessBadge, ix, footY, iw * 0.65);

  ctx.textAlign = 'right';
  ctx.fillStyle = props.hovered ? THEME.ACCENT_AMBER_HI : THEME.ACCENT_CYAN;
  ctx.fillText('OPEN ►', ix + iw, footY);

  ctx.restore();
}

// =============================================================================
// 6. COWEN LOG RISK DIAL (0.000 - 1.000, TAB 2A)
// =============================================================================

export interface CowenRiskDialProps {
  risk: number;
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
  const cy = rect.y + Math.min(rect.height * 0.56, outerR + (compact ? 12 : 18));
  const arcW = Math.max(7, Math.round(outerR * 0.17));

  const startRad = (150 * Math.PI) / 180;
  const sweepRad = (240 * Math.PI) / 180;
  const endRad = startRad + sweepRad;
  const needleRad = startRad + risk * sweepRad;

  ctx.save();
  ctx.fillStyle = '#020905';
  ctx.beginPath();
  ctx.arc(cx, cy, outerR + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR - arcW - 6, startRad, endRad);
  ctx.stroke();

  const segments = 40;
  const segStep = sweepRad / segments;
  const arcR = outerR - arcW * 0.5 - 2;
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const tMid = (i + 0.5) / segments;
    const a0 = startRad + i * segStep + 0.009;
    const a1 = startRad + (i + 1) * segStep - 0.009;
    const segColor = getRiskColor(tMid);
    const isLit = t0 <= risk + 0.005;

    ctx.beginPath();
    ctx.arc(cx, cy, arcR, a0, a1);
    ctx.lineWidth = arcW;
    ctx.strokeStyle = segColor;
    ctx.globalAlpha = isLit ? 0.72 + (tMid / Math.max(0.08, risk)) * 0.28 : 0.14;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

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
    if (major && outerR >= 66 && (!isBottomEnd || outerR >= 102)) {
      const labelR = tickR0 - (outerR >= 102 ? 16 : 13);
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frac.toFixed(1), cx + Math.cos(a) * labelR, cy + Math.sin(a) * labelR);
    }
  }

  const tipR = outerR - 2;
  const tailR = Math.max(8, outerR * 0.18);
  const cosN = Math.cos(needleRad);
  const sinN = Math.sin(needleRad);
  const perpX = -sinN;
  const perpY = cosN;

  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.35 + pulse * 0.15;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(cx - cosN * tailR, cy - sinN * tailR);
  ctx.lineTo(cx + cosN * tipR, cy + sinN * tipR);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx + cosN * tipR, cy + sinN * tipR);
  ctx.lineTo(cx + perpX * 2.8, cy + perpY * 2.8);
  ctx.lineTo(cx - cosN * tailR, cy - sinN * tailR);
  ctx.lineTo(cx - perpX * 2.8, cy - perpY * 2.8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#06150C';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(5, outerR * 0.1), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const readoutY = cy + outerR * 0.32;
  const readoutFontPx = Math.round(
    outerR < 102
      ? Math.max(15, Math.min(22, outerR * 0.265))
      : Math.max(16, Math.min(25, outerR * 0.29))
  );
  ctx.font = font('display', readoutFontPx);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(risk.toFixed(3), cx, readoutY);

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
// 7. CHUNKY LUNAR-LANDER CENTER-ZERO NEEDLE DIAL (FUNDING, SKEW, PREMIUM)
// =============================================================================

export interface CenterZeroNeedleDialProps {
  title: string;
  value: number; // raw signed value
  maxAbs: number; // full deflection scale (e.g. 40 for +/-40% funding, 25 for +/-25 skew, 0.20 for +/-0.20% prem)
  valueText: string;
  subText: string;
  leftTag: string;
  rightTag: string;
  positiveColor?: string;
  negativeColor?: string;
  thresholdValue?: number; // optional rim bug marker (e.g. +25% funding or +0.05% premium)
  thresholdColor?: string;
  sparkline?: readonly number[];
  flagText?: string;
  flagTone?: 'green' | 'amber' | 'red' | 'cyan';
}

export function drawCenterZeroNeedleDial(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: CenterZeroNeedleDialProps
): void {
  const maxAbs = Math.max(1e-4, safeNum(props.maxAbs, 1));
  const val = safeNum(props.value, 0);
  const norm = Math.max(-1, Math.min(1, val / maxAbs));
  const posCol = props.positiveColor ?? THEME.ACCENT_AMBER;
  const negCol = props.negativeColor ?? THEME.ACCENT_CYAN;
  const activeCol = Math.abs(val) < maxAbs * 0.04 ? THEME.TEXT_BRIGHT : val > 0 ? posCol : negCol;

  const hasSpark = Boolean(props.sparkline && props.sparkline.length >= 2 && rect.height >= 148);
  const sparkH = hasSpark ? Math.max(22, Math.min(34, Math.round(rect.height * 0.21))) : 0;
  const dialZoneH = Math.max(70, rect.height - sparkH - 22);
  const r = Math.max(24, Math.min(rect.width * 0.34, dialZoneH * 0.43));
  const cx = rect.x + rect.width * 0.5;
  const cy = rect.y + 18 + Math.round(dialZoneH * 0.46);

  const startAng = (150 * Math.PI) / 180;
  const sweep = (240 * Math.PI) / 180;
  const midAng = startAng + sweep * 0.5; // 270 deg = 12 o'clock (0!)
  const endAng = startAng + sweep;
  const needleAng = midAng + norm * (sweep * 0.5);

  ctx.save();
  ctx.fillStyle = 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  // Header
  ctx.font = font('micro', 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, props.title, cx, rect.y + 10, rect.width - 10);

  // Base 240° track (left half negative tint, right half positive tint)
  ctx.strokeStyle = negCol;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAng, midAng);
  ctx.stroke();

  ctx.strokeStyle = posCol;
  ctx.beginPath();
  ctx.arc(cx, cy, r, midAng, endAng);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Active sweep from 0 (12 o'clock) to needle
  if (Math.abs(norm) > 0.015) {
    ctx.strokeStyle = activeCol;
    ctx.lineWidth = 5.0;
    ctx.beginPath();
    if (needleAng >= midAng) ctx.arc(cx, cy, r, midAng, needleAng);
    else ctx.arc(cx, cy, r, needleAng, midAng);
    ctx.stroke();
  }

  // 8 chunky Lunar-Lander ticks
  for (let i = 0; i <= 8; i++) {
    const f = i / 8;
    const a = startAng + f * sweep;
    const major = i % 2 === 0;
    const len = major ? 7 : 4;
    const lit = Math.abs(f - 0.5) <= Math.abs(norm) * 0.5 + 0.02 && ((f - 0.5) * norm >= -0.01 || i === 4);
    ctx.strokeStyle = i === 4 ? '#FFFFFF' : lit ? activeCol : 'rgba(120, 180, 140, 0.30)';
    ctx.lineWidth = major ? 2.0 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 2.5), cy + Math.sin(a) * (r - 2.5));
    ctx.lineTo(cx + Math.cos(a) * (r - 2.5 - len), cy + Math.sin(a) * (r - 2.5 - len));
    ctx.stroke();
  }

  // Optional threshold rim bug (e.g. +25% crowded funding or +0.05% CB premium)
  if (props.thresholdValue !== undefined && Number.isFinite(props.thresholdValue)) {
    const tn = Math.max(-1, Math.min(1, props.thresholdValue / maxAbs));
    const ta = midAng + tn * (sweep * 0.5);
    ctx.strokeStyle = props.thresholdColor ?? THEME.ALERT_RED_STROKE;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ta) * (r - 6), cy + Math.sin(ta) * (r - 6));
    ctx.lineTo(cx + Math.cos(ta) * (r + 5), cy + Math.sin(ta) * (r + 5));
    ctx.stroke();
  }

  // Chunky needle
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(needleAng) * 4, cy - Math.sin(needleAng) * 4);
  ctx.lineTo(cx + Math.cos(needleAng) * (r - 6), cy + Math.sin(needleAng) * (r - 6));
  ctx.stroke();
  ctx.lineCap = 'butt';

  ctx.fillStyle = activeCol;
  ctx.beginPath();
  ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
  ctx.fill();

  // Value readout below hub + collision-free polarity tags (inline when wide, upper corners when narrow!)
  const valY = cy + r * 0.56;
  const valFontPx = rect.width < 195 ? 13 : 15;
  ctx.font = font('data', valFontPx);
  const measuredValW = Math.ceil(ctx.measureText(props.valueText).width);

  ctx.font = font('micro', 12);
  const leftTagW = Math.ceil(ctx.measureText(props.leftTag).width);
  const rightTagW = Math.ceil(ctx.measureText(props.rightTag).width);
  const inlineFits = rect.width >= measuredValW + leftTagW + rightTagW + 28;

  if (inlineFits) {
    const availSideW = Math.max(44, Math.floor((rect.width - measuredValW - 22) * 0.5));
    ctx.textAlign = 'left';
    ctx.fillStyle = negCol;
    drawEllipsizedText(ctx, props.leftTag, rect.x + 5, valY, availSideW);
    ctx.textAlign = 'right';
    ctx.fillStyle = posCol;
    drawEllipsizedText(ctx, props.rightTag, rect.x + rect.width - 5, valY, availSideW);
  } else if (rect.width >= 145) {
    // Upper-left & upper-right corners flanking the top of the arc (100% clear of center value!)
    const cornerY = rect.y + 24;
    const cornerAvail = Math.max(40, Math.floor(rect.width * 0.34));
    ctx.textAlign = 'left';
    ctx.fillStyle = negCol;
    drawEllipsizedText(ctx, props.leftTag, rect.x + 5, cornerY, cornerAvail);
    ctx.textAlign = 'right';
    ctx.fillStyle = posCol;
    drawEllipsizedText(ctx, props.rightTag, rect.x + rect.width - 5, cornerY, cornerAvail);
  }

  ctx.textAlign = 'center';
  ctx.font = font('data', valFontPx);
  ctx.fillStyle = activeCol;
  drawEllipsizedText(ctx, props.valueText, cx, valY, rect.width - 10);

  // Flag pill or subtext
  const subY = Math.min(rect.y + rect.height - sparkH - 10, valY + 16);
  if (props.flagText) {
    const fCol =
      props.flagTone === 'red'
        ? THEME.ALERT_RED_TEXT
        : props.flagTone === 'green'
          ? THEME.TEXT_PRIMARY
          : props.flagTone === 'cyan'
            ? THEME.ACCENT_CYAN
            : THEME.ACCENT_AMBER_HI;
    ctx.font = font('micro', 12);
    ctx.fillStyle = fCol;
    drawEllipsizedText(ctx, props.flagText, cx, subY, rect.width - 10);
  } else {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    drawEllipsizedText(ctx, props.subText, cx, subY, rect.width - 10);
  }

  // Optional embedded sparkline
  if (hasSpark && props.sparkline) {
    const sx = rect.x + 6;
    const sw = rect.width - 12;
    const sy = rect.y + rect.height - sparkH - 4;
    ctx.fillStyle = '#020704';
    ctx.fillRect(sx, sy, sw, sparkH);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.50)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sparkH - 1);

    const arr = props.sparkline;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of arr) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(1e-4, hi - lo);
    if (lo < 0 && hi > 0) {
      const zy = sy + sparkH - 2 - ((0 - lo) / span) * (sparkH - 4);
      ctx.strokeStyle = 'rgba(180, 220, 190, 0.30)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(sx + 1, zy);
      ctx.lineTo(sx + sw - 1, zy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = activeCol;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i++) {
      const px = sx + 2 + (i / (arr.length - 1)) * (sw - 4);
      const py = sy + sparkH - 2 - ((arr[i] - lo) / span) * (sparkH - 4);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  ctx.restore();
}

// =============================================================================
// 8. CHUNKY DUAL-BUG VOLATILITY / IV TERM STRUCTURE DIAL (TAB 2B)
// =============================================================================

export interface DualBugVolatilityProps {
  title?: string;
  primaryPct: number; // e.g. 7D IV or 30D Vol (needle)
  referencePct: number; // e.g. 30D IV or 90D Vol (cyan rim bug)
  valueText: string;
  subText: string;
  subColor?: string;
  sparkline?: readonly number[];
  maxScale?: number;
}

export function drawDualBugVolatilityDial(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: DualBugVolatilityProps
): void {
  const maxVol = props.maxScale ?? 120;
  const v1 = Math.max(0, safeNum(props.primaryPct, 45));
  const v2 = Math.max(0, safeNum(props.referencePct, 50));
  const n1 = clamp01(v1 / maxVol);
  const n2 = clamp01(v2 / maxVol);

  const hasSpark = Boolean(props.sparkline && props.sparkline.length >= 2 && rect.height >= 145);
  const sparkH = hasSpark ? Math.max(22, Math.min(34, Math.round(rect.height * 0.21))) : 0;
  const dialZoneH = Math.max(68, rect.height - sparkH - 22);
  const r = Math.max(23, Math.min(rect.width * 0.34, dialZoneH * 0.43));
  const cx = rect.x + rect.width * 0.5;
  const cy = rect.y + 18 + Math.round(dialZoneH * 0.46);

  const startAng = (150 * Math.PI) / 180;
  const sweep = (240 * Math.PI) / 180;
  const needleAng = startAng + n1 * sweep;
  const bugAng = startAng + n2 * sweep;

  const activeCol =
    v1 > v2 + 1.5
      ? THEME.TEXT_PRIMARY // backwardation flush signal!
      : v1 < 40
        ? THEME.ACCENT_CYAN
        : v1 < 70
          ? THEME.ACCENT_AMBER_HI
          : THEME.ALERT_RED_TEXT;

  ctx.save();
  ctx.fillStyle = 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  ctx.font = font('micro', 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, props.title ?? 'IV TERM STRUCTURE', cx, rect.y + 10, rect.width - 8);

  const zones: ReadonlyArray<[number, number, string]> = [
    [0, 0.35, THEME.ACCENT_CYAN],
    [0.35, 0.60, THEME.TEXT_PRIMARY],
    [0.60, 0.80, THEME.ACCENT_AMBER],
    [0.80, 1, THEME.ALERT_RED_TEXT],
  ];
  for (const [z0, z1, col] of zones) {
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng + z0 * sweep, startAng + z1 * sweep);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (n1 > 0.01) {
    ctx.strokeStyle = activeCol;
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng, needleAng);
    ctx.stroke();
  }

  for (let i = 0; i <= 8; i++) {
    const frac = i / 8;
    const a = startAng + frac * sweep;
    const len = i % 2 === 0 ? 6.5 : 3.5;
    ctx.strokeStyle = frac <= n1 + 0.02 ? THEME.ACCENT_AMBER_HI : 'rgba(255, 176, 0, 0.28)';
    ctx.lineWidth = i % 2 === 0 ? 1.9 : 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 2.5), cy + Math.sin(a) * (r - 2.5));
    ctx.lineTo(cx + Math.cos(a) * (r - 2.5 - len), cy + Math.sin(a) * (r - 2.5 - len));
    ctx.stroke();
  }

  // Cyan 30D IV Rim Bug
  ctx.strokeStyle = THEME.ACCENT_CYAN;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(bugAng) * (r - 6), cy + Math.sin(bugAng) * (r - 6));
  ctx.lineTo(cx + Math.cos(bugAng) * (r + 5), cy + Math.sin(bugAng) * (r + 5));
  ctx.stroke();

  // Chunky 7D IV Needle
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(needleAng) * 4, cy - Math.sin(needleAng) * 4);
  ctx.lineTo(cx + Math.cos(needleAng) * (r - 6), cy + Math.sin(needleAng) * (r - 6));
  ctx.stroke();
  ctx.lineCap = 'butt';

  ctx.fillStyle = activeCol;
  ctx.beginPath();
  ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
  ctx.fill();

  const valY = cy + r * 0.56;
  ctx.font = font('data', rect.width < 170 ? 12 : 14);
  ctx.fillStyle = activeCol;
  drawEllipsizedText(ctx, props.valueText, cx, valY, rect.width - 10);

  const subY = Math.min(rect.y + rect.height - sparkH - 10, valY + 15);
  ctx.font = font('micro', 12);
  ctx.fillStyle = props.subColor ?? THEME.TEXT_BRIGHT;
  drawEllipsizedText(ctx, props.subText, cx, subY, rect.width - 10);

  if (hasSpark && props.sparkline) {
    const sx = rect.x + 6;
    const sw = rect.width - 12;
    const sy = rect.y + rect.height - sparkH - 4;
    ctx.fillStyle = '#020704';
    ctx.fillRect(sx, sy, sw, sparkH);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.50)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sparkH - 1);

    const hist = props.sparkline;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of hist) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(4, hi - lo);
    ctx.strokeStyle = THEME.ACCENT_CYAN;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < hist.length; i++) {
      const px = sx + 2 + (i / (hist.length - 1)) * (sw - 4);
      const py = sy + sparkH - 2 - ((hist[i] - lo) / span) * (sparkH - 4);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  ctx.restore();
}

// =============================================================================
// 9. PRECISION AVIONICS MINI ARC GAUGE (OI/MCAP, MVRV, LTH NET CHANGE)
// =============================================================================

export interface AvionicsArcGaugeProps {
  label: string;
  valueText: string;
  subText?: string;
  subColor?: string;
  normalized: number;
  accentColor: string;
  zones?: ReadonlyArray<{ from: number; to: number; color: string }>;
  sparkline?: readonly number[];
}

export function drawAvionicsArcGauge(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: AvionicsArcGaugeProps
): void {
  const norm = clamp01(props.normalized);
  const cx = rect.x + rect.width * 0.5;
  const hasSpark = Boolean(props.sparkline && props.sparkline.length >= 2 && rect.height >= 145);
  const sparkH = hasSpark ? Math.max(22, Math.min(34, Math.round(rect.height * 0.21))) : 0;
  const dialH = rect.height - sparkH;
  const compact = dialH < 106 || rect.width < 120;
  const r = Math.max(20, Math.min(rect.width * 0.36, dialH * (compact ? 0.30 : 0.33)));
  const cy = rect.y + (compact ? r + 20 : r + 24);
  const arcW = Math.max(4, Math.round(r * 0.19));

  const startRad = (145 * Math.PI) / 180;
  const sweepRad = (250 * Math.PI) / 180;
  const endRad = startRad + sweepRad;
  const valRad = startRad + norm * sweepRad;

  ctx.save();
  ctx.fillStyle = 'rgba(3, 10, 6, 0.92)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, props.label, cx, rect.y + 10, rect.width - 8);

  ctx.lineWidth = arcW;
  ctx.lineCap = 'butt';
  if (props.zones && props.zones.length > 0) {
    for (const z of props.zones) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, startRad + clamp01(z.from) * sweepRad, startRad + clamp01(z.to) * sweepRad);
      ctx.strokeStyle = z.color;
      ctx.globalAlpha = 0.24;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r, startRad, endRad);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.35)';
    ctx.stroke();
  }

  if (norm > 0.005) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, startRad, valRad);
    ctx.strokeStyle = props.accentColor;
    ctx.lineWidth = arcW;
    ctx.stroke();
  }

  const tipX = cx + Math.cos(valRad) * r;
  const tipY = cy + Math.sin(valRad) * r;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(tipX, tipY, Math.max(2.5, arcW * 0.48), 0, Math.PI * 2);
  ctx.fill();

  ctx.font = font('data', compact ? 13 : 15);
  ctx.fillStyle = props.accentColor;
  drawEllipsizedText(ctx, props.valueText, cx, cy + 2, r * 1.9);

  if (props.subText) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = props.subColor ?? THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, props.subText, cx, rect.y + dialH - 10, rect.width - 8);
  }

  if (hasSpark && props.sparkline) {
    const sx = rect.x + 6;
    const sw = rect.width - 12;
    const sy = rect.y + rect.height - sparkH - 4;
    ctx.fillStyle = '#020704';
    ctx.fillRect(sx, sy, sw, sparkH);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.50)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sparkH - 1);

    const arr = props.sparkline;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of arr) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(1e-4, hi - lo);
    ctx.strokeStyle = props.accentColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i++) {
      const px = sx + 2 + (i / (arr.length - 1)) * (sw - 4);
      const py = sy + sparkH - 2 - ((arr[i] - lo) / span) * (sparkH - 4);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  ctx.restore();
}

// =============================================================================
// 10. SHARPE ATTITUDE VECTOR POD + BACKLIT REGIME FLAG TILES (TAB 2A)
// =============================================================================

export interface RegimeTileSpec {
  label: string;
  state: 'GO' | 'INFO' | 'CAUTION' | 'NOGO' | 'OFF';
}

export interface SharpeAttitudePodProps {
  sharpe1y: number;
  sortino1y: number;
  tiles: readonly RegimeTileSpec[];
}

export function drawSharpeAttitudeAndRegimePod(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: SharpeAttitudePodProps
): void {
  const sharpe = safeNum(props.sharpe1y, 0);
  const sortino = safeNum(props.sortino1y, 0);
  const sideBySide = rect.width >= 310;

  ctx.save();
  ctx.fillStyle = 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const gyroW = sideBySide ? Math.round(rect.width * 0.44) : rect.width;
  const gyroH = sideBySide ? rect.height : Math.max(70, Math.round(rect.height * 0.58));
  const r = Math.max(18, Math.min(gyroW * 0.32, (gyroH - 36) * 0.44));
  const cx = rect.x + gyroW * 0.5;
  const cy = rect.y + 18 + r;

  const isPositive = sharpe >= 0.4;
  const isNeutral = sharpe >= -0.25 && sharpe < 0.4;
  const ringCol = isPositive
    ? THEME.TEXT_PRIMARY
    : isNeutral
      ? THEME.ACCENT_AMBER
      : THEME.ALERT_RED_STROKE;
  const txtCol = isPositive
    ? THEME.TEXT_BRIGHT
    : isNeutral
      ? THEME.ACCENT_AMBER_HI
      : THEME.ALERT_RED_TEXT;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font('micro', 12);
  ctx.fillStyle = THEME.ACCENT_CYAN;
  drawEllipsizedText(ctx, 'ROLLING SHARPE', cx, rect.y + 10, gyroW - 8);

  ctx.strokeStyle = ringCol;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - r - 4, cy);
  ctx.lineTo(cx - r + 4, cy);
  ctx.moveTo(cx + r - 4, cy);
  ctx.lineTo(cx + r + 4, cy);
  ctx.stroke();

  const tiltRad = (Math.max(-2, Math.min(2, sharpe)) * -18 * Math.PI) / 180;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tiltRad);
  ctx.strokeStyle = txtCol;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-r + 5, 0);
  ctx.lineTo(-5, 0);
  ctx.lineTo(0, -7);
  ctx.lineTo(5, 0);
  ctx.lineTo(r - 5, 0);
  ctx.stroke();
  ctx.restore();

  const readY = Math.min(rect.y + gyroH - 10, cy + r + 14);
  ctx.font = font('micro', 12);
  ctx.fillStyle = txtCol;
  drawEllipsizedText(ctx, `SHP ${sharpe.toFixed(2)} · SRT ${sortino.toFixed(2)}`, cx, readY, gyroW - 8);

  // Backlit Regime Flag Tiles (stacked on right when sideBySide, else 2×2 below)
  const tx0 = sideBySide ? rect.x + gyroW + 4 : rect.x + 5;
  const ty0 = sideBySide ? rect.y + 8 : rect.y + gyroH + 2;
  const twArea = sideBySide ? rect.width - gyroW - 10 : rect.width - 10;
  const thArea = sideBySide ? rect.height - 16 : Math.max(40, rect.height - gyroH - 6);
  const gap = 5;
  const tiles = props.tiles.slice(0, 4);

  if (sideBySide) {
    const rowH = Math.max(20, Math.floor((thArea - gap * (tiles.length - 1)) / Math.max(1, tiles.length)));
    tiles.forEach((t, idx) => {
      drawRegimeTile(ctx, { x: tx0, y: ty0 + idx * (rowH + gap), width: twArea, height: rowH }, t);
    });
  } else {
    const colW = Math.floor((twArea - gap) / 2);
    const rowH = Math.floor((thArea - gap) / 2);
    tiles.forEach((t, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const w = col === 1 ? twArea - colW - gap : colW;
      drawRegimeTile(ctx, { x: tx0 + col * (colW + gap), y: ty0 + row * (rowH + gap), width: w, height: rowH }, t);
    });
  }

  ctx.restore();
}

function drawRegimeTile(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  t: RegimeTileSpec
): void {
  const pal =
    t.state === 'GO'
      ? { bg: 'rgba(12, 48, 24, 0.94)', border: THEME.TEXT_PRIMARY, txt: THEME.TEXT_BRIGHT }
      : t.state === 'INFO'
        ? { bg: THEME.ACCENT_CYAN_BG, border: THEME.ACCENT_CYAN, txt: THEME.ACCENT_CYAN }
        : t.state === 'CAUTION'
          ? { bg: THEME.ACCENT_AMBER_BG, border: THEME.ACCENT_AMBER, txt: THEME.ACCENT_AMBER_HI }
          : t.state === 'NOGO'
            ? { bg: THEME.ALERT_RED_BG, border: THEME.ALERT_RED_STROKE, txt: '#FFE2DC' }
            : { bg: 'rgba(7, 16, 11, 0.88)', border: 'rgba(28, 72, 42, 0.55)', txt: THEME.TEXT_MUTED };

  ctx.fillStyle = pal.bg;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  if (t.state !== 'OFF') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(rect.x + 1, rect.y + 1, Math.max(0, rect.width - 2), Math.max(2, Math.floor(rect.height * 0.28)));
  }
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = t.state === 'OFF' ? 1.0 : 1.4;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  ctx.font = font('micro', 12);
  ctx.fillStyle = pal.txt;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawEllipsizedText(ctx, t.label, rect.x + rect.width * 0.5, rect.y + rect.height * 0.5 + 0.5, rect.width - 8);
}

// =============================================================================
// 11. SPOT BTC ETF 5D FLOW ABSORPTION BARS VS 450 BTC/DAY ISSUANCE (TAB 3B)
// =============================================================================

export interface FlowAbsorptionDayBar {
  dateStr: string;
  btcFlow: number; // + inflow, - outflow
}

export interface FlowAbsorptionBarsProps {
  bars: readonly FlowAbsorptionDayBar[]; // up to 10 recent trading days
  rolling5dAvgBtc: number;
  dailyIssuanceBtc: number; // ~450 BTC/day
  absorptionMultiple: number; // rolling5dAvgBtc / dailyIssuanceBtc
  bullishFlag: boolean; // > 2.0x
}

export function drawFlowAbsorptionBars(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: FlowAbsorptionBarsProps
): void {
  const issuance = Math.max(1, safeNum(props.dailyIssuanceBtc, 450));
  const mult = safeNum(props.absorptionMultiple, 0);
  const bars = props.bars.slice(-10);

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  // Top KPI summary bar: 5D Avg vs 450 BTC/D + Bullish >2x Lamp
  const topH = 26;
  const flagTxt = props.bullishFlag ? '● >2X ABSORB' : mult >= 1 ? '◈ >1X ISSUANCE' : mult >= 0 ? '○ <1X FLOW' : '▼ OUTFLOW';
  const flagCol = props.bullishFlag
    ? THEME.TEXT_PRIMARY
    : mult >= 1
      ? THEME.ACCENT_CYAN
      : mult >= 0
        ? THEME.ACCENT_AMBER
        : THEME.ALERT_RED_TEXT;

  ctx.textBaseline = 'middle';
  ctx.font = font('data', 13);
  ctx.textAlign = 'left';
  ctx.fillStyle = flagCol;
  drawEllipsizedText(
    ctx,
    `5D AVG ${formatBtcAmount(props.rolling5dAvgBtc, true)}/D (${mult.toFixed(1)}x)`,
    rect.x + 7,
    rect.y + 13,
    rect.width * 0.62
  );

  ctx.font = font('micro', 12);
  ctx.textAlign = 'right';
  ctx.fillStyle = flagCol;
  drawEllipsizedText(ctx, flagTxt, rect.x + rect.width - 7, rect.y + 13, rect.width * 0.36);

  // Plot area (dynamically reserves exact width for 2x BULL / 1x 450 in both Crisp & 1979 CRT!)
  ctx.font = font('micro', 12);
  const rightRefW = Math.max(
    62,
    Math.ceil(
      Math.max(
        ctx.measureText('2x BULL').width,
        ctx.measureText(`1x ${Math.round(issuance)}`).width
      )
    ) + 12
  );
  const plotX = rect.x + 8;
  const plotY = rect.y + topH + 4;
  const plotW = Math.max(40, rect.width - 10 - rightRefW);
  const plotH = Math.max(42, rect.height - topH - 22);

  if (bars.length === 0) {
    ctx.textAlign = 'center';
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText('AWAITING ETF FLOW SNAPSHOT...', rect.x + rect.width * 0.5, plotY + plotH * 0.5);
    ctx.restore();
    return;
  }

  let maxPos = issuance * 2.4;
  let minNeg = -issuance * 0.6;
  for (const b of bars) {
    if (b.btcFlow > maxPos) maxPos = b.btcFlow * 1.12;
    if (b.btcFlow < minNeg) minNeg = b.btcFlow * 1.15;
  }
  const range = Math.max(100, maxPos - minNeg);
  const yAt = (v: number) => plotY + ((maxPos - v) / range) * plotH;
  const zeroY = yAt(0);
  const iss1Y = yAt(issuance);
  const iss2Y = yAt(issuance * 2);

  // Zero datum line
  ctx.strokeStyle = 'rgba(180, 230, 195, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX, Math.round(zeroY) + 0.5);
  ctx.lineTo(plotX + plotW, Math.round(zeroY) + 0.5);
  ctx.stroke();

  // Bars
  const gap = 4;
  const bw = Math.max(6, (plotW - gap * (bars.length - 1)) / bars.length);
  bars.forEach((b, i) => {
    const bx = plotX + i * (bw + gap);
    const by = yAt(b.btcFlow);
    const top = Math.min(zeroY, by);
    const h = Math.max(2, Math.abs(by - zeroY));
    const col = b.btcFlow >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT;
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.32;
    ctx.fillRect(bx, top, bw, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx + 0.5, top + 0.5, Math.max(1, bw - 1), Math.max(1, h - 1));

    // Show first & last date on X axis
    if (i === 0 || i === bars.length - 1) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.textAlign = i === 0 ? 'left' : 'right';
      ctx.fillText(formatShortIsoDate(b.dateStr), i === 0 ? bx : bx + bw, plotY + plotH + 10);
    }
  });

  // 1x Issuance (450 BTC/d) Amber Reference Line & 2x Bullish Cyan Reference Line (anti-collision labels!)
  const iss1Visible = iss1Y >= plotY + 2 && iss1Y <= plotY + plotH - 2;
  const iss2Visible = iss2Y >= plotY + 2 && iss2Y <= plotY + plotH - 2;

  const drawRefLine = (ry: number, rCol: string) => {
    ctx.strokeStyle = rCol;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(plotX, Math.round(ry) + 0.5);
    ctx.lineTo(plotX + plotW, Math.round(ry) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  if (iss1Visible) drawRefLine(iss1Y, THEME.ACCENT_AMBER);
  if (iss2Visible) drawRefLine(iss2Y, THEME.ACCENT_CYAN);

  // Separate right-edge labels by >= 14px so 2x BULL and 1x 450 NEVER overlap even on big outflow days
  let y2Lbl = iss2Y;
  let y1Lbl = iss1Y;
  if (iss1Visible && iss2Visible && Math.abs(y1Lbl - y2Lbl) < 14) {
    const mid = (iss1Y + iss2Y) * 0.5;
    y2Lbl = Math.max(plotY + 6, Math.min(plotY + plotH - 20, mid - 7));
    y1Lbl = Math.min(plotY + plotH - 6, y2Lbl + 14);
  }

  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const lblMaxW = Math.max(36, rect.x + rect.width - (plotX + plotW + 4) - 2);
  if (iss2Visible) {
    ctx.fillStyle = THEME.ACCENT_CYAN;
    drawEllipsizedText(ctx, '2x BULL', plotX + plotW + 4, y2Lbl, lblMaxW);
  }
  if (iss1Visible) {
    ctx.fillStyle = THEME.ACCENT_AMBER;
    drawEllipsizedText(ctx, `1x ${Math.round(issuance)}`, plotX + plotW + 4, y1Lbl, lblMaxW);
  }

  ctx.restore();
}

// =============================================================================
// 12. CHUNKY LUNAR-LANDER FUEL WEDGE DIAL (BANK RESERVES & STABLECOIN DRY POWDER)
// =============================================================================

export interface LunarFuelWedgeProps {
  title: string;
  fuelRatio: number; // 0..1
  mainValue: string;
  subValue: string;
  accentColor?: string;
  isCritical?: boolean;
  sparkline?: readonly number[];
}

export function drawLunarFuelWedge(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: LunarFuelWedgeProps
): void {
  const ratio = clamp01(props.fuelRatio);
  const activeCol = props.isCritical
    ? THEME.ALERT_RED_STROKE
    : (props.accentColor ?? THEME.ACCENT_AMBER);
  const hasSpark = Boolean(props.sparkline && props.sparkline.length >= 2 && rect.height >= 145);
  const sparkH = hasSpark ? Math.max(22, Math.min(34, Math.round(rect.height * 0.21))) : 0;
  const botReserve = 34 + sparkH;
  const availH = Math.max(54, rect.height - 18 - botReserve);
  const r = Math.max(22, Math.min(rect.width * 0.34, availH * 0.48));
  const cx = rect.x + rect.width * 0.5;
  const cy = rect.y + 18 + availH * 0.5;

  const startAng = (140 * Math.PI) / 180;
  const endAng = (400 * Math.PI) / 180;

  ctx.save();
  ctx.fillStyle = 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  ctx.font = font('micro', 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, props.title, cx, rect.y + 10, rect.width - 10);

  // Thick 260° Lunar-Lander outer arc
  ctx.strokeStyle = 'rgba(255, 176, 0, 0.22)';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAng, endAng);
  ctx.stroke();

  if (ratio > 0.01) {
    ctx.strokeStyle = activeCol;
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAng, startAng + (endAng - startAng) * ratio);
    ctx.stroke();
  }

  // Clipped inner circular fuel tank + glowing liquid meniscus
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#020704';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  const innerTop = cy - (r - 7);
  const innerBot = cy + (r - 7);
  const fillTop = innerBot - (innerBot - innerTop) * ratio;

  ctx.fillStyle = activeCol;
  ctx.globalAlpha = 0.68;
  ctx.beginPath();
  ctx.moveTo(cx - r + 4, innerBot);
  ctx.lineTo(cx - r + 6, fillTop);
  ctx.lineTo(cx + r - 5 - (1 - ratio) * 3, fillTop);
  ctx.lineTo(cx + r - 8, innerBot);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = 'rgba(2, 8, 5, 0.55)';
  ctx.lineWidth = 1.4;
  for (let s = 1; s <= 4; s++) {
    const sy = innerBot - ((innerBot - innerTop) * s) / 5;
    ctx.beginPath();
    ctx.moveTo(cx - r, sy);
    ctx.lineTo(cx + r, sy);
    ctx.stroke();
  }

  if (ratio > 0.04) {
    ctx.strokeStyle = props.isCritical ? THEME.ALERT_RED_TEXT : '#FFFFFF';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx - r + 6, fillTop);
    ctx.lineTo(cx + r - 5, fillTop);
    ctx.stroke();
  }
  ctx.restore();

  const y1 = rect.y + rect.height - sparkH - 25;
  const y2 = rect.y + rect.height - sparkH - 10;
  ctx.font = font('data', 14);
  ctx.fillStyle = props.isCritical ? THEME.ALERT_RED_TEXT : THEME.TEXT_BRIGHT;
  drawEllipsizedText(ctx, props.mainValue, cx, y1, rect.width - 10);

  ctx.font = font('micro', 12);
  ctx.fillStyle = activeCol;
  drawEllipsizedText(ctx, props.subValue, cx, y2, rect.width - 10);

  if (hasSpark && props.sparkline) {
    const sx = rect.x + 6;
    const sw = rect.width - 12;
    const sy = rect.y + rect.height - sparkH - 3;
    ctx.fillStyle = '#020704';
    ctx.fillRect(sx, sy, sw, sparkH);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.50)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sparkH - 1);

    const arr = props.sparkline;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of arr) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(1e-4, hi - lo);
    ctx.strokeStyle = activeCol;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i++) {
      const px = sx + 2 + (i / (arr.length - 1)) * (sw - 4);
      const py = sy + sparkH - 2 - ((arr[i] - lo) / span) * (sparkH - 4);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  ctx.restore();
}

// =============================================================================
// 13. BI-DIRECTIONAL ZERO-CENTERED THRUST BARS (ROC / PREMIUM / G3)
// =============================================================================

export interface BidirectionalThrustRow {
  label: string;
  value: number | null;
  valueText?: string;
  subValue?: string;
}

export interface BidirectionalThrustBarsProps {
  title: string;
  rows: readonly BidirectionalThrustRow[];
  maxAbs: number;
  unitSuffix?: string;
  positiveGate?: number;
  gateLabel?: string;
}

export function drawBidirectionalThrustBars(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: BidirectionalThrustBarsProps
): void {
  const rows = props.rows;
  if (rows.length === 0) return;

  const maxAbs = Math.max(1e-4, safeNum(props.maxAbs, 10));
  const compact = rect.width < 270;
  const headerH = 16;
  const labelW = compact ? 52 : 66;
  const valW = compact ? 56 : 64;
  const trackX = rect.x + labelW + 4;
  const trackW = Math.max(56, rect.width - labelW - valW - 8);
  const zeroX = trackX + Math.round(trackW * 0.5);
  const xAt = (v: number) => {
    const c = Math.max(-maxAbs, Math.min(maxAbs, v));
    return zeroX + (c / maxAbs) * (trackW * 0.5);
  };

  const bodyTop = rect.y + headerH + 2;
  const rowStep = Math.max(18, Math.floor((rect.height - headerH - 4) / rows.length));

  ctx.save();
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_MUTED;
  const leftAvail = Math.max(30, zeroX - rect.x - 14);
  drawEllipsizedText(ctx, props.title, rect.x, rect.y + 8, leftAvail);
  ctx.textAlign = 'center';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  ctx.fillText('0', zeroX, rect.y + 8);
  if (props.gateLabel) {
    ctx.textAlign = 'right';
    ctx.fillStyle = THEME.ACCENT_CYAN;
    drawEllipsizedText(ctx, props.gateLabel, rect.x + rect.width, rect.y + 8, Math.max(40, rect.x + rect.width - zeroX - 14));
  }

  rows.forEach((r, idx) => {
    const ry = bodyTop + idx * rowStep;
    const showSubLine = Boolean(r.subValue && rowStep >= 34);
    const barH = showSubLine
      ? Math.max(10, Math.min(14, rowStep - 20))
      : Math.max(11, Math.min(16, rowStep - 5));
    const barY = showSubLine
      ? ry + 2
      : ry + Math.round((rowStep - barH) * 0.5);
    const midY = barY + barH * 0.5;

    ctx.font = font('micro', 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, r.label, rect.x, midY, labelW);

    ctx.fillStyle = '#020805';
    ctx.fillRect(trackX, barY, trackW, barH);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.50)';
    ctx.lineWidth = 1;
    ctx.strokeRect(trackX + 0.5, barY + 0.5, trackW - 1, barH - 1);

    const hasVal = r.value !== null && Number.isFinite(r.value);
    const val = hasVal ? r.value! : 0;
    const col = !hasVal ? THEME.TEXT_MUTED : val >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT;

    if (hasVal) {
      const tx = xAt(val);
      const segW = 4;
      const step = 6;
      if (val >= 0) {
        for (let sx = zeroX + 2; sx < tx; sx += step) {
          const w = Math.min(segW, tx - sx);
          if (w <= 0.5) break;
          ctx.fillStyle = col;
          ctx.fillRect(sx, barY + 2, w, barH - 4);
        }
      } else {
        for (let sx = zeroX - 2 - segW; sx + segW > tx; sx -= step) {
          const left = Math.max(tx, sx);
          const w = sx + segW - left;
          if (w <= 0.5) break;
          ctx.fillStyle = col;
          ctx.fillRect(left, barY + 2, w, barH - 4);
        }
      }
    }

    ctx.font = font('data', 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = col;
    const txt = r.valueText ?? (hasVal ? `${val > 0 ? '+' : ''}${val.toFixed(1)}${props.unitSuffix ?? '%'}` : '--');
    drawEllipsizedText(ctx, txt, rect.x + rect.width, midY, valW);

    if (showSubLine && r.subValue) {
      ctx.font = font('micro', 12);
      ctx.textAlign = 'right';
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, r.subValue, rect.x + rect.width, barY + barH + 9, rect.width - 4);
    }
  });

  const gridBot = bodyTop + rows.length * rowStep - 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(zeroX + 0.5, bodyTop - 1);
  ctx.lineTo(zeroX + 0.5, gridBot);
  ctx.stroke();

  if (props.positiveGate !== undefined && Number.isFinite(props.positiveGate)) {
    const gx = xAt(props.positiveGate);
    ctx.strokeStyle = 'rgba(76, 238, 255, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(gx + 0.5, bodyTop - 1);
    ctx.lineTo(gx + 0.5, gridBot);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

// =============================================================================
// 14. LUNAR-LANDER VERTICAL STRESS ALTIMETER TAPE (SOFR-IORB & HY OAS)
// =============================================================================

export interface StressAltimeterProps {
  title: string;
  value: number; // e.g. +5 bps or 385 bps
  minVal: number; // e.g. -10 or 200
  maxVal: number; // e.g. +20 or 700
  dangerThreshold: number; // e.g. +5 bps or 450 bps
  dangerLabel: string; // e.g. '+5 BP' or '450'
  valueText: string;
  statusText: string;
  isAlarm: boolean;
  timeSec: number;
}

export function drawStressAltimeterTape(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: StressAltimeterProps
): void {
  const minV = safeNum(props.minVal, 0);
  const maxV = Math.max(minV + 1, safeNum(props.maxVal, 100));
  const val = Math.max(minV, Math.min(maxV, safeNum(props.value, minV)));
  const norm = clamp01((val - minV) / (maxV - minV));
  const thrNorm = clamp01((props.dangerThreshold - minV) / (maxV - minV));

  const cx = rect.x + rect.width * 0.5;
  const ladderTop = rect.y + 22;
  const ladderBot = rect.y + rect.height - 38;
  const ladderH = Math.max(40, ladderBot - ladderTop);
  const colHalfW = 6;
  const pulse = 0.5 + 0.5 * Math.sin(props.timeSec * 8.0);
  const activeCol = props.isAlarm ? THEME.ALERT_RED_TEXT : norm > thrNorm * 0.78 ? THEME.ACCENT_AMBER : THEME.TEXT_PRIMARY;

  ctx.save();
  ctx.fillStyle = props.isAlarm ? `rgba(52, 10, 8, ${(0.82 + pulse * 0.14).toFixed(3)})` : 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = props.isAlarm ? THEME.ALERT_RED_STROKE : 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = props.isAlarm ? 1.6 : 1.1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font('micro', 12);
  ctx.fillStyle = props.isAlarm ? '#FFE4DE' : THEME.ACCENT_AMBER_HI;
  drawEllipsizedText(ctx, props.title, cx, rect.y + 11, rect.width - 8);

  // Recessed vertical shaft (fills UPWARD toward danger ceiling!)
  ctx.fillStyle = '#020704';
  ctx.fillRect(cx - colHalfW, ladderTop, colHalfW * 2, ladderH);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(cx - colHalfW, ladderTop, colHalfW * 2, ladderH);

  // Danger zone top red wash
  const thrY = ladderBot - thrNorm * ladderH;
  ctx.fillStyle = 'rgba(255, 51, 24, 0.24)';
  ctx.fillRect(cx - colHalfW + 1, ladderTop + 1, colHalfW * 2 - 2, Math.max(0, thrY - ladderTop));

  const fillH = ladderH * norm;
  if (fillH > 1) {
    ctx.fillStyle = activeCol;
    ctx.fillRect(cx - colHalfW + 1.5, ladderBot - fillH, colHalfW * 2 - 3, fillH);
  }

  // Symmetric stepped Lunar-Lander vernier rungs
  const rungs = 8;
  for (let i = 0; i <= rungs; i++) {
    const f = i / rungs;
    const ry = ladderBot - f * ladderH;
    const isMajor = i % 2 === 0;
    const span = isMajor ? 13 : 7;
    const lit = f <= norm + 0.02;
    ctx.strokeStyle = lit ? activeCol : 'rgba(82, 184, 114, 0.34)';
    ctx.lineWidth = isMajor ? 1.9 : 1.1;
    ctx.beginPath();
    ctx.moveTo(cx - colHalfW - span, ry);
    ctx.lineTo(cx - colHalfW - 1, ry);
    ctx.moveTo(cx + colHalfW + 1, ry);
    ctx.lineTo(cx + colHalfW + span, ry);
    ctx.stroke();
  }

  // Danger tripwire marker line + right tag
  ctx.strokeStyle = THEME.ALERT_RED_STROKE;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx - colHalfW - 15, thrY);
  ctx.lineTo(cx + colHalfW + 15, thrY);
  ctx.stroke();
  if (rect.width >= 106) {
    ctx.font = font('micro', 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.ALERT_RED_TEXT;
    drawEllipsizedText(ctx, props.dangerLabel, cx + colHalfW + 17, thrY, Math.max(24, rect.x + rect.width - (cx + colHalfW + 19)));
  }

  // Bright horizontal live datum pointer
  const bugY = ladderBot - fillH;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 16, bugY);
  ctx.lineTo(cx + 16, bugY);
  ctx.stroke();

  // Bottom readout + alarm pill
  ctx.textAlign = 'center';
  ctx.font = font('data', 13);
  ctx.fillStyle = activeCol;
  drawEllipsizedText(ctx, props.valueText, cx, rect.y + rect.height - 25, rect.width - 8);

  ctx.font = font('micro', 12);
  ctx.fillStyle = props.isAlarm ? '#FFE4DE' : THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, props.statusText, cx, rect.y + rect.height - 10, rect.width - 8);

  ctx.restore();
}

// =============================================================================
// 15. 4x4 30D CROSS-ASSET CORRELATION MATRIX HEATMAP (TAB 5)
// =============================================================================

export interface CorrelationMatrixProps {
  labels: readonly string[]; // ['BTC', 'QQQ', 'GLD', 'USD']
  matrix: readonly (readonly (number | null)[])[]; // 4x4 Pearson r in [-1, 1]
  windowDays: number;
  regimeTag: string;
}

export function drawCorrelationMatrixHeatmap(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: CorrelationMatrixProps
): void {
  const labels = props.labels;
  const n = labels.length;
  if (n === 0) return;

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const leftColW = 36;
  const topHdrH = 18;
  const footH = 18;
  const gridX = rect.x + leftColW + 2;
  const gridY = rect.y + topHdrH + 2;
  const gridW = Math.max(80, rect.width - leftColW - 8);
  const gridH = Math.max(60, rect.height - topHdrH - footH - 6);
  const gap = 3;
  const cellW = (gridW - gap * (n - 1)) / n;
  const cellH = (gridH - gap * (n - 1)) / n;

  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';

  // Column & Row headers
  for (let i = 0; i < n; i++) {
    const cx = gridX + i * (cellW + gap) + cellW * 0.5;
    const cy = gridY + i * (cellH + gap) + cellH * 0.5;
    ctx.textAlign = 'center';
    ctx.fillStyle = i === 0 ? THEME.ACCENT_AMBER_HI : THEME.TEXT_SECONDARY;
    ctx.fillText(labels[i], cx, rect.y + 10);

    ctx.textAlign = 'right';
    ctx.fillText(labels[i], gridX - 5, cy);
  }

  // Matrix cells with luminance + diagonal hatching for negative correlations (Amber-CRT safe!)
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = gridX + c * (cellW + gap);
      const y = gridY + r * (cellH + gap);
      const raw = props.matrix[r]?.[c] ?? null;
      const isDiag = r === c;

      if (isDiag) {
        ctx.fillStyle = 'rgba(18, 42, 26, 0.55)';
        ctx.fillRect(x, y, cellW, cellH);
        ctx.strokeStyle = 'rgba(28, 92, 49, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
        ctx.textAlign = 'center';
        ctx.font = font('micro', 12);
        ctx.fillStyle = THEME.TEXT_MUTED;
        ctx.fillText('1.00', x + cellW * 0.5, y + cellH * 0.5 + 0.5);
        continue;
      }

      const v = raw !== null && Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : null;
      const absV = v !== null ? Math.abs(v) : 0;

      if (v === null) {
        ctx.fillStyle = 'rgba(6, 14, 9, 0.85)';
      } else if (v >= 0) {
        const a = 0.08 + absV * 0.52;
        ctx.fillStyle = absV >= 0.55 ? `rgba(255, 176, 0, ${a.toFixed(3)})` : `rgba(68, 255, 119, ${a.toFixed(3)})`;
      } else {
        const a = 0.08 + absV * 0.52;
        ctx.fillStyle = `rgba(76, 238, 255, ${a.toFixed(3)})`;
      }
      ctx.fillRect(x, y, cellW, cellH);

      // Subtle diagonal hatching inside negative cells so sign is unmistakable on monochrome Amber CRT
      if (v !== null && v < -0.15) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 1, y + 1, cellW - 2, cellH - 2);
        ctx.clip();
        ctx.strokeStyle = 'rgba(76, 238, 255, 0.22)';
        ctx.lineWidth = 1;
        for (let d = -cellH; d < cellW + cellH; d += 7) {
          ctx.beginPath();
          ctx.moveTo(x + d, y + cellH);
          ctx.lineTo(x + d + cellH, y);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.strokeStyle =
        v === null
          ? THEME.BORDER_SUBTLE
          : v >= 0.55
            ? THEME.ACCENT_AMBER
            : v <= -0.45
              ? THEME.ACCENT_CYAN
              : 'rgba(28, 92, 49, 0.65)';
      ctx.lineWidth = absV >= 0.5 ? 1.4 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);

      ctx.textAlign = 'center';
      ctx.font = font('data', 12);
      ctx.fillStyle =
        v === null
          ? THEME.TEXT_MUTED
          : absV >= 0.5
            ? '#FFFFFF'
            : v < 0
              ? THEME.ACCENT_CYAN
              : THEME.TEXT_BRIGHT;
      const txt = v === null ? '--' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
      drawEllipsizedText(ctx, txt, x + cellW * 0.5, y + cellH * 0.5 + 0.5, cellW - 4);
    }
  }

  // Footer regime summary
  const fy = rect.y + rect.height - 9;
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.fillText(`${props.windowDays}D PEARSON`, rect.x + 6, fy);
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.ACCENT_AMBER_HI;
  drawEllipsizedText(ctx, props.regimeTag, rect.x + rect.width - 6, fy, rect.width * 0.62);

  ctx.restore();
}
