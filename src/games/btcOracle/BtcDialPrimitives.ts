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
  // Full track stays dimly backlit by zone (Cowen-dial standard) so the full 0-100 scale is instant!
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
    ctx.globalAlpha = lit ? 0.92 : 0.24;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Inner CAD ring & explicit vernier ticks (0, 20, 40, 60, 80, 100)
  const tickR0 = outerR - arcW - 4;
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, tickR0 - 1, startRad, endRad);
  ctx.stroke();

  for (let i = 0; i <= 20; i++) {
    const f = i / 20;
    const a = startRad + f * sweepRad;
    const major = i % 4 === 0; // 0, 20, 40, 60, 80, 100
    const isZoneBoundary = i === 8 || i === 12; // 40 & 60 regime gates!
    const len = isZoneBoundary ? 8.5 : major ? 7 : 3.5;
    ctx.strokeStyle = isZoneBoundary ? '#FFFFFF' : major ? THEME.TEXT_BRIGHT : THEME.TEXT_MUTED;
    ctx.lineWidth = isZoneBoundary ? 1.8 : major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * tickR0, cy + Math.sin(a) * tickR0);
    ctx.lineTo(cx + Math.cos(a) * (tickR0 - len), cy + Math.sin(a) * (tickR0 - len));
    ctx.stroke();

    const isBottomEnd = i === 0 || i === 20;
    if (major && outerR >= 66 && (!isBottomEnd || outerR >= 98)) {
      const lr = tickR0 - (outerR >= 98 ? 15 : 13);
      ctx.font = font('micro', 12);
      ctx.fillStyle = isZoneBoundary ? THEME.TEXT_BRIGHT : THEME.TEXT_SECONDARY;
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
      const trackH = Math.max(6, Math.min(10, rowH - 18));
      if (trackH >= 5 && trackY + trackH <= by + bh) {
        drawRegimeScoreRuler(ctx, bx, trackY, bw, trackH, p.score);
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

  // Row 2: Segmented Backlit Zone Ruler (0..40 Red | 40..60 Amber | 60..100 Green) + Numeric Score
  const barY = sy + stanceH + 7;
  const barH = 9;
  const scoreTxt = `${Math.round(props.score)}/100`;
  ctx.font = font('data', 12);
  const scoreW = Math.ceil(ctx.measureText(scoreTxt).width) + 6;
  const trackW = Math.max(40, iw - scoreW);

  drawRegimeScoreRuler(ctx, ix, barY, trackW, barH, props.score);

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
    ctx.globalAlpha = isLit ? 0.78 + (tMid / Math.max(0.08, risk)) * 0.22 : 0.20;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Subtle outer corner zone cues when generous breathing room exists (never overlaps dial or numerals!)
  if (rect.width >= 232 && outerR >= 78 && cx - outerR - rect.x >= 26) {
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(76, 238, 255, 0.72)';
    ctx.fillText('VAL', rect.x + 4, cy + outerR * 0.54);
    ctx.fillStyle = 'rgba(68, 255, 119, 0.72)';
    ctx.fillText('ACC', rect.x + 4, cy - outerR * 0.56);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255, 176, 0, 0.72)';
    ctx.fillText('EXP', rect.x + rect.width - 4, cy - outerR * 0.56);
    ctx.fillStyle = 'rgba(255, 78, 56, 0.78)';
    ctx.fillText('TOP', rect.x + rect.width - 4, cy + outerR * 0.54);
  }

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
// 7. BACKLIT REGIME FLAG TILE PRIMITIVE (USED BY ALPHA ELEVATION LADDER)
// =============================================================================

export interface RegimeTileSpec {
  label: string;
  state: 'GO' | 'INFO' | 'CAUTION' | 'NOGO' | 'OFF';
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

  // Cowen-style translucent regime strata: >2x BULL green absorption zone + subtle red outflow wash below 0
  if (iss2Y > plotY) {
    ctx.fillStyle = 'rgba(68, 255, 119, 0.10)';
    ctx.fillRect(plotX, plotY, plotW, Math.max(0, Math.min(plotH, iss2Y - plotY)));
  }
  if (zeroY < plotY + plotH) {
    ctx.fillStyle = 'rgba(255, 68, 56, 0.07)';
    ctx.fillRect(plotX, Math.max(plotY, zeroY), plotW, Math.max(0, plotY + plotH - Math.max(plotY, zeroY)));
  }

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

  const maxAbs = Math.max(1e-4, safeNum(props.maxAbs, 5));
  const compact = rect.width < 250;
  const headerH = 16;
  const scaleFootH = 15;
  const labelW = compact ? 48 : 58;
  const valW = compact ? 48 : 56;
  const trackX = rect.x + labelW + 4;
  const trackW = Math.max(60, rect.width - labelW - valW - 8);
  const zeroX = trackX + Math.round(trackW * 0.5);
  const xAt = (v: number) => {
    const c = Math.max(-maxAbs, Math.min(maxAbs, v));
    return zeroX + (c / maxAbs) * (trackW * 0.5);
  };

  const bodyTop = rect.y + headerH + 2;
  const availBodyH = Math.max(36, rect.height - headerH - scaleFootH - 4);
  const rowStep = Math.max(18, Math.floor(availBodyH / rows.length));

  ctx.save();
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  const leftHdr = rect.width < 225 ? 'IMPULSE' : props.title;
  const rightHdr = rect.width < 225 ? 'DRAIN ◂▸ TAIL' : 'DRAIN ◄ 0 ► TAILWIND';
  const rightHdrW = Math.min(Math.floor(rect.width * 0.56), Math.ceil(ctx.measureText(rightHdr).width) + 4);
  const leftHdrMaxW = Math.max(36, rect.width - rightHdrW - 8);
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_MUTED;
  drawEllipsizedText(ctx, leftHdr, rect.x, rect.y + 8, leftHdrMaxW);
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.TEXT_SECONDARY;
  drawEllipsizedText(ctx, rightHdr, rect.x + rect.width, rect.y + 8, rightHdrW);

  // Permanent backlit zone boundaries along -maxAbs..+maxAbs (DRAIN < -1.5% red | FLAT amber | TAILWIND > +2% green)
  const drainGate = -Math.min(maxAbs * 0.6, 1.5);
  const tailGate = Math.min(maxAbs * 0.6, 2.0);
  const segCount = Math.max(16, Math.min(28, Math.floor(trackW / 5)));

  rows.forEach((r, idx) => {
    const ry = bodyTop + idx * rowStep;
    const showSubLine = Boolean(r.subValue && rowStep >= 34);
    const barH = showSubLine
      ? Math.max(11, Math.min(15, rowStep - 19))
      : Math.max(11, Math.min(16, rowStep - 5));
    const barY = showSubLine ? ry + 2 : ry + Math.round((rowStep - barH) * 0.5);
    const midY = barY + barH * 0.5;

    ctx.font = font('micro', 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    drawEllipsizedText(ctx, r.label, rect.x, midY, labelW);

    ctx.fillStyle = '#020805';
    ctx.fillRect(trackX, barY, trackW, barH);

    const hasVal = r.value !== null && Number.isFinite(r.value);
    const val = hasVal ? Math.max(-maxAbs, Math.min(maxAbs, r.value!)) : 0;
    const valCol = !hasVal
      ? THEME.TEXT_MUTED
      : val >= tailGate
        ? THEME.TEXT_PRIMARY
        : val <= drainGate
          ? THEME.ALERT_RED_TEXT
          : val >= 0
            ? THEME.TEXT_BRIGHT
            : THEME.ACCENT_AMBER_HI;

    const segStep = (trackW - 4) / segCount;
    for (let s = 0; s < segCount; s++) {
      const fMid = (s + 0.5) / segCount;
      const sVal = -maxAbs + fMid * (maxAbs * 2);
      const zoneCol =
        sVal <= drainGate
          ? THEME.ALERT_RED_TEXT
          : sVal >= tailGate
            ? THEME.TEXT_PRIMARY
            : THEME.ACCENT_AMBER;
      const isLit =
        hasVal &&
        ((val >= 0 && sVal >= 0 && sVal <= val) || (val < 0 && sVal <= 0 && sVal >= val));
      ctx.fillStyle = zoneCol;
      ctx.globalAlpha = isLit ? 0.92 : 0.22;
      ctx.fillRect(trackX + 2 + s * segStep, barY + 2, Math.max(1.5, segStep - 1.5), barH - 4);
    }
    ctx.globalAlpha = 1;

    // Gate divider notches & glowing needle at live value
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(trackX + 0.5, barY + 0.5, trackW - 1, barH - 1);

    if (hasVal) {
      const nx = xAt(val);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(nx, barY - 1);
      ctx.lineTo(nx, barY + barH + 1);
      ctx.stroke();
    }

    ctx.font = font('data', 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = valCol;
    const txt = r.valueText ?? (hasVal ? `${val > 0 ? '+' : ''}${val.toFixed(1)}${props.unitSuffix ?? '%'}` : '--');
    drawEllipsizedText(ctx, txt, rect.x + rect.width, midY, valW);

    if (showSubLine && r.subValue) {
      ctx.font = font('micro', 12);
      ctx.textAlign = 'right';
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, r.subValue, rect.x + rect.width, barY + barH + 9, rect.width - 4);
    }
  });

  // Zero centerline across both rows
  const gridBot = bodyTop + rows.length * rowStep - 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(zeroX + 0.5, bodyTop - 1);
  ctx.lineTo(zeroX + 0.5, gridBot);
  ctx.stroke();

  // Explicit calibrated bottom scale ticks (-5%, -1.5%, 0%, +2%, +5%) with strict anti-collision spacing around 0%
  const tickSpecs = [
    { val: -maxAbs, lbl: `-${Math.round(maxAbs)}%` },
    { val: drainGate, lbl: `${drainGate.toFixed(1)}%` },
    { val: 0, lbl: '0%' },
    { val: tailGate, lbl: `+${Math.round(tailGate)}%` },
    { val: maxAbs, lbl: `+${Math.round(maxAbs)}%` },
  ];
  const tickY = rect.y + rect.height - 6;
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  let lastTickRight = -Infinity;
  const zeroHalfW = Math.ceil(ctx.measureText('0%').width * 0.5) + 8;
  const rightEdgeW = Math.ceil(ctx.measureText(`+${Math.round(maxAbs)}%`).width) + 6;
  for (const tk of tickSpecs) {
    const px = xAt(tk.val);
    const isZero = tk.val === 0;
    const isLeftEdge = tk.val === -maxAbs;
    const isRightEdge = tk.val === maxAbs;
    const tw = Math.ceil(ctx.measureText(tk.lbl).width);
    const align: CanvasTextAlign = isLeftEdge ? 'left' : isRightEdge ? 'right' : 'center';
    const leftEdge = isLeftEdge ? px : isRightEdge ? px - tw : px - tw * 0.5;
    const rightEdge = isLeftEdge ? px + tw : isRightEdge ? px : px + tw * 0.5;

    if (!isLeftEdge && !isRightEdge && !isZero) {
      if (leftEdge < lastTickRight + 6) continue;
      if (rightEdge > zeroX - zeroHalfW && leftEdge < zeroX + zeroHalfW) continue;
      if (rightEdge > xAt(maxAbs) - rightEdgeW) continue;
    }
    if (isZero && leftEdge < lastTickRight + 4) continue;

    lastTickRight = rightEdge;
    ctx.textAlign = align;
    ctx.fillStyle = isZero ? '#FFFFFF' : THEME.TEXT_MUTED;
    ctx.fillText(tk.lbl, px, tickY);
  }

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
  const footH = rect.height >= 176 ? 34 : 20;
  const gridX = rect.x + leftColW + 2;
  const gridY = rect.y + topHdrH + 2;
  const gridW = Math.max(80, rect.width - leftColW - 8);
  const gridH = Math.max(58, rect.height - topHdrH - footH - 6);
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

  // Footer: Visual Correlation Scale Legend (-1.0 INVERSE ▒▒   0.0 INDEP   ██ +1.0 LOCKSTEP) + Regime Tag
  const showTwoRowFoot = footH >= 32;
  if (showTwoRowFoot) {
    const legY = rect.y + rect.height - 25;
    const swH = 9;
    const swW = 12;
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';

    // Left: -1.0 INVERSE hatched cyan swatch
    ctx.fillStyle = 'rgba(76, 238, 255, 0.48)';
    ctx.fillRect(rect.x + 6, legY - swH * 0.5, swW, swH);
    ctx.strokeStyle = THEME.ACCENT_CYAN;
    ctx.lineWidth = 1;
    ctx.strokeRect(rect.x + 6.5, legY - swH * 0.5 + 0.5, swW - 1, swH - 1);
    ctx.beginPath();
    ctx.moveTo(rect.x + 8, legY + swH * 0.5 - 1);
    ctx.lineTo(rect.x + 15, legY - swH * 0.5 + 1);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.ACCENT_CYAN;
    drawEllipsizedText(ctx, '-1.0 INV', rect.x + 22, legY, rect.width * 0.30);

    // Center: 0.0 INDEP
    ctx.textAlign = 'center';
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.fillText('0.0 INDEP', rect.x + rect.width * 0.5, legY);

    // Right: +1.0 LOCKSTEP solid amber swatch
    ctx.fillStyle = 'rgba(255, 176, 0, 0.72)';
    ctx.fillRect(rect.x + rect.width - 6 - swW, legY - swH * 0.5, swW, swH);
    ctx.strokeStyle = THEME.ACCENT_AMBER_HI;
    ctx.strokeRect(rect.x + rect.width - 5.5 - swW, legY - swH * 0.5 + 0.5, swW - 1, swH - 1);

    ctx.textAlign = 'right';
    ctx.fillStyle = THEME.ACCENT_AMBER_HI;
    drawEllipsizedText(ctx, '+1.0 LOCK', rect.x + rect.width - 22, legY, rect.width * 0.30);
  }

  const fy = rect.y + rect.height - 9;
  ctx.font = font('micro', 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.TEXT_MUTED;
  ctx.fillText(
    showTwoRowFoot ? `${props.windowDays}D PEARSON` : '-1 INV ▒ 0 ▒ +1 LOCK',
    rect.x + 6,
    fy
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.ACCENT_AMBER_HI;
  drawEllipsizedText(ctx, props.regimeTag, rect.x + rect.width - 6, fy, rect.width * 0.56);

  ctx.restore();
}

// =============================================================================
// 16. SHARED REGIME SCORE RULER (0..40 RED | 40..60 AMBER | 60..100 GREEN)
// =============================================================================

function drawRegimeScoreRuler(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  score0to100: number
): void {
  const score = Math.max(0, Math.min(100, safeNum(score0to100, 50)));
  const segs = Math.max(20, Math.min(30, Math.floor(w / 6)));
  const segStep = (w - 4) / segs;

  ctx.save();
  ctx.fillStyle = '#020805';
  ctx.fillRect(x, y, w, h);

  for (let s = 0; s < segs; s++) {
    const midScore = ((s + 0.5) / segs) * 100;
    const zCol = getRegimeColor(midScore);
    const lit = (s / segs) * 100 <= score + 0.5;
    ctx.fillStyle = zCol;
    ctx.globalAlpha = lit ? 0.92 : 0.22;
    ctx.fillRect(x + 2 + s * segStep, y + 1.5, Math.max(1.5, segStep - 1.5), Math.max(2, h - 3));
  }
  ctx.globalAlpha = 1;

  // Crisp 40 & 60 threshold boundary notches
  const x40 = Math.round(x + 2 + (w - 4) * 0.4) + 0.5;
  const x60 = Math.round(x + 2 + (w - 4) * 0.6) + 0.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x40, y);
  ctx.lineTo(x40, y + h);
  ctx.moveTo(x60, y);
  ctx.lineTo(x60, y + h);
  ctx.stroke();

  // Frame
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.65)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  // Luminous cursor pip right at score
  const cx = x + 2 + (w - 4) * (score / 100);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(Math.round(cx - 1.5), y - 1, 3, h + 2);
  ctx.restore();
}

// =============================================================================
// 17. UNIVERSAL CALIBRATED HORIZONTAL SEGMENTED ZONE RAIL
//     (PERP FUNDING, OI/MCAP, 25D SKEW, IV SPREAD, MVRV, COLD STORAGE, CB PREM, STABLECOINS)
// =============================================================================

export interface ZoneRailSegment {
  from: number;
  to: number;
  color: string;
  label?: string;
  hatched?: boolean;
}

export interface ZoneRailTick {
  val: number;
  label: string;
  emphasis?: boolean;
}

export interface ZoneRailPip {
  label: string;
  value: number;
  color?: string;
}

export interface SegmentedZoneRailProps {
  value: number | null;
  minVal: number;
  maxVal: number;
  /** Fill origin (default minVal; pass 0 for zero-centered rails!) */
  origin?: number;
  zones: readonly ZoneRailSegment[];
  ticks: readonly ZoneRailTick[];
  pips?: readonly ZoneRailPip[];
  showZoneLabels?: boolean;
  segments?: number;
}

export function drawSegmentedZoneRail(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: SegmentedZoneRailProps
): void {
  const minV = safeNum(props.minVal, 0);
  const maxV = Math.max(minV + 1e-4, safeNum(props.maxVal, 100));
  const origin = props.origin !== undefined ? Math.max(minV, Math.min(maxV, props.origin)) : minV;
  const hasVal = props.value !== null && Number.isFinite(props.value);
  const clampedVal = hasVal ? Math.max(minV, Math.min(maxV, props.value!)) : origin;

  const padX = 4;
  const barX = rect.x + padX;
  const barW = Math.max(48, rect.width - padX * 2);
  const xAt = (v: number): number => {
    const t = clamp01((v - minV) / (maxV - minV));
    return barX + t * barW;
  };

  const hasPips = Boolean(props.pips && props.pips.length > 0 && rect.height >= 52);
  const showZoneHdr = Boolean(props.showZoneLabels !== false && rect.height >= 40 && !hasPips);
  const topH = hasPips ? 17 : showZoneHdr ? 14 : 4;
  const botH = 15;
  const barY = rect.y + topH;
  const barH = Math.max(10, Math.min(18, rect.height - topH - botH - 2));

  ctx.save();

  // Optional Zone Semantic Micro-Labels cleanly above the rail
  if (showZoneHdr) {
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    for (const z of props.zones) {
      if (!z.label) continue;
      const x0 = xAt(z.from);
      const x1 = xAt(z.to);
      const zw = x1 - x0;
      if (zw < 34) continue;
      ctx.fillStyle = z.color;
      ctx.globalAlpha = 0.88;
      drawEllipsizedText(ctx, z.label, (x0 + x1) * 0.5, rect.y + 7, zw - 4);
    }
    ctx.globalAlpha = 1;
  }

  // Optional Live Exchange Dispersion Pips Rail (e.g. HYP, GAT, BIT, OKX, DER)
  if (hasPips && props.pips) {
    const pipRailY = rect.y + 8;
    const sorted = [...props.pips]
      .filter((p) => Number.isFinite(p.value))
      .sort((a, b) => a.value - b.value);

    // Anti-collision horizontal stagger for pip labels
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    let prevRightX = barX - 2;
    for (const p of sorted) {
      const px = xAt(p.value);
      const col = p.color ?? THEME.ACCENT_CYAN;
      // Marker dot right above the rail
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, barY - 3, 2.6, 0, Math.PI * 2);
      ctx.fill();

      const tw = Math.ceil(ctx.measureText(p.label).width);
      let tx = px - tw * 0.5;
      if (tx < prevRightX + 3) tx = prevRightX + 3;
      if (tx + tw <= barX + barW + 2) {
        ctx.textAlign = 'left';
        ctx.fillStyle = col;
        ctx.fillText(p.label, tx, pipRailY - 1);
        prevRightX = tx + tw;
      }
    }
  }

  // Recessed LED track shell
  ctx.fillStyle = '#020805';
  ctx.fillRect(barX, barY, barW, barH);

  // Diagonal hazard hatching behind hatched danger zones
  for (const z of props.zones) {
    if (!z.hatched) continue;
    const zx0 = xAt(z.from);
    const zx1 = xAt(z.to);
    const zw = zx1 - zx0;
    if (zw < 4) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(zx0, barY + 1, zw, barH - 2);
    ctx.clip();
    ctx.strokeStyle = z.color;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.2;
    for (let d = -barH; d < zw + barH; d += 6) {
      ctx.beginPath();
      ctx.moveTo(zx0 + d, barY + barH);
      ctx.lineTo(zx0 + d + barH, barY);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Segmented backlit LED cells (permanently dim-lit in zone color, brilliantly lit origin -> value!)
  const segCount = props.segments ?? Math.max(20, Math.min(44, Math.floor(barW / 6)));
  const segStep = (barW - 4) / segCount;
  const loLit = Math.min(origin, clampedVal);
  const hiLit = Math.max(origin, clampedVal);

  const findZoneColor = (v: number): string => {
    for (const z of props.zones) {
      if (v >= z.from && v <= z.to) return z.color;
    }
    return props.zones[props.zones.length - 1]?.color ?? THEME.TEXT_PRIMARY;
  };

  for (let s = 0; s < segCount; s++) {
    const fMid = (s + 0.5) / segCount;
    const sVal = minV + fMid * (maxV - minV);
    const zCol = findZoneColor(sVal);
    const isLit = hasVal && sVal >= loLit && sVal <= hiLit;
    ctx.fillStyle = zCol;
    ctx.globalAlpha = isLit ? 0.94 : 0.23;
    ctx.fillRect(barX + 2 + s * segStep, barY + 2, Math.max(1.5, segStep - 1.5), Math.max(3, barH - 4));
  }
  ctx.globalAlpha = 1;

  // Zone boundary dividers & zero hairline
  for (const z of props.zones) {
    if (z.from > minV + 1e-4 && z.from < maxV - 1e-4) {
      const bx = Math.round(xAt(z.from)) + 0.5;
      ctx.strokeStyle = Math.abs(z.from) < 1e-5 ? '#FFFFFF' : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = Math.abs(z.from) < 1e-5 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(bx, barY);
      ctx.lineTo(bx, barY + barH);
      ctx.stroke();
    }
  }
  if (origin > minV + 1e-4 && origin < maxV - 1e-4) {
    const ox = Math.round(xAt(origin)) + 0.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ox, barY - 1);
    ctx.lineTo(ox, barY + barH + 1);
    ctx.stroke();
  }

  // Track border
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.65)';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1);

  // Luminous live cursor needle + top caret
  if (hasVal) {
    const nx = xAt(clampedVal);
    const activeCol = findZoneColor(clampedVal);
    ctx.strokeStyle = activeCol;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(nx, barY - 2);
    ctx.lineTo(nx, barY + barH + 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(nx, barY - 2);
    ctx.lineTo(nx, barY + barH + 2);
    ctx.stroke();

    // Crisp pointer caret on top edge
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(nx, barY + 1);
    ctx.lineTo(nx - 4, barY - 4);
    ctx.lineTo(nx + 4, barY - 4);
    ctx.closePath();
    ctx.fill();
  }

  // Explicit Bottom Numeric Scale Ticks (anti-collision spaced!)
  const tickY = barY + barH + 10;
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  let lastLabelRight = -Infinity;
  const sortedTicks = [...props.ticks].sort((a, b) => a.val - b.val);
  for (let i = 0; i < sortedTicks.length; i++) {
    const tk = sortedTicks[i];
    const px = xAt(tk.val);
    const isFirst = i === 0;
    const isLast = i === sortedTicks.length - 1;
    const tw = Math.ceil(ctx.measureText(tk.label).width);

    // Tick notch
    ctx.strokeStyle = tk.emphasis ? '#FFFFFF' : 'rgba(130, 200, 150, 0.55)';
    ctx.lineWidth = tk.emphasis ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(px) + 0.5, barY + barH);
    ctx.lineTo(Math.round(px) + 0.5, barY + barH + 3);
    ctx.stroke();

    let drawX = px;
    let align: CanvasTextAlign = 'center';
    let leftEdge = px - tw * 0.5;
    let rightEdge = px + tw * 0.5;

    if (isFirst || leftEdge < barX) {
      drawX = barX;
      align = 'left';
      leftEdge = barX;
      rightEdge = barX + tw;
    } else if (isLast || rightEdge > barX + barW) {
      drawX = barX + barW;
      align = 'right';
      rightEdge = barX + barW;
      leftEdge = rightEdge - tw;
    }

    // Reserve room for last tick so interior ticks don't collide with it
    const lastTk = sortedTicks[sortedTicks.length - 1];
    const lastW = Math.ceil(ctx.measureText(lastTk.label).width);
    const maxAllowedRight = isLast ? barX + barW + 2 : barX + barW - lastW - 6;

    if (!isFirst && leftEdge < lastLabelRight + 5) continue;
    if (!isLast && rightEdge > maxAllowedRight) continue;

    lastLabelRight = rightEdge;
    ctx.textAlign = align;
    ctx.fillStyle = tk.emphasis ? '#FFFFFF' : THEME.TEXT_MUTED;
    ctx.fillText(tk.label, drawX, tickY);
  }

  ctx.restore();
}

// =============================================================================
// 18. DUAL-COLUMN VERTICAL ALPHA ELEVATION LADDER + TRIGGER FLAGS (TAB 2A)
//     (REPLACES CRYPTIC RED ATTITUDE CIRCLE — INSTANT 0.3s COMPREHENSION!)
// =============================================================================

export interface AlphaElevationLadderProps {
  sharpe1y: number;
  sortino1y: number;
  tiles: readonly RegimeTileSpec[];
}

export function drawAlphaElevationLadder(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: AlphaElevationLadderProps
): void {
  const sharpe = safeNum(props.sharpe1y, 0);
  const sortino = safeNum(props.sortino1y, 0);

  ctx.save();
  ctx.fillStyle = 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const sideBySide = rect.width >= 215;
  const ladderW = sideBySide ? Math.round(rect.width * 0.58) : rect.width;
  const ladderH = sideBySide ? rect.height : Math.max(96, Math.round(rect.height * 0.60));

  // Ladder plot bounds (-2.0 to +3.0)
  const minV = -2.0;
  const maxV = 3.0;
  const tickAxisW = 24;
  const showStrataTags = ladderW >= 150;
  const tagAxisW = showStrataTags ? 46 : 4;
  const plotX = rect.x + tickAxisW + 4;
  const plotY = rect.y + 18;
  const plotW = Math.max(44, ladderW - tickAxisW - tagAxisW - 8);
  const plotH = Math.max(48, ladderH - 46);
  const yAt = (v: number): number => {
    const c = Math.max(minV, Math.min(maxV, v));
    return plotY + ((maxV - c) / (maxV - minV)) * plotH;
  };

  // Ladder header
  ctx.font = font('micro', 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = THEME.ACCENT_CYAN;
  drawEllipsizedText(ctx, 'ALPHA LADDER (1Y)', rect.x + ladderW * 0.5, rect.y + 9, ladderW - 8);

  // Translucent horizontal regime strata across -2.0 -> +3.0
  const strata: ReadonlyArray<{ from: number; to: number; fill: string; col: string; tag: string }> = [
    { from: 2.0, to: 3.0, fill: 'rgba(76, 238, 255, 0.14)', col: THEME.ACCENT_CYAN, tag: 'ELITE' },
    { from: 1.0, to: 2.0, fill: 'rgba(68, 255, 119, 0.12)', col: THEME.TEXT_PRIMARY, tag: 'STRG' },
    { from: 0.0, to: 1.0, fill: 'rgba(255, 176, 0, 0.11)', col: THEME.ACCENT_AMBER_HI, tag: 'WEAK' },
    { from: -2.0, to: 0.0, fill: 'rgba(255, 68, 56, 0.13)', col: THEME.ALERT_RED_TEXT, tag: 'LOSS' },
  ];

  for (const st of strata) {
    const yTop = yAt(st.to);
    const yBot = yAt(st.from);
    ctx.fillStyle = st.fill;
    ctx.fillRect(plotX, yTop, plotW, Math.max(1, yBot - yTop));
    if (showStrataTags && yBot - yTop >= 14) {
      ctx.font = font('micro', 12);
      ctx.textAlign = 'left';
      ctx.fillStyle = st.col;
      ctx.globalAlpha = 0.82;
      drawEllipsizedText(ctx, st.tag, plotX + plotW + 3, (yTop + yBot) * 0.5, tagAxisW - 2);
      ctx.globalAlpha = 1;
    }
  }

  // Left numeric scale ticks (+3, +2, +1, 0, -1, -2) + horizontal hairline rules
  const scaleTicks = [3, 2, 1, 0, -1, -2];
  let lastTickY = -Infinity;
  ctx.font = font('micro', 12);
  for (const tv of scaleTicks) {
    const py = yAt(tv);
    const isZero = tv === 0;
    ctx.strokeStyle = isZero ? 'rgba(255, 228, 143, 0.85)' : 'rgba(28, 92, 49, 0.30)';
    ctx.lineWidth = isZero ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(plotX, Math.round(py) + 0.5);
    ctx.lineTo(plotX + plotW, Math.round(py) + 0.5);
    ctx.stroke();

    if (isZero || py - lastTickY >= 14) {
      lastTickY = py;
      ctx.textAlign = 'right';
      ctx.fillStyle = isZero ? '#FFFFFF' : THEME.TEXT_MUTED;
      ctx.fillText(tv > 0 ? `+${tv}` : `${tv}`, plotX - 3, py);
    }
  }

  // Two side-by-side segmented vertical LED columns (SHP and SRT) lighting UP or DOWN from 0.0!
  const zeroY = yAt(0);
  const colGap = Math.max(6, Math.round(plotW * 0.12));
  const colW = Math.max(14, Math.min(28, Math.floor((plotW - colGap * 3) * 0.5)));
  const totalColsW = colW * 2 + colGap;
  const col0X = plotX + Math.round((plotW - totalColsW) * 0.5);

  const cols = [
    { label: 'SHP', val: sharpe, x: col0X },
    { label: 'SRT', val: sortino, x: col0X + colW + colGap },
  ];

  const ledCount = Math.max(12, Math.min(22, Math.floor(plotH / 6)));
  const ledStep = plotH / ledCount;

  for (const c of cols) {
    const clamped = Math.max(minV, Math.min(maxV, c.val));
    const valY = yAt(clamped);
    const loV = Math.min(0, clamped);
    const hiV = Math.max(0, clamped);
    const activeCol =
      c.val >= 2.0
        ? THEME.ACCENT_CYAN
        : c.val >= 1.0
          ? THEME.TEXT_PRIMARY
          : c.val >= 0
            ? THEME.ACCENT_AMBER_HI
            : THEME.ALERT_RED_TEXT;

    // Column recessed bezel
    ctx.fillStyle = 'rgba(2, 8, 5, 0.72)';
    ctx.fillRect(c.x, plotY, colW, plotH);

    for (let s = 0; s < ledCount; s++) {
      const fMid = (s + 0.5) / ledCount; // 0 = top (+3), 1 = bottom (-2)
      const sVal = maxV - fMid * (maxV - minV);
      const zCol =
        sVal >= 2.0
          ? THEME.ACCENT_CYAN
          : sVal >= 1.0
            ? THEME.TEXT_PRIMARY
            : sVal >= 0
              ? THEME.ACCENT_AMBER
              : THEME.ALERT_RED_TEXT;
      const isLit = sVal >= loV && sVal <= hiV;
      ctx.fillStyle = zCol;
      ctx.globalAlpha = isLit ? 0.94 : 0.16;
      ctx.fillRect(c.x + 2, plotY + s * ledStep + 1, Math.max(4, colW - 4), Math.max(2, ledStep - 2));
    }
    ctx.globalAlpha = 1;

    ctx.strokeStyle = 'rgba(28, 92, 49, 0.60)';
    ctx.lineWidth = 1;
    ctx.strokeRect(c.x + 0.5, plotY + 0.5, colW - 1, plotH - 1);

    // Bright tip cap at live value
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(c.x - 1, Math.round(valY) - 1, colW + 2, 2.5);

    // 2-line stacked readout cleanly centered under each column (SHP / -1.1 and SRT / -1.4 — zero horizontal collision!)
    const footY1 = plotY + plotH + 9;
    const footY2 = plotY + plotH + 21;
    const colReadMaxW = Math.max(colW + colGap - 2, 34);
    ctx.font = font('micro', 12);
    ctx.textAlign = 'center';
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    drawEllipsizedText(ctx, c.label, c.x + colW * 0.5, footY1, colReadMaxW);
    ctx.fillStyle = activeCol;
    drawEllipsizedText(
      ctx,
      `${c.val >= 0 ? '+' : ''}${c.val.toFixed(1)}`,
      c.x + colW * 0.5,
      footY2,
      colReadMaxW
    );
  }

  // Re-stroke zero breakeven bar crisply over columns
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(plotX, Math.round(zeroY) + 0.5);
  ctx.lineTo(plotX + plotW, Math.round(zeroY) + 0.5);
  ctx.stroke();

  // Plot outline
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotX + 0.5, plotY + 0.5, plotW - 1, plotH - 1);

  // Right Side: 4 Stacked Backlit Aerospace Trigger Flags
  const tx0 = sideBySide ? rect.x + ladderW + 3 : rect.x + 5;
  const ty0 = sideBySide ? rect.y + 8 : rect.y + ladderH + 2;
  const twArea = sideBySide ? Math.max(54, rect.width - ladderW - 8) : rect.width - 10;
  const thArea = sideBySide ? rect.height - 16 : Math.max(40, rect.height - ladderH - 6);
  const gap = 5;
  const tiles = props.tiles.slice(0, 4);

  if (sideBySide) {
    const rowH = Math.max(18, Math.floor((thArea - gap * (tiles.length - 1)) / Math.max(1, tiles.length)));
    tiles.forEach((t, idx) => {
      drawRegimeTile(ctx, { x: tx0, y: ty0 + idx * (rowH + gap), width: twArea, height: rowH }, t);
    });
  } else {
    const colW2 = Math.floor((twArea - gap) / 2);
    const rowH2 = Math.floor((thArea - gap) / 2);
    tiles.forEach((t, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const w = col === 1 ? twArea - colW2 - gap : colW2;
      drawRegimeTile(ctx, { x: tx0 + col * (colW2 + gap), y: ty0 + row * (rowH2 + gap), width: w, height: rowH2 }, t);
    });
  }

  ctx.restore();
}

// =============================================================================
// 19. PROPORTIONAL 5-VENUE STACKED OI BAR (TAB 2B)
// =============================================================================

export interface VenueStackItem {
  label: string;
  oiUsd: number;
}

const VENUE_PALETTE = [
  THEME.ACCENT_CYAN,
  THEME.TEXT_PRIMARY,
  THEME.ACCENT_AMBER_HI,
  '#A6FFCC',
  '#FF9B6A',
] as const;

export function drawProportionalVenueStack(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  venues: readonly VenueStackItem[]
): void {
  const valid = [...venues].filter((v) => Number.isFinite(v.oiUsd) && v.oiUsd > 0).sort((a, b) => b.oiUsd - a.oiUsd);
  const total = valid.reduce((acc, v) => acc + v.oiUsd, 0);

  ctx.save();
  ctx.fillStyle = 'rgba(2, 9, 5, 0.92)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  if (valid.length === 0 || total <= 0) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SYNCING VENUE OI SHARES...', rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    ctx.restore();
    return;
  }

  const showLegend = rect.height >= 36;
  const barX = rect.x + 4;
  const barY = rect.y + 4;
  const barW = Math.max(40, rect.width - 8);
  const barH = showLegend ? Math.max(12, Math.min(18, rect.height - 22)) : Math.max(10, rect.height - 8);

  let curX = barX;
  valid.forEach((v, idx) => {
    const share = v.oiUsd / total;
    const sw = idx === valid.length - 1 ? Math.max(2, barX + barW - curX) : Math.max(2, Math.round(share * barW));
    const col = VENUE_PALETTE[idx % VENUE_PALETTE.length];

    ctx.fillStyle = col;
    ctx.globalAlpha = 0.34;
    ctx.fillRect(curX, barY, Math.max(1, sw - 1), barH);
    ctx.globalAlpha = 1;

    ctx.fillStyle = col;
    ctx.fillRect(curX, barY, Math.max(1, sw - 1), 2.5);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.strokeRect(curX + 0.5, barY + 0.5, Math.max(1, sw - 2), barH - 1);

    if (sw >= 54) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawEllipsizedText(ctx, `${v.label} ${Math.round(share * 100)}%`, curX + sw * 0.5, barY + barH * 0.5 + 1, sw - 4);
    } else if (sw >= 28) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawEllipsizedText(ctx, v.label, curX + sw * 0.5, barY + barH * 0.5 + 1, sw - 3);
    }
    curX += sw;
  });

  if (showLegend) {
    const ly = rect.y + rect.height - 8;
    ctx.font = font('micro', 12);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let lx = barX;
    for (let i = 0; i < valid.length; i++) {
      const v = valid[i];
      const col = VENUE_PALETTE[i % VENUE_PALETTE.length];
      const txt = `${v.label} ${Math.round((v.oiUsd / total) * 100)}%`;
      const tw = Math.ceil(ctx.measureText(txt).width);
      if (lx > barX && lx + tw + 12 > rect.x + rect.width - 4) break;
      ctx.fillStyle = col;
      ctx.fillRect(lx, ly - 3, 6, 6);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      ctx.fillText(txt, lx + 8, ly);
      lx += tw + 14;
    }
  }

  ctx.restore();
}

// =============================================================================
// 20. CALIBRATED VERTICAL STRATA SCALE COLUMN
//     (TAB 4 BANK RESERVES, TAB 4 SOFR-IORB, TAB 5 HY CREDIT + 4W VELOCITY BAR)
// =============================================================================

export interface VerticalStratumSpec {
  from: number;
  to: number;
  color: string;
  label?: string;
  hatched?: boolean;
}

export interface CalibratedVerticalScaleProps {
  title?: string;
  value: number;
  minVal: number;
  maxVal: number;
  strata: readonly VerticalStratumSpec[];
  ticks: readonly ZoneRailTick[];
  valueText: string;
  statusText?: string;
  isAlarm?: boolean;
  timeSec?: number;
  /** Optional bottom velocity tripwire bar (e.g. Tab 5 HY OAS 4W Δ 0 -> +50 BP) */
  velocityBar?: {
    label: string;
    value: number;
    maxVal: number;
    tripwireVal: number;
    valueText: string;
  };
}

export function drawCalibratedVerticalScale(
  ctx: CanvasRenderingContext2D,
  rect: ViewportRect,
  props: CalibratedVerticalScaleProps
): void {
  const minV = safeNum(props.minVal, 0);
  const maxV = Math.max(minV + 1e-4, safeNum(props.maxVal, 100));
  const val = Math.max(minV, Math.min(maxV, safeNum(props.value, minV)));
  const pulse = 0.5 + 0.5 * Math.sin((props.timeSec ?? 0) * 7.0);

  const findStratumColor = (v: number): string => {
    for (const st of props.strata) {
      if (v >= st.from && v <= st.to) return st.color;
    }
    return props.strata[props.strata.length - 1]?.color ?? THEME.TEXT_PRIMARY;
  };
  const activeCol = props.isAlarm ? THEME.ALERT_RED_TEXT : findStratumColor(val);

  ctx.save();
  ctx.fillStyle = props.isAlarm
    ? `rgba(48, 10, 8, ${(0.82 + pulse * 0.14).toFixed(3)})`
    : 'rgba(2, 9, 5, 0.94)';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = props.isAlarm ? THEME.ALERT_RED_STROKE : 'rgba(28, 92, 49, 0.58)';
  ctx.lineWidth = props.isAlarm ? 1.5 : 1.05;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

  const topPad = props.title ? 20 : 8;
  const velH = props.velocityBar ? 32 : 0;
  const footH = (props.statusText ? 42 : 26) + velH;
  const colTop = rect.y + topPad;
  const colBot = rect.y + rect.height - footH;
  const colH = Math.max(42, colBot - colTop);

  if (props.title) {
    ctx.font = font('micro', 12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = props.isAlarm ? '#FFE4DE' : THEME.ACCENT_AMBER_HI;
    drawEllipsizedText(ctx, props.title, rect.x + rect.width * 0.5, rect.y + 10, rect.width - 8);
  }

  // Dynamically measure left tick column & right zone-tag column
  ctx.font = font('micro', 12);
  let maxTickW = 28;
  for (const tk of props.ticks) {
    const w = Math.ceil(ctx.measureText(tk.label).width);
    if (w > maxTickW) maxTickW = w;
  }
  const tickColW = Math.min(44, maxTickW + 5);
  const showRightTags = rect.width >= tickColW + 66;
  const shaftW = Math.max(14, Math.min(22, Math.round(rect.width * 0.18)));
  const shaftX = rect.x + tickColW + 4;
  const yAt = (v: number): number => colTop + ((maxV - Math.max(minV, Math.min(maxV, v))) / (maxV - minV)) * colH;

  // Recessed vertical shaft
  ctx.fillStyle = '#020704';
  ctx.fillRect(shaftX, colTop, shaftW, colH);

  // Hatched danger strata wash inside shaft
  for (const st of props.strata) {
    const syTop = yAt(st.to);
    const syBot = yAt(st.from);
    const sh = Math.max(1, syBot - syTop);
    if (st.hatched) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(shaftX + 1, syTop, shaftW - 2, sh);
      ctx.clip();
      ctx.strokeStyle = st.color;
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = 1.2;
      for (let d = -shaftW; d < sh + shaftW; d += 6) {
        ctx.beginPath();
        ctx.moveTo(shaftX, syTop + d);
        ctx.lineTo(shaftX + shaftW, syTop + d - shaftW);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (showRightTags && st.label && sh >= 14) {
      ctx.font = font('micro', 12);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = st.color;
      ctx.globalAlpha = 0.88;
      const rightTagX = shaftX + shaftW + 6;
      drawEllipsizedText(ctx, st.label, rightTagX, (syTop + syBot) * 0.5, Math.max(24, rect.x + rect.width - rightTagX - 4));
      ctx.globalAlpha = 1;
    }
  }

  // Segmented LED rungs along the vertical column (dim-backlit by stratum, lit up to live val)
  const segCount = Math.max(14, Math.min(26, Math.floor(colH / 5)));
  const segStep = (colH - 4) / segCount;
  for (let s = 0; s < segCount; s++) {
    const fMid = (s + 0.5) / segCount; // 0 = bottom (minV), 1 = top (maxV)
    const sVal = minV + fMid * (maxV - minV);
    const sCol = findStratumColor(sVal);
    const isLit = sVal <= val + (maxV - minV) * 0.015;
    const sy = colBot - 2 - (s + 1) * segStep;
    ctx.fillStyle = sCol;
    ctx.globalAlpha = isLit ? 0.94 : 0.23;
    ctx.fillRect(shaftX + 2, sy + 0.8, Math.max(6, shaftW - 4), Math.max(2, segStep - 1.6));
  }
  ctx.globalAlpha = 1;

  // Stratum boundary lines
  for (const st of props.strata) {
    if (st.from > minV + 1e-4 && st.from < maxV - 1e-4) {
      const by = Math.round(yAt(st.from)) + 0.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(shaftX - 2, by);
      ctx.lineTo(shaftX + shaftW + 2, by);
      ctx.stroke();
    }
  }

  // Shaft border
  ctx.strokeStyle = THEME.BORDER_SUBTLE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(shaftX + 0.5, colTop + 0.5, shaftW - 1, colH - 1);

  // Explicit Left Numeric Scale Ticks (anti-collision spaced!)
  const sortedTicks = [...props.ticks].sort((a, b) => b.val - a.val);
  let lastY = -Infinity;
  ctx.font = font('micro', 12);
  ctx.textBaseline = 'middle';
  for (const tk of sortedTicks) {
    const ty = yAt(tk.val);
    ctx.strokeStyle = tk.emphasis ? THEME.ALERT_RED_STROKE : 'rgba(130, 200, 150, 0.55)';
    ctx.lineWidth = tk.emphasis ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(shaftX - 3, Math.round(ty) + 0.5);
    ctx.lineTo(shaftX, Math.round(ty) + 0.5);
    ctx.stroke();

    if (ty - lastY < 13 && !tk.emphasis) continue;
    lastY = ty;
    ctx.textAlign = 'right';
    ctx.fillStyle = tk.emphasis ? THEME.ALERT_RED_TEXT : THEME.TEXT_MUTED;
    drawEllipsizedText(ctx, tk.label, shaftX - 4, ty, tickColW);
  }

  // Bright Live Pointer Arrow & Datum Line
  const py = yAt(val);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(shaftX - 4, py);
  ctx.lineTo(shaftX + shaftW + 4, py);
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(shaftX + shaftW + 2, py);
  ctx.lineTo(shaftX + shaftW + 8, py - 4);
  ctx.lineTo(shaftX + shaftW + 8, py + 4);
  ctx.closePath();
  ctx.fill();

  // Digital Value + Status Footer (generous 15px clearance below bottom $2.5T tick!)
  const cx = rect.x + rect.width * 0.5;
  const valY = colBot + 16;
  ctx.textAlign = 'center';
  ctx.font = font('data', 13);
  ctx.fillStyle = activeCol;
  drawEllipsizedText(ctx, props.valueText, cx, valY, rect.width - 8);

  if (props.statusText) {
    ctx.font = font('micro', 12);
    ctx.fillStyle = props.isAlarm ? '#FFE4DE' : THEME.TEXT_SECONDARY;
    drawEllipsizedText(ctx, props.statusText, cx, valY + 15, rect.width - 8);
  }

  // Optional 4W Δ Velocity Tripwire Bar (Tab 5 HY Credit!)
  if (props.velocityBar) {
    const vb = props.velocityBar;
    const vy = rect.y + rect.height - 29;
    const vx = rect.x + 6;
    const vw = Math.max(40, rect.width - 12);
    const tripHit = vb.value >= vb.tripwireVal;
    const vCol = tripHit ? THEME.ALERT_RED_TEXT : vb.value >= vb.tripwireVal * 0.6 ? THEME.ACCENT_AMBER_HI : THEME.TEXT_PRIMARY;

    ctx.font = font('micro', 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.TEXT_MUTED;
    drawEllipsizedText(ctx, vb.label, vx, vy + 6, vw * 0.58);
    ctx.textAlign = 'right';
    ctx.fillStyle = vCol;
    drawEllipsizedText(ctx, vb.valueText, vx + vw, vy + 6, vw * 0.46);

    const barY = vy + 14;
    const barH = 9;
    ctx.fillStyle = '#020704';
    ctx.fillRect(vx, barY, vw, barH);
    const vSegs = 14;
    const vStep = (vw - 2) / vSegs;
    const vRatio = clamp01(Math.max(0, vb.value) / Math.max(1, vb.maxVal));
    const tripRatio = clamp01(vb.tripwireVal / Math.max(1, vb.maxVal));
    for (let s = 0; s < vSegs; s++) {
      const f = (s + 0.5) / vSegs;
      const sc = f >= tripRatio ? THEME.ALERT_RED_TEXT : f >= tripRatio * 0.6 ? THEME.ACCENT_AMBER : THEME.TEXT_PRIMARY;
      ctx.fillStyle = sc;
      ctx.globalAlpha = f <= vRatio + 0.02 ? 0.94 : 0.20;
      ctx.fillRect(vx + 1 + s * vStep, barY + 1.5, Math.max(1.5, vStep - 1.5), barH - 3);
    }
    ctx.globalAlpha = 1;
    // Tripwire marker tick
    const tx = vx + 1 + (vw - 2) * tripRatio;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, barY - 1);
    ctx.lineTo(tx, barY + barH + 1);
    ctx.stroke();

    ctx.strokeStyle = tripHit ? THEME.ALERT_RED_STROKE : THEME.BORDER_SUBTLE;
    ctx.lineWidth = 1;
    ctx.strokeRect(vx + 0.5, barY + 0.5, vw - 1, barH - 1);
  }

  ctx.restore();
}
