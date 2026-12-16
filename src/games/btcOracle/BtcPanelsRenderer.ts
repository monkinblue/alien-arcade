import {
  CONTROLS_STRIP_HEIGHT,
  drawAnnunciatorStrip,
  drawChromeButton,
  drawControlsCardModal,
  drawEllipsizedText,
  drawModalFrame,
  drawPersistentControlsStrip,
  drawStatusToast,
  drawSystemMenuModal,
  drawTopChromeBar,
  font,
  hitTestChromeButtons,
  THEME,
  TOP_CHROME_BAR_HEIGHT,
  wrapTextLines,
  type AnnunciatorLamp,
  type ChromeButtonHitbox,
  type ControlsStripItem,
  type ModalBadgeTone,
} from '../../render/chrome';
import type { CartridgeProgramId, CrtPreset, PhosphorTheme } from '../../shell/Cartridge';
import type { ViewportRect } from '../../types';
import {
  getPanelIntel,
  getPanelsForTab,
  getTabLiveStory,
  type BtcIntelPanelId,
  type IntelTone,
} from './BtcBeginnerIntel';
import {
  drawHashrateChart,
  drawLowerOscillatorChart,
  drawMainPriceChart,
  drawMultiLineMacroScope,
  drawSparklinePlot,
  filterCandlesByTimeframe,
  type MacroScopePoint,
  type MacroScopeSeries,
} from './BtcChartRenderer';
import {
  clamp01,
  drawAvionicsArcGauge,
  drawBidirectionalThrustBars,
  drawCenterZeroNeedleDial,
  drawCompositeRegimeDial,
  drawCorrelationMatrixHeatmap,
  drawCowenRiskDial,
  drawDualBugVolatilityDial,
  drawFlowAbsorptionBars,
  drawLunarFuelWedge,
  drawNostromoPanelFrame,
  drawPillarStatusCard,
  drawSharpeAttitudeAndRegimePod,
  drawStationTabsStrip,
  drawStressAltimeterTape,
  drawTelemetryRibbon,
  formatBillions,
  formatBps,
  formatBtcAmount,
  formatPct,
  formatShortIsoDate,
  formatTimestampUtcShort,
  formatUsd,
  formatUsdCompact,
  getRegimeColor,
  getRiskBandLabel,
  getRiskColor,
  getStanceColor,
  safeNum,
  type KpiRibbonItem,
  type PanelLedTone,
  type RegimeTileSpec,
  type StationTabDef,
} from './BtcDialPrimitives';
import {
  BTC_STATIONS,
  type BtcChartOverlays,
  type BtcChartScale,
  type BtcLowerOscillator,
  type BtcOracleDataState,
  type BtcStationId,
  type BtcTimeframe,
  type FeedCadence,
} from './types';

// =============================================================================
// INTERACTIVE HITBOX ID REGISTRY (BITCOIN DASHBOARD 2.0)
// =============================================================================

export const BTC_UI_IDS = {
  TAB_PREFIX: 'btc-tab-',
  EXPLAIN_TAB: 'btc-explain-tab',
  REFRESH_FEEDS: 'btc-refresh-feeds',
  TF_PREFIX: 'btc-tf-',
  SCALE_TOGGLE: 'btc-scale-toggle',
  OV_PREFIX: 'btc-ov-',
  OSC_PREFIX: 'btc-osc-',
  PILLAR_CARD_PREFIX: 'btc-pillar-',
  HELP_PREFIX: 'btc-help-',
  INTEL_STORY: 'btc-intel-story',
  INTEL_SELECT_PREFIX: 'btc-intel-sel-',
  INTEL_PREV: 'btc-intel-prev',
  INTEL_NEXT: 'btc-intel-next',
  INTEL_CLOSE: 'btc-intel-close',
} as const;

export type BtcIntelModalView = 'STORY' | BtcIntelPanelId;

export interface BtcStatusToast {
  text: string;
  tone: 'green' | 'amber' | 'red' | 'cyan';
  alpha: number;
}

export interface BtcCockpitRenderParams {
  width: number;
  height: number;
  timeSec: number;
  data: BtcOracleDataState;
  activeStation: BtcStationId;
  timeframe: BtcTimeframe;
  onchainTimeframe: BtcTimeframe;
  scale: BtcChartScale;
  overlays: BtcChartOverlays;
  oscillator: BtcLowerOscillator;
  tickFlash: number; // -1..+1 decaying pulse on live spot trade
  cursor: { x: number; y: number } | null;
  hoveredButtonId: string | null;
  audioMuted: boolean;
  musicEnabled: boolean;
  masterVolume: number;
  crtPreset: CrtPreset;
  phosphorTheme: PhosphorTheme;
  isFullscreen: boolean;
  osdMenuOpen: boolean;
  controlsOpen: boolean;
  intelModalView: BtcIntelModalView | null;
  statusToast: BtcStatusToast | null;
}

const STATION_TABS: readonly StationTabDef[] = BTC_STATIONS.map((s) => ({
  id: s.id,
  buttonId: `${BTC_UI_IDS.TAB_PREFIX}${s.id}`,
  keyNum: s.keyNum,
  label: s.label,
  shortLabel: s.shortLabel,
}));

const TIMEFRAMES: readonly BtcTimeframe[] = ['30D', '90D', '1Y', '4Y', 'ALL'];
const RISK_OSCILLATORS: ReadonlyArray<{ id: BtcLowerOscillator; label: string }> = [
  { id: 'RISK', label: 'RISK' },
  { id: 'SHARPE', label: 'SHARPE' },
  { id: 'VOL', label: 'VOL' },
];
const ONCHAIN_OSCILLATORS: ReadonlyArray<{ id: BtcLowerOscillator; label: string }> = [
  { id: 'STH_SOPR', label: 'SOPR' },
  { id: 'MVRV', label: 'MVRV' },
];
const COMMAND_OVERLAY_PILLS: ReadonlyArray<{ key: keyof BtcChartOverlays; label: string }> = [
  { key: 'logBands', label: 'RAINBOW' },
  { key: 'bmsb', label: 'BMSB' },
  { key: 'sthRealizedPrice', label: 'STH-RP' },
  { key: 'sma200d', label: '200D' },
  { key: 'sma200w', label: '200W' },
  { key: 'halvings', label: 'HALV' },
];

const CONTROLS_STRIP_ITEMS: readonly ControlsStripItem[] = [
  { key: '1-5', label: 'Stations', accent: 'amber' },
  { key: 'I', label: 'Explain Tab', accent: 'cyan' },
  { key: '?', label: 'Panel Help', accent: 'cyan' },
  { key: 'L / T', label: 'Log · Span', accent: 'green' },
  { key: 'R', label: 'Sync', accent: 'green' },
  { key: 'H', label: 'Guide', accent: 'cyan' },
  { key: 'ESC', label: 'Menu', accent: 'amber' },
];

function intelToneColor(tone: IntelTone): string {
  switch (tone) {
    case 'bull':
      return THEME.TEXT_PRIMARY;
    case 'bear':
      return THEME.ALERT_RED_TEXT;
    case 'caution':
      return THEME.ACCENT_AMBER_HI;
    case 'neutral':
    default:
      return THEME.ACCENT_CYAN;
  }
}

function intelToneBg(tone: IntelTone): string {
  switch (tone) {
    case 'bull':
      return 'rgba(8, 36, 18, 0.90)';
    case 'bear':
      return 'rgba(54, 12, 10, 0.90)';
    case 'caution':
      return 'rgba(46, 26, 4, 0.90)';
    case 'neutral':
    default:
      return 'rgba(6, 28, 38, 0.90)';
  }
}

function intelToneToModalTone(tone: IntelTone): ModalBadgeTone {
  switch (tone) {
    case 'bull':
      return 'live';
    case 'bear':
      return 'red';
    case 'caution':
      return 'amber';
    case 'neutral':
    default:
      return 'cyan';
  }
}

// =============================================================================
// CADENCE & FRESHNESS BADGE FORMATTING
// =============================================================================

interface FreshnessBadge {
  text: string;
  tone: PanelLedTone;
}

function formatFreshnessBadge(
  cadence: FeedCadence,
  asOfDateStr: string | null | undefined,
  lastUpdatedMs: number | null | undefined,
  options?: { isLive?: boolean; isDelayedFreeTier?: boolean; lagDays?: number }
): FreshnessBadge {
  const dateTag = asOfDateStr && asOfDateStr.length >= 10 ? formatShortIsoDate(asOfDateStr) : '';
  const timeTag = formatTimestampUtcShort(lastUpdatedMs, asOfDateStr ?? undefined);

  if (options?.isDelayedFreeTier) {
    const lag = options.lagDays && options.lagDays > 0 ? `${options.lagDays}D LAG` : '7D LAG';
    return {
      text: dateTag ? `◷ ${lag} · ${dateTag}` : `◷ ${lag}`,
      tone: 'amber',
    };
  }

  if (options?.isLive === false) {
    return {
      text: dateTag ? `▲ CACHED ${dateTag}` : '▲ CACHED',
      tone: 'cached',
    };
  }

  switch (cadence) {
    case 'LIVE_WS':
      return { text: `● LIVE ${timeTag}`, tone: 'live' };
    case 'INTRADAY':
      return { text: `● 5M ${timeTag}`, tone: 'cyan' };
    case 'WEEKLY_H41':
      return { text: dateTag ? `⬡ H.4.1 ${dateTag}` : '⬡ WEEKLY H.4.1', tone: 'amber' };
    case 'DELAYED_7D':
      return { text: dateTag ? `◷ 7D LAG ${dateTag}` : '◷ 7D LAG', tone: 'amber' };
    case 'DAILY':
    default:
      return { text: dateTag ? `◈ DAILY ${dateTag}` : `◈ DAILY ${timeTag}`, tone: 'live' };
  }
}

function formatShortTabKey(targetTab: Exclude<BtcStationId, 'COMMAND'>): string {
  switch (targetTab) {
    case 'RISK':
      return '2';
    case 'ONCHAIN':
      return '3';
    case 'MACRO':
      return '4';
    case 'CROSS_ASSET':
      return '5';
  }
}

export class BtcPanelsRenderer {
  public buttons: ChromeButtonHitbox[] = [];
  public activeIntelModalRect: ViewportRect | null = null;

  public hitTestButton(cx: number, cy: number): string | null {
    return hitTestChromeButtons(this.buttons, cx, cy);
  }

  public isInsideIntelModal(cx: number, cy: number): boolean {
    const r = this.activeIntelModalRect;
    if (!r) return false;
    return cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height;
  }

  private helpOpts(
    panelId: BtcIntelPanelId,
    hoverEnabled: boolean,
    hoveredButtonId: string | null
  ): { helpButtonId: string; helpHovered: boolean; buttons: ChromeButtonHitbox[] } {
    const helpButtonId = `${BTC_UI_IDS.HELP_PREFIX}${panelId}`;
    return {
      helpButtonId,
      helpHovered: hoverEnabled && hoveredButtonId === helpButtonId,
      buttons: this.buttons,
    };
  }

  public render(ctx: CanvasRenderingContext2D, params: BtcCockpitRenderParams): void {
    this.buttons = [];
    this.activeIntelModalRect = null;
    const { width: w, height: h } = params;
    const modalOpen = params.osdMenuOpen || params.controlsOpen || params.intelModalView !== null;

    // 1. Unified 46px Top Chrome Bar
    this.drawTopBar(ctx, params);

    // 2. 5-Tab Institutional Station Navigation Strip + [I] EXPLAIN + [R] SYNC
    const margin = w < 960 ? 6 : 10;
    const tabsRect: ViewportRect = {
      x: margin,
      y: TOP_CHROME_BAR_HEIGHT + 4,
      width: Math.max(280, w - margin * 2),
      height: 28,
    };
    drawStationTabsStrip(
      ctx,
      tabsRect,
      STATION_TABS,
      params.activeStation,
      modalOpen ? null : params.hoveredButtonId,
      this.buttons,
      [
        {
          id: BTC_UI_IDS.EXPLAIN_TAB,
          label: '[I] EXPLAIN',
          accent: 'cyan',
          active: params.intelModalView !== null,
        },
        {
          id: BTC_UI_IDS.REFRESH_FEEDS,
          label: params.data.spot.wsStatus === 'LIVE' ? '↻ [R] SYNC' : '◌ [R] RETRY',
          accent: params.data.spot.wsStatus === 'LIVE' ? 'green' : 'amber',
        },
      ]
    );

    // 3. Main Active Institutional Station Workspace
    const workTop = tabsRect.y + tabsRect.height + 5;
    const controlsStripY = h - CONTROLS_STRIP_HEIGHT;
    const workRect: ViewportRect = {
      x: margin,
      y: workTop,
      width: Math.max(280, w - margin * 2),
      height: Math.max(220, controlsStripY - 4 - workTop),
    };

    const hoverEnabled = !modalOpen;

    switch (params.activeStation) {
      case 'COMMAND':
        this.renderCommandCenter(ctx, workRect, params, hoverEnabled);
        break;
      case 'RISK':
        this.renderRiskVolatilityTab(ctx, workRect, params, hoverEnabled);
        break;
      case 'ONCHAIN':
        this.renderBlockchainFlowsTab(ctx, workRect, params, hoverEnabled);
        break;
      case 'MACRO':
        this.renderMacroPlumbingTab(ctx, workRect, params, hoverEnabled);
        break;
      case 'CROSS_ASSET':
        this.renderCrossAssetTab(ctx, workRect, params, hoverEnabled);
        break;
    }

    // 4. Persistent Bottom 22px Controls Strip
    drawPersistentControlsStrip(ctx, w, h, CONTROLS_STRIP_ITEMS, controlsStripY);

    // 5. Shared Exclusive Modal Overlays (isolates hitboxes automatically!)
    if (params.osdMenuOpen) {
      this.renderSystemMenu(ctx, params);
    } else if (params.controlsOpen) {
      this.renderGuideModal(ctx, params);
    } else if (params.intelModalView !== null) {
      this.renderIntelBriefingModal(ctx, params, params.intelModalView);
    }

    // 6. Transient Status Toast (positioned clear of panel header badges)
    if (params.statusToast && params.statusToast.alpha > 0.01) {
      drawStatusToast(
        ctx,
        w,
        controlsStripY - 38,
        params.statusToast.text,
        params.statusToast.tone,
        params.statusToast.alpha
      );
    }
  }

  // ===========================================================================
  // TOP CHROME BAR
  // ===========================================================================

  private drawTopBar(ctx: CanvasRenderingContext2D, params: BtcCockpitRenderParams): void {
    const { spot, regime } = params.data;
    const priceStr = formatUsd(spot.price, spot.price >= 1000 ? 0 : 2);
    const regStr = `REGIME ${Math.round(regime.score)}/100 ${regime.stance}`;
    const telemetryText = `${priceStr} · ${formatPct(spot.change24hPct, 1)} · ${regStr}`;

    drawTopChromeBar(
      ctx,
      params.width,
      {
        title: 'BITCOIN ORACLE',
        timeSec: params.timeSec,
        isRanked: false,
        showRankedBadge: false,
        telemetryText,
        crt1979Enabled: params.crtPreset === 'CLASSIC_1979',
        crtModeLocked: false,
        controlsLabel: '[H] GUIDE',
        audioMuted: params.audioMuted,
        musicEnabled: params.musicEnabled,
        hoveredButtonId: params.hoveredButtonId,
        confirmExitPending: false,
      },
      this.buttons
    );
  }

  // ===========================================================================
  // TAB [1] COMMAND CENTER (EXECUTIVE INSTITUTIONAL OVERVIEW)
  // ===========================================================================

  private renderCommandCenter(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec } = params;
    const { spot, metrics, regime, derivatives, macroPlumbing, crossAsset } = data;
    const compactH = rect.height < 640;
    const narrow = rect.width < 920;
    const gap = 6;

    // Row 1: Institutional KPI Telemetry Ribbon
    const kpiH = compactH ? 52 : 58;
    const kpis: KpiRibbonItem[] = [
      {
        label: '7D RETURN',
        value: formatPct(spot.change7dPct, 1),
        sub: `ATH ${formatPct(metrics.ath.drawdownPct, 1)}`,
        accent: spot.change7dPct >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT,
      },
      {
        label: 'REALIZED VOL',
        value: `${Math.round(metrics.volatility.vol30dPct)}%`,
        sub: `90D ${Math.round(metrics.volatility.vol90dPct)}%`,
        accent: THEME.ACCENT_AMBER_HI,
      },
      {
        label: 'MCAP / AGG OI',
        value: formatUsdCompact(spot.marketCap),
        sub: `OI ${formatUsdCompact(derivatives.aggregatedOiUsd)}`,
        accent: THEME.TEXT_BRIGHT,
      },
      {
        label: 'US NET LIQ',
        value: formatBillions(macroPlumbing.usNetLiquidity.latestB),
        sub: `4W ${formatPct(macroPlumbing.usNetLiquidity.roc4wPct, 1)}`,
        accent: macroPlumbing.usNetLiquidity.roc4wPct >= 0 ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER,
      },
      {
        label: 'FUND / HY OAS',
        value: formatPct(derivatives.oiWeightedFundingAnnPct, 1),
        sub: `HY ${Math.round(crossAsset.hyOas.latestBps)} bps`,
        accent: crossAsset.hyOas.contagionFlag || derivatives.crowdedLeverageFlag
          ? THEME.ALERT_RED_TEXT
          : THEME.ACCENT_CYAN,
      },
    ];

    drawTelemetryRibbon(
      ctx,
      { x: rect.x, y: rect.y, width: rect.width, height: kpiH },
      {
        spotPrice: spot.price,
        change24hPct: spot.change24hPct,
        tickFlash: params.tickFlash,
        wsStatus: spot.wsStatus,
        wsSource: spot.wsSource,
        kpis,
        timeSec,
      }
    );

    // Row 4: Bottom 6-Lamp Institutional Trigger Annunciator Strip
    const annunciatorH = 26;
    const annunciatorY = rect.y + rect.height - annunciatorH;

    // Row 3: 4 Clickable Pillar Status Cards
    const pillarsH = narrow ? 156 : compactH ? 120 : 142;
    const pillarsY = annunciatorY - gap - pillarsH;

    // Row 2: Hero Split (Composite Regime Dial Left + Interactive BTC Price Scope Right)
    const mainY = rect.y + kpiH + gap;
    const mainH = Math.max(160, pillarsY - gap - mainY);

    const dialColW = narrow
      ? Math.floor(rect.width * 0.42)
      : Math.max(320, Math.min(430, Math.floor(rect.width * 0.36)));
    const scopeColX = rect.x + dialColW + gap;
    const scopeColW = Math.max(220, rect.width - dialColW - gap);

    // Left Hero Panel: Composite Regime Score (0-100)
    const regInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: mainY, width: dialColW, height: mainH },
      {
        title: 'COMPOSITE REGIME',
        subtitle: 'WEIGHTED 4-PILLAR MODEL',
        badgeText: `● ${regime.stance} ${formatTimestampUtcShort(regime.lastUpdatedMs)}`,
        badgeTone:
          regime.stance === 'BULLISH' ? 'live' : regime.stance === 'BEARISH' ? 'red' : 'amber',
        accentColor: getRegimeColor(regime.score),
        timeSec,
        elevated: true,
        ...this.helpOpts('t1_composite', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawCompositeRegimeDial(ctx, regInner, {
      score: regime.score,
      stance: regime.stance,
      headline: regime.regimeLabel,
      pillars: regime.pillars.map((p) => ({
        shortLabel: p.shortLabel,
        weightPct: Math.round(p.weight * 100),
        score: p.score,
        stance: p.stance,
      })),
      timeSec,
    });

    // Right Hero Panel: BTC Regime Price Scope
    this.drawCommandScopePanel(
      ctx,
      { x: scopeColX, y: mainY, width: scopeColW, height: mainH },
      params,
      hoverEnabled
    );

    // Row 3: 4 Clickable Pillar Status Cards (click jumps directly to Tabs 2–5!)
    const pillars = regime.pillars;
    if (narrow) {
      const cardW = Math.floor((rect.width - gap) * 0.5);
      const cardH = Math.floor((pillarsH - gap) * 0.5);
      pillars.forEach((p, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const cx = rect.x + col * (cardW + gap);
        const cy = pillarsY + row * (cardH + gap);
        const btnId = `${BTC_UI_IDS.PILLAR_CARD_PREFIX}${p.targetTab}`;
        const fresh = formatFreshnessBadge(p.cadence, p.asOfDateStr, p.lastUpdatedMs, {
          isLive: p.isAvailable,
        });
        drawPillarStatusCard(
          ctx,
          { x: cx, y: cy, width: cardW, height: cardH },
          {
            buttonId: btnId,
            tabKeyNum: formatShortTabKey(p.targetTab),
            title: p.shortLabel,
            stance: p.stance,
            score: p.score,
            weightPct: Math.round(p.weight * 100),
            headlineTrigger: p.headlineTrigger,
            subDetail: p.detailLine,
            freshnessBadge: fresh.text,
            hovered: hoverEnabled && params.hoveredButtonId === btnId,
          },
          this.buttons
        );
      });
    } else {
      const cardW = (rect.width - gap * 3) / 4;
      pillars.forEach((p, i) => {
        const cx = rect.x + i * (cardW + gap);
        const btnId = `${BTC_UI_IDS.PILLAR_CARD_PREFIX}${p.targetTab}`;
        const fresh = formatFreshnessBadge(p.cadence, p.asOfDateStr, p.lastUpdatedMs, {
          isLive: p.isAvailable,
        });
        drawPillarStatusCard(
          ctx,
          { x: cx, y: pillarsY, width: cardW, height: pillarsH },
          {
            buttonId: btnId,
            tabKeyNum: formatShortTabKey(p.targetTab),
            title: p.label,
            stance: p.stance,
            score: p.score,
            weightPct: Math.round(p.weight * 100),
            headlineTrigger: p.headlineTrigger,
            subDetail: p.detailLine,
            freshnessBadge: fresh.text,
            hovered: hoverEnabled && params.hoveredButtonId === btnId,
          },
          this.buttons
        );
      });
    }

    // Row 4: 6-Lamp Institutional Trigger Annunciator Strip + Pillars/Triggers [?] Keycap
    const lamps: AnnunciatorLamp[] = regime.alerts.slice(0, 6).map((flag) => {
      const state: AnnunciatorLamp['state'] = !flag.active
        ? 'OFF'
        : flag.severity === 'BEARISH'
          ? 'CRITICAL'
          : flag.severity === 'BULLISH'
            ? 'INFO'
            : flag.severity === 'CAUTION'
              ? 'CAUTION'
              : 'INFO';
      return {
        label: flag.active ? `${flag.shortLabel} ${flag.valueText}` : flag.shortLabel,
        state,
      };
    });
    const pillarHelpW = 24;
    const stripW = Math.max(200, rect.width - pillarHelpW - 4);
    drawAnnunciatorStrip(ctx, lamps, rect.x, annunciatorY, stripW, annunciatorH, timeSec);
    const pillarHelpId = `${BTC_UI_IDS.HELP_PREFIX}t1_pillars`;
    drawChromeButton(
      ctx,
      { x: rect.x + stripW + 4, y: annunciatorY, width: pillarHelpW, height: annunciatorH },
      '?',
      {
        id: pillarHelpId,
        accent: 'cyan',
        hovered: hoverEnabled && params.hoveredButtonId === pillarHelpId,
        fontPx: 12,
      },
      this.buttons
    );
  }

  private drawCommandScopePanel(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeframe, scale, overlays, timeSec } = params;
    const spotFresh = formatFreshnessBadge('LIVE_WS', data.metrics.asOfDateStr, data.spot.lastTickMs, {
      isLive: data.spot.wsStatus === 'LIVE' || !data.metrics.isArchiveFallback,
    });

    const inner = drawNostromoPanelFrame(ctx, rect, {
      title: 'BTC REGIME PRICE SCOPE',
      subtitle: `${timeframe} · ${scale}`,
      badgeText: spotFresh.text,
      badgeTone: spotFresh.tone,
      timeSec,
      showGrid: false,
      ...this.helpOpts('t1_scope', hoverEnabled, params.hoveredButtonId),
    });

    // Dynamic toolbar row (timeframes + scale + overlays, zero clipping in 1979 CRT!)
    const barH = 22;
    const hov = hoverEnabled ? params.hoveredButtonId : null;
    let bx = inner.x;
    const by = inner.y;
    const maxRight = inner.x + inner.width;

    for (const tf of TIMEFRAMES) {
      const id = `${BTC_UI_IDS.TF_PREFIX}${tf}`;
      const bw = this.measureMicroPillW(ctx, tf, 34);
      if (bx + bw > maxRight) break;
      drawChromeButton(
        ctx,
        { x: bx, y: by, width: bw, height: barH },
        tf,
        { id, accent: 'green', active: timeframe === tf, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      bx += bw + 4;
    }

    const scaleW = this.measureMicroPillW(ctx, scale, 40);
    if (bx + scaleW <= maxRight) {
      drawChromeButton(
        ctx,
        { x: bx, y: by, width: scaleW, height: barH },
        scale,
        {
          id: BTC_UI_IDS.SCALE_TOGGLE,
          accent: 'amber',
          active: scale === 'LOG',
          hovered: hov === BTC_UI_IDS.SCALE_TOGGLE,
          fontPx: 12,
        },
        this.buttons
      );
      bx += scaleW + 8;
    }

    for (const ov of COMMAND_OVERLAY_PILLS) {
      const id = `${BTC_UI_IDS.OV_PREFIX}${ov.key}`;
      const bw = this.measureMicroPillW(ctx, ov.label, 42);
      if (bx + bw > maxRight) break;
      drawChromeButton(
        ctx,
        { x: bx, y: by, width: bw, height: barH },
        ov.label,
        { id, accent: 'cyan', active: overlays[ov.key], hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      bx += bw + 4;
    }

    const chartRect: ViewportRect = {
      x: inner.x,
      y: inner.y + barH + 5,
      width: inner.width,
      height: Math.max(60, inner.height - barH - 5),
    };
    const candles = filterCandlesByTimeframe(data.history, timeframe);
    drawMainPriceChart(ctx, chartRect, {
      candles,
      liveSpotPrice: data.spot.price,
      athPrice: data.metrics.ath.athPrice,
      scale,
      overlays,
      cursor: params.cursor,
      hoverEnabled,
      timeSec,
      sthRealizedPriceLatest: data.onchainFlows.sth.realizedPrice,
    });
  }

  // ===========================================================================
  // TAB [2] RISK & VOLATILITY (COWEN RISK + DERIVATIVES & OPTIONS)
  // ===========================================================================

  private renderRiskVolatilityTab(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec, timeframe, scale, overlays } = params;
    const { metrics, derivatives } = data;
    const gap = 6;

    // Left 43%: Panel A (Cowen Risk + Sharpe/Flags + Rainbow/Oscillator)
    // Right 57%: Panel B (2x2 Derivatives Positioning & Options Microstructure)
    const leftW = Math.max(360, Math.floor((rect.width - gap) * 0.43));
    const rightX = rect.x + leftW + gap;
    const rightW = Math.max(320, rect.width - leftW - gap);

    // --- PANEL A (LEFT COLUMN) ---
    const topLeftH = Math.max(190, Math.floor((rect.height - gap) * 0.44));
    const botLeftY = rect.y + topLeftH + gap;
    const botLeftH = Math.max(180, rect.height - topLeftH - gap);

    // Panel A1 (Top-Left split): Cowen Risk Dial + Sharpe & Institutional Risk Flags
    const dialW = Math.floor((leftW - gap) * 0.54);
    const flagsX = rect.x + dialW + gap;
    const flagsW = Math.max(150, leftW - dialW - gap);

    const riskFresh = formatFreshnessBadge('DAILY', metrics.asOfDateStr, data.spot.lastTickMs, {
      isLive: !metrics.isArchiveFallback,
    });
    const cowenInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: dialW, height: topLeftH },
      {
        title: 'COWEN RISK',
        badgeText: riskFresh.text,
        badgeTone: riskFresh.tone,
        accentColor: getRiskColor(metrics.risk.score),
        timeSec,
        ...this.helpOpts('t2_cowen_risk', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawCowenRiskDial(ctx, cowenInner, {
      risk: metrics.risk.score,
      bandLabel: metrics.risk.zone || getRiskBandLabel(metrics.risk.score),
      delta7d: metrics.risk.delta7d,
      subLabel: `FV ${formatUsd(metrics.risk.logFairValue, 0)}`,
      timeSec,
    });

    const derivFresh = formatFreshnessBadge(
      derivatives.cadence,
      derivatives.asOfDateStr,
      derivatives.lastUpdatedMs,
      { isLive: derivatives.isLive }
    );
    const flagsInner = drawNostromoPanelFrame(
      ctx,
      { x: flagsX, y: rect.y, width: flagsW, height: topLeftH },
      {
        title: 'RISK FLAGS & SHARPE',
        badgeText: derivatives.crowdedLeverageFlag
          ? '▲ CROWDED'
          : derivatives.capitulationFlushFlag
            ? '★ FLUSH BUY'
            : derivFresh.text,
        badgeTone: derivatives.crowdedLeverageFlag
          ? 'red'
          : derivatives.capitulationFlushFlag
            ? 'live'
            : derivFresh.tone,
        accentColor: derivatives.crowdedLeverageFlag
          ? THEME.ALERT_RED_STROKE
          : derivatives.capitulationFlushFlag
            ? THEME.TEXT_PRIMARY
            : THEME.ACCENT_CYAN,
        timeSec,
        ...this.helpOpts('t2_sharpe_flags', hoverEnabled, params.hoveredButtonId),
      }
    );

    const ivBackward = (derivatives.ivTermSpreadPct ?? 0) > 0;
    const tightFlags = flagsW < 218;
    const riskTiles: RegimeTileSpec[] = [
      {
        label: tightFlags ? 'CROWDED' : 'CROWDED LEV',
        state: derivatives.crowdedLeverageFlag ? 'NOGO' : 'OFF',
      },
      {
        label: 'FLUSH BUY',
        state: derivatives.capitulationFlushFlag ? 'GO' : 'OFF',
      },
      {
        label: tightFlags ? 'IV BACKW' : 'IV BACKWARD',
        state: ivBackward ? 'CAUTION' : 'OFF',
      },
      {
        label: 'PI CYCLE',
        state: metrics.piCycle.isCrossed ? 'NOGO' : 'GO',
      },
    ];
    drawSharpeAttitudeAndRegimePod(ctx, flagsInner, {
      sharpe1y: metrics.volatility.sharpe1y,
      sortino1y: metrics.volatility.sortino1y,
      tiles: riskTiles,
    });

    // Panel A2 (Bottom-Left): Cowen Log Regression Rainbow + Synchronized Risk/Sharpe/Vol Oscillator
    const scopeInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: botLeftY, width: leftW, height: botLeftH },
      {
        title: 'LOG RAINBOW & OSCILLATOR',
        badgeText: `${timeframe} · ${scale}`,
        badgeTone: 'cyan',
        showGrid: false,
        ...this.helpOpts('t2_rainbow', hoverEnabled, params.hoveredButtonId),
      }
    );

    const tbH = 21;
    const hov = hoverEnabled ? params.hoveredButtonId : null;
    let tx = scopeInner.x;
    const rightBound = scopeInner.x + scopeInner.width;

    const riskTfs: readonly BtcTimeframe[] = ['1Y', '4Y', 'ALL'];
    for (const tf of riskTfs) {
      const id = `${BTC_UI_IDS.TF_PREFIX}${tf}`;
      const bw = this.measureMicroPillW(ctx, tf, 34);
      if (tx + bw > rightBound) break;
      drawChromeButton(
        ctx,
        { x: tx, y: scopeInner.y, width: bw, height: tbH },
        tf,
        { id, accent: 'green', active: timeframe === tf, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      tx += bw + 4;
    }

    const activeRiskOsc: BtcLowerOscillator =
      params.oscillator === 'SHARPE' || params.oscillator === 'VOL' ? params.oscillator : 'RISK';

    tx += 4;
    for (const osc of RISK_OSCILLATORS) {
      const id = `${BTC_UI_IDS.OSC_PREFIX}${osc.id}`;
      const bw = this.measureMicroPillW(ctx, osc.label, 42);
      if (tx + bw > rightBound) break;
      drawChromeButton(
        ctx,
        { x: tx, y: scopeInner.y, width: bw, height: tbH },
        osc.label,
        { id, accent: 'amber', active: activeRiskOsc === osc.id, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      tx += bw + 4;
    }

    const chartsY = scopeInner.y + tbH + 4;
    const chartsH = Math.max(96, scopeInner.height - tbH - 4);
    const mainChartH = Math.floor(chartsH * 0.65);
    const oscY = chartsY + mainChartH + 4;
    const oscH = Math.max(36, chartsH - mainChartH - 4);

    const candles = filterCandlesByTimeframe(data.history, timeframe);
    const mainRes = drawMainPriceChart(
      ctx,
      { x: scopeInner.x, y: chartsY, width: scopeInner.width, height: mainChartH },
      {
        candles,
        liveSpotPrice: data.spot.price,
        athPrice: metrics.ath.athPrice,
        scale,
        overlays: { ...overlays, logBands: true },
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
      }
    );
    drawLowerOscillatorChart(
      ctx,
      { x: scopeInner.x, y: oscY, width: scopeInner.width, height: oscH },
      {
        candles,
        mode: activeRiskOsc,
        hoveredIndex: mainRes.hoveredIndex,
      }
    );

    // --- PANEL B (RIGHT COLUMN: 2x2 DERIVATIVES & OPTIONS GRID) ---
    const cardW = Math.floor((rightW - gap) * 0.5);
    const cardH = Math.floor((rect.height - gap) * 0.5);

    // Card (1) Top-Left: OI-Weighted Perpetual Funding Rate (Ann %)
    const fundAnn = safeNum(derivatives.oiWeightedFundingAnnPct, 0);
    const fundAlert = fundAnn > 25;
    const fundInner = drawNostromoPanelFrame(
      ctx,
      { x: rightX, y: rect.y, width: cardW, height: cardH },
      {
        title: 'PERP FUNDING (ANN)',
        subtitle: `${derivatives.venues.length} VENUES OI-WT`,
        badgeText: derivFresh.text,
        badgeTone: fundAlert ? 'red' : derivFresh.tone,
        accentColor: fundAlert ? THEME.ALERT_RED_STROKE : fundAnn < 0 ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER,
        timeSec,
        ...this.helpOpts('t2_funding', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawCenterZeroNeedleDial(ctx, fundInner, {
      title: 'OI-WEIGHTED FUNDING',
      value: fundAnn,
      maxAbs: 45,
      valueText: formatPct(fundAnn, 1),
      subText:
        fundAnn > 25
          ? 'OVERHEATED (>+25% CROWDED)'
          : fundAnn < 0
            ? 'SHORTS PAYING · >+25% CROWDED'
            : 'HEALTHY · >+25% CROWDED',
      leftTag: 'SHORT PAY',
      rightTag: 'LONG PAY',
      positiveColor: THEME.ALERT_RED_TEXT,
      negativeColor: THEME.TEXT_PRIMARY,
      thresholdValue: 25,
      thresholdColor: THEME.ALERT_RED_STROKE,
      sparkline: derivatives.fundingHistory30d.map((p) => p.fundingAnnPct),
      flagText: derivatives.crowdedLeverageFlag
        ? 'CROWDED LEVERAGE (>+25%)'
        : fundAnn < 0
          ? 'NEGATIVE FUNDING ZONE'
          : undefined,
      flagTone: derivatives.crowdedLeverageFlag ? 'red' : 'green',
    });

    // Card (2) Top-Right: Aggregated Open Interest / BTC Market Cap
    const oiRatio = safeNum(derivatives.oiToMcapPct, 0);
    const oiDd = derivatives.oiDrawdown30dPct;
    const isOiWipeout = oiDd !== null && oiDd <= -15;
    const venueSubsetLabel =
      derivatives.venues.length > 0 ? `${derivatives.venues.length}-VENUE SUBSET` : 'PERP SUBSET';
    const oiInner = drawNostromoPanelFrame(
      ctx,
      { x: rightX + cardW + gap, y: rect.y, width: rightW - cardW - gap, height: cardH },
      {
        title: 'AGG OI / BTC MCAP',
        subtitle: venueSubsetLabel,
        badgeText: isOiWipeout ? '★ OI WIPEOUT' : derivFresh.text,
        badgeTone: isOiWipeout ? 'live' : derivFresh.tone,
        accentColor: isOiWipeout ? THEME.TEXT_PRIMARY : oiRatio > 3.5 ? THEME.ACCENT_AMBER : THEME.ACCENT_CYAN,
        timeSec,
        ...this.helpOpts('t2_oi_mcap', hoverEnabled, params.hoveredButtonId),
      }
    );

    const oiGaugeH = Math.floor(oiInner.height * 0.64);
    drawAvionicsArcGauge(
      ctx,
      { x: oiInner.x, y: oiInner.y, width: oiInner.width, height: oiGaugeH },
      {
        label: derivatives.venues.length > 0 ? `${derivatives.venues.length}-VENUE OI / MCAP` : 'OI / MCAP RATIO',
        valueText: `${oiRatio.toFixed(2)}%`,
        subText: `AGG ${formatUsdCompact(derivatives.aggregatedOiUsd)} · 7D ${
          derivatives.oiChange7dPct !== null ? formatPct(derivatives.oiChange7dPct, 1) : '--'
        }`,
        subColor: isOiWipeout ? THEME.TEXT_PRIMARY : oiRatio > 3.5 ? THEME.ACCENT_AMBER_HI : THEME.TEXT_SECONDARY,
        normalized: clamp01(oiRatio / 5.5),
        accentColor: isOiWipeout ? THEME.TEXT_PRIMARY : oiRatio > 3.5 ? THEME.ACCENT_AMBER : THEME.ACCENT_CYAN,
        zones: [
          { from: 0, to: 0.35, color: 'rgba(68, 255, 119, 0.40)' },
          { from: 0.35, to: 0.68, color: 'rgba(255, 176, 0, 0.45)' },
          { from: 0.68, to: 1.0, color: 'rgba(255, 74, 56, 0.55)' },
        ],
      }
    );

    const oiSparkY = oiInner.y + oiGaugeH + 4;
    const oiSparkH = Math.max(38, oiInner.height - oiGaugeH - 4);
    drawSparklinePlot(
      ctx,
      { x: oiInner.x, y: oiSparkY, width: oiInner.width, height: oiSparkH },
      derivatives.oiHistory30d.map((p) => p.oiUsd / 1e9),
      {
        color: isOiWipeout ? THEME.TEXT_PRIMARY : THEME.ACCENT_CYAN,
        labelLeft: '30D AGG OI ($B)',
        labelRight: oiDd !== null ? `30D DD ${formatPct(oiDd, 1, false)}` : formatUsdCompact(derivatives.aggregatedOiUsd),
      }
    );

    // Card (3) Bottom-Left: Deribit 25-Delta Put-Call Skew
    const skewVal = derivatives.deribitSkew25d;
    const skewSafe = safeNum(skewVal, 0);
    const skewInner = drawNostromoPanelFrame(
      ctx,
      { x: rightX, y: rect.y + cardH + gap, width: cardW, height: rect.height - cardH - gap },
      {
        title: 'DERIBIT 25D SKEW',
        subtitle:
          derivatives.optionsParsedCount > 0
            ? `${derivatives.optionsParsedCount} CONTRACTS`
            : '30D PUT − CALL IV',
        badgeText: derivFresh.text,
        badgeTone: derivFresh.tone,
        accentColor: skewSafe >= 6 ? THEME.ACCENT_AMBER : skewSafe <= -4 ? THEME.ACCENT_CYAN : THEME.TEXT_PRIMARY,
        timeSec,
        ...this.helpOpts('t2_skew25d', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawCenterZeroNeedleDial(ctx, skewInner, {
      title: '25Δ PUT-CALL SKEW',
      value: skewSafe,
      maxAbs: 22,
      valueText: skewVal !== null ? `${skewVal >= 0 ? '+' : ''}${skewVal.toFixed(1)}v` : '--',
      subText:
        skewVal === null
          ? 'AWAITING DERIBIT CHAIN'
          : skewVal >= 6
            ? 'PUT HEDGING DEMAND (FEAR)'
            : skewVal <= -4
              ? 'CALL UPSIDE CHASING (GREED)'
              : 'BALANCED OPTIONS SURFACE',
      leftTag: 'CALL BID',
      rightTag: 'PUT FEAR',
      positiveColor: THEME.ACCENT_AMBER_HI,
      negativeColor: THEME.ACCENT_CYAN,
      thresholdValue: 8,
      thresholdColor: THEME.ALERT_RED_STROKE,
      flagText:
        derivatives.dvolIndex !== null
          ? `DVOL 30D: ${derivatives.dvolIndex.toFixed(1)}%`
          : undefined,
      flagTone: 'cyan',
    });

    // Card (4) Bottom-Right: Deribit IV Term Structure (7D IV vs 30D IV)
    const iv7 = derivatives.deribitIv7d;
    const iv30 = derivatives.deribitIv30d ?? derivatives.dvolIndex;
    const spread = derivatives.ivTermSpreadPct ?? (iv7 !== null && iv30 !== null ? iv7 - iv30 : 0);
    const isBack = spread > 0.5;
    const ivInner = drawNostromoPanelFrame(
      ctx,
      {
        x: rightX + cardW + gap,
        y: rect.y + cardH + gap,
        width: rightW - cardW - gap,
        height: rect.height - cardH - gap,
      },
      {
        title: 'DERIBIT IV TERM',
        subtitle: '7D NEEDLE · 30D BUG',
        badgeText: isBack ? '★ BACKWARDATION' : derivFresh.text,
        badgeTone: isBack ? 'live' : derivFresh.tone,
        accentColor: isBack ? THEME.TEXT_PRIMARY : THEME.ACCENT_CYAN,
        timeSec,
        ...this.helpOpts('t2_iv_term', hoverEnabled, params.hoveredButtonId),
      }
    );

    const ivDialH = Math.max(100, ivInner.height - 26);
    drawDualBugVolatilityDial(
      ctx,
      { x: ivInner.x, y: ivInner.y, width: ivInner.width, height: ivDialH },
      {
        title: '7D vs 30D ATM IV',
        primaryPct: safeNum(iv7, metrics.volatility.vol30dPct),
        referencePct: safeNum(iv30, metrics.volatility.vol90dPct),
        valueText: iv7 !== null ? `7D ${iv7.toFixed(1)}%` : `${Math.round(metrics.volatility.vol30dPct)}%`,
        subText: `30D ${iv30 !== null ? iv30.toFixed(1) : '--'}% · Δ ${spread >= 0 ? '+' : ''}${spread.toFixed(1)}v`,
        subColor: isBack ? THEME.TEXT_PRIMARY : THEME.ACCENT_CYAN,
        sparkline: metrics.volatility.volHistory90d,
        maxScale: 120,
      }
    );

    // Bottom Regime Pill inside IV Term card
    const pillY = ivInner.y + ivInner.height - 22;
    const compactIv = ivInner.width < 325;
    this.drawStatusStripBar(
      ctx,
      { x: ivInner.x + 2, y: pillY, width: ivInner.width - 4, height: 20 },
      isBack
        ? compactIv
          ? '★ BACKWARDATION · FLUSH ZONE'
          : '★ BACKWARDATION (7D > 30D) · FLUSH ZONE'
        : compactIv
          ? 'CONTANGO (30D ≥ 7D) · NORMAL'
          : 'CONTANGO CURVE (30D ≥ 7D) · NORMAL TERM',
      isBack ? 'green' : 'cyan'
    );
  }

  // ===========================================================================
  // TAB [3] BLOCKCHAIN & FLOWS (ON-CHAIN VALUATION + SUPPLY ABSORPTION)
  // ===========================================================================

  private renderBlockchainFlowsTab(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec, onchainTimeframe, scale, overlays } = params;
    const { onchainFlows, mempool, metrics } = data;
    const gap = 6;

    const topH = Math.floor((rect.height - gap) * 0.55);
    const botY = rect.y + topH + gap;
    const botH = Math.max(150, rect.height - topH - gap);

    // --- TOP ROW (PANEL A): LEFT STH/SOPR/MVRV SCOPE + RIGHT GAUGES & HASH RIBBONS ---
    const leftW = Math.floor((rect.width - gap) * 0.57);
    const rightX = rect.x + leftW + gap;
    const rightW = Math.max(260, rect.width - leftW - gap);

    const sth = onchainFlows.sth;
    const sthDate = sth.asOfDate || sth.asOfDateStr;
    const sthDateShort = sthDate && sthDate.length >= 10 ? formatShortIsoDate(sthDate) : '';
    const sthFresh: FreshnessBadge = sth.isProxy
      ? { text: sthDateShort ? `◈ 155D PROXY · ${sthDateShort}` : '◈ 155D PROXY', tone: 'cyan' }
      : sth.isDelayedFreeTier || sth.lagDays >= 3
        ? {
            text: sthDateShort
              ? `◷ ${sth.lagDays || 7}D LAG (${sthDateShort})`
              : `◷ ${sth.lagDays || 7}D LAG`,
            tone: 'amber',
          }
        : formatFreshnessBadge('DAILY', sthDate, onchainFlows.lastUpdatedMs);

    const scopeInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: leftW, height: topH },
      {
        title: 'SPOT vs STH REALIZED PRICE',
        subtitle: `STH-RP ${formatUsd(sth.realizedPrice, 0)} (${formatPct(sth.distancePct, 1)})`,
        badgeText: sthFresh.text,
        badgeTone: sthFresh.tone,
        accentColor: sth.dipBuySignal ? THEME.TEXT_PRIMARY : THEME.ACCENT_CYAN,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t3_sth_scope', hoverEnabled, params.hoveredButtonId),
      }
    );

    // Toolbar inside STH Scope: 90D/1Y/4Y + LOG/LIN + SOPR/MVRV oscillator + STH DIP BUY indicator
    const tbH = 21;
    const hov = hoverEnabled ? params.hoveredButtonId : null;
    let tx = scopeInner.x;
    const maxR = scopeInner.x + scopeInner.width;

    const ocTfs: readonly BtcTimeframe[] = ['90D', '1Y', '4Y'];
    for (const tf of ocTfs) {
      const id = `${BTC_UI_IDS.TF_PREFIX}${tf}`;
      const bw = this.measureMicroPillW(ctx, tf, 34);
      if (tx + bw > maxR) break;
      drawChromeButton(
        ctx,
        { x: tx, y: scopeInner.y, width: bw, height: tbH },
        tf,
        { id, accent: 'green', active: onchainTimeframe === tf, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      tx += bw + 4;
    }

    const activeOcOsc: BtcLowerOscillator =
      params.oscillator === 'MVRV' ? 'MVRV' : 'STH_SOPR';

    tx += 4;
    for (const osc of ONCHAIN_OSCILLATORS) {
      const id = `${BTC_UI_IDS.OSC_PREFIX}${osc.id}`;
      const bw = this.measureMicroPillW(ctx, osc.label, 46);
      if (tx + bw > maxR) break;
      drawChromeButton(
        ctx,
        { x: tx, y: scopeInner.y, width: bw, height: tbH },
        osc.label,
        { id, accent: 'amber', active: activeOcOsc === osc.id, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      tx += bw + 4;
    }

    // Inline right status badge showing STH SOPR readout or Dip Buy Lamp
    const soprVal = onchainFlows.sth.sopr;
    const soprBadge = onchainFlows.sth.dipBuySignal
      ? '● STH DIP BUY (SOPR ~1.0)'
      : `SOPR ${soprVal !== null ? soprVal.toFixed(3) : '--'}`;
    if (maxR - tx > 90) {
      ctx.save();
      ctx.font = font('micro', 12);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = onchainFlows.sth.dipBuySignal ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER_HI;
      drawEllipsizedText(ctx, soprBadge, maxR - 2, scopeInner.y + tbH * 0.5, maxR - tx - 6);
      ctx.restore();
    }

    const ocChartsY = scopeInner.y + tbH + 4;
    const ocChartsH = Math.max(90, scopeInner.height - tbH - 4);
    const ocMainH = Math.floor(ocChartsH * 0.64);
    const ocOscY = ocChartsY + ocMainH + 4;
    const ocOscH = Math.max(36, ocChartsH - ocMainH - 4);

    const candles = filterCandlesByTimeframe(data.history, onchainTimeframe);
    const mainRes = drawMainPriceChart(
      ctx,
      { x: scopeInner.x, y: ocChartsY, width: scopeInner.width, height: ocMainH },
      {
        candles,
        liveSpotPrice: data.spot.price,
        athPrice: metrics.ath.athPrice,
        scale,
        overlays: {
          ...overlays,
          logBands: false,
          sthRealizedPrice: true,
        },
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
        sthRealizedPriceLatest: onchainFlows.sth.realizedPrice,
      }
    );

    drawLowerOscillatorChart(
      ctx,
      { x: scopeInner.x, y: ocOscY, width: scopeInner.width, height: ocOscH },
      {
        candles,
        mode: activeOcOsc,
        hoveredIndex: mainRes.hoveredIndex,
        fallbackSeries:
          activeOcOsc === 'MVRV' ? onchainFlows.mvrv.history : onchainFlows.sth.soprHistory,
        badgePrefix:
          activeOcOsc === 'MVRV'
            ? onchainFlows.mvrv.isDelayedFreeTier || onchainFlows.mvrv.lagDays >= 3
              ? `MVRV (◷${onchainFlows.mvrv.lagDays || 7}D)`
              : onchainFlows.mvrv.isEntityAdjusted
                ? 'ENTITY MVRV'
                : 'NET MVRV'
            : sth.isProxy
              ? 'STH-SOPR (PROXY)'
              : sth.isDelayedFreeTier || sth.lagDays >= 3
                ? `STH-SOPR (◷${sth.lagDays || 7}D)`
                : 'STH-SOPR',
      }
    );

    // Top-Right Stack: MVRV + LTH 30D Net Position (top 48%) over Miner Hash Ribbons (bottom 52%)
    const gaugesH = Math.floor((topH - gap) * 0.48);
    const hashY = rect.y + gaugesH + gap;
    const hashH = Math.max(84, topH - gaugesH - gap);
    const gHalfW = Math.floor((rightW - gap) * 0.5);

    const mvrv = onchainFlows.mvrv;
    const mvrvDate = mvrv.asOfDate || mvrv.asOfDateStr;
    const mvrvDelayed = mvrv.isDelayedFreeTier || mvrv.lagDays >= 3;
    const mvrvFresh = formatFreshnessBadge(
      mvrvDelayed ? 'DELAYED_7D' : 'DAILY',
      mvrvDate,
      onchainFlows.lastUpdatedMs,
      {
        isDelayedFreeTier: mvrvDelayed,
        lagDays: mvrv.lagDays,
      }
    );
    const mvrvVal = safeNum(mvrv.value, 1.5);
    const mvrvCol = mvrv.isDeepValueAlert
      ? THEME.ACCENT_CYAN
      : mvrv.isTopAlert
        ? THEME.ALERT_RED_TEXT
        : THEME.TEXT_PRIMARY;
    const mvrvSourceShort = mvrv.isEntityAdjusted ? 'ENTITY-ADJ' : 'NET MVRV';
    const mvrvInner = drawNostromoPanelFrame(
      ctx,
      { x: rightX, y: rect.y, width: gHalfW, height: gaugesH },
      {
        title: 'MVRV RATIO',
        subtitle: mvrvSourceShort,
        badgeText: mvrvFresh.text,
        badgeTone: mvrv.isTopAlert ? 'red' : mvrvFresh.tone,
        accentColor: mvrvCol,
        timeSec,
        ...this.helpOpts('t3_mvrv', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawAvionicsArcGauge(ctx, mvrvInner, {
      label: `${mvrvSourceShort} · ${mvrv.zone}`,
      valueText: `${mvrvVal.toFixed(2)}x`,
      subText:
        mvrvVal < 1.0
          ? 'DEEP VAL (<1x · >3x TOP)'
          : mvrvVal > 3.0
            ? 'CYCLE TOP (<1x · >3x)'
            : '<1 VAL · >3 TOP',
      subColor: mvrvCol,
      normalized: clamp01((mvrvVal - 0.5) / 3.3),
      accentColor: mvrvCol,
      zones: [
        { from: 0, to: 0.16, color: 'rgba(76, 238, 255, 0.55)' },
        { from: 0.16, to: 0.52, color: 'rgba(68, 255, 119, 0.40)' },
        { from: 0.52, to: 0.76, color: 'rgba(255, 176, 0, 0.45)' },
        { from: 0.76, to: 1.0, color: 'rgba(255, 74, 56, 0.60)' },
      ],
    });

    const lth = onchainFlows.lthNetPosition30d;
    const lthDate = lth.asOfDate || lth.asOfDateStr;
    const lthDelayed = !lth.isProxy && (lth.isDelayedFreeTier || lth.lagDays >= 3);
    const lthDateShort = lthDate && lthDate.length >= 10 ? formatShortIsoDate(lthDate) : '';
    const lthFresh: FreshnessBadge = lthDelayed
      ? {
          text: lthDateShort
            ? `◷ ${lth.lagDays || 7}D LAG (${lthDateShort})`
            : `◷ ${lth.lagDays || 7}D LAG`,
          tone: 'amber',
        }
      : formatFreshnessBadge('DAILY', lthDate, onchainFlows.lastUpdatedMs);
    const lthBtc = lth.btcChange30d;
    const lthInner = drawNostromoPanelFrame(
      ctx,
      { x: rightX + gHalfW + gap, y: rect.y, width: rightW - gHalfW - gap, height: gaugesH },
      {
        title: lth.isProxy ? 'COLD STORAGE 30D' : 'LTH 30D NET POS',
        subtitle: lth.isProxy ? 'LTH PROXY' : '>155D COHORT',
        badgeText: lthFresh.text,
        badgeTone: lthFresh.tone,
        accentColor:
          lth.stance === 'ACCUMULATING'
            ? THEME.TEXT_PRIMARY
            : lth.stance === 'DISTRIBUTING'
              ? THEME.ACCENT_AMBER
              : THEME.TEXT_SECONDARY,
        timeSec,
        ...this.helpOpts('t3_lth_net', hoverEnabled, params.hoveredButtonId),
      }
    );
    const lthCompactText =
      lthBtc === null
        ? '--'
        : Math.abs(lthBtc) >= 1000
          ? `${lthBtc >= 0 ? '+' : ''}${Math.round(lthBtc / 1000)}K BTC`
          : formatBtcAmount(lthBtc, true);
    drawCenterZeroNeedleDial(ctx, lthInner, {
      title: lth.isProxy ? 'LTH PROXY · 30D Δ' : 'LTH 30D CHANGE',
      value: safeNum(lthBtc, 0),
      maxAbs: 250_000,
      valueText: lthCompactText,
      subText: lth.stance,
      leftTag: 'DISTRIB',
      rightTag: 'ACCUM',
      positiveColor: THEME.TEXT_PRIMARY,
      negativeColor: THEME.ACCENT_AMBER_HI,
    });

    // Bottom-Right of Top Row: Miner Hash Ribbons (30D vs 60D from mempool.space)
    const hashStatusCol =
      mempool.hashrateRibbonStatus === 'CAPITULATION'
        ? THEME.ALERT_RED_TEXT
        : mempool.hashrateRibbonStatus === 'RECOVERY'
          ? THEME.ACCENT_AMBER_HI
          : THEME.TEXT_PRIMARY;
    const hashFresh = formatFreshnessBadge('LIVE_WS', metrics.asOfDateStr, mempool.lastUpdatedMs, {
      isLive: mempool.isLive,
    });
    const hashInner = drawNostromoPanelFrame(
      ctx,
      { x: rightX, y: hashY, width: rightW, height: hashH },
      {
        title: 'HASH RIBBONS (30D / 60D)',
        subtitle: `${Math.round(mempool.hashrateEh)} EH/s · ${mempool.hashrateRibbonStatus}`,
        badgeText: hashFresh.text,
        badgeTone: mempool.hashrateRibbonStatus === 'CAPITULATION' ? 'red' : hashFresh.tone,
        accentColor: hashStatusCol,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t3_hash_ribbons', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawHashrateChart(ctx, hashInner, mempool.hashrateHistory, params.cursor, hoverEnabled);

    // --- BOTTOM ROW (PANEL B): 3-ACROSS SUPPLY ABSORPTION & SPOT FLOWS ---
    const col1W = Math.floor((rect.width - gap * 2) * 0.37);
    const col2W = Math.floor((rect.width - gap * 2) * 0.31);
    const col3W = Math.max(200, rect.width - gap * 2 - col1W - col2W);

    // Card (1) Bottom-Left: 5D Rolling Spot BTC ETF Net Flows vs ~450 BTC/day Issuance
    const etf = onchainFlows.etfFlows;
    const etfFresh = formatFreshnessBadge(etf.cadence, etf.asOfDateStr, etf.lastUpdatedMs, {
      isLive: etf.isLive,
    });
    const etfInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: botY, width: col1W, height: botH },
      {
        title: 'US SPOT BTC ETF FLOWS',
        subtitle: `5D NET ${formatBtcAmount(etf.rolling5dNetBtc, true)} (${
          etf.rolling5dNetUsdM >= 0 ? '+' : ''
        }$${Math.round(etf.rolling5dNetUsdM)}M)`,
        badgeText: etf.bullishAbsorptionFlag ? '★ >2X ABSORB' : etfFresh.text,
        badgeTone: etf.bullishAbsorptionFlag ? 'live' : etfFresh.tone,
        accentColor: etf.bullishAbsorptionFlag ? THEME.TEXT_PRIMARY : THEME.ACCENT_CYAN,
        timeSec,
        ...this.helpOpts('t3_etf_flows', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawFlowAbsorptionBars(ctx, etfInner, {
      bars: etf.daily.slice(-10).map((d) => ({
        dateStr: d.date,
        btcFlow: safeNum(d.netFlowBtc, 0),
      })),
      rolling5dAvgBtc: etf.avgDaily5dBtc,
      dailyIssuanceBtc: etf.dailyIssuanceBtc,
      absorptionMultiple: etf.absorptionMultiple,
      bullishFlag: etf.bullishAbsorptionFlag,
    });

    // Card (2) Bottom-Center: Coinbase vs Offshore Spot Premium %
    const cb = onchainFlows.coinbasePremium;
    const cbFresh = formatFreshnessBadge('LIVE_WS', metrics.asOfDateStr, cb.lastUpdatedMs, {
      isLive: cb.isLive,
    });
    const cbVal = cb.premiumPct;
    const cbInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + col1W + gap, y: botY, width: col2W, height: botH },
      {
        title: 'COINBASE PREMIUM',
        subtitle: `vs ${cb.offshoreVenueLabel || 'OFFSHORE'}`,
        badgeText: cb.institutionalBuyFlag ? '★ US BID' : cbFresh.text,
        badgeTone: cb.institutionalBuyFlag ? 'live' : cbFresh.tone,
        accentColor: cb.institutionalBuyFlag
          ? THEME.TEXT_PRIMARY
          : safeNum(cbVal, 0) < -0.05
            ? THEME.ALERT_RED_STROKE
            : THEME.ACCENT_CYAN,
        timeSec,
        ...this.helpOpts('t3_coinbase_prem', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawCenterZeroNeedleDial(ctx, cbInner, {
      title: 'US vs OFFSHORE SPOT',
      value: safeNum(cbVal, 0),
      maxAbs: 0.2,
      valueText: cbVal !== null ? formatPct(cbVal, 3) : '--',
      subText:
        cb.coinbasePrice && cb.offshorePrice
          ? `CB ${formatUsd(cb.coinbasePrice, 0)} · OFF ${formatUsd(cb.offshorePrice, 0)}`
          : 'SYNCHRONIZING VENUES',
      leftTag: 'DISCOUNT',
      rightTag: 'US PREM',
      positiveColor: THEME.TEXT_PRIMARY,
      negativeColor: THEME.ALERT_RED_TEXT,
      thresholdValue: 0.05,
      thresholdColor: THEME.TEXT_PRIMARY,
      sparkline: cb.history.map((h) => h.premiumPct),
      flagText: cb.institutionalBuyFlag
        ? 'US INSTITUTIONAL BUYING (>+0.05%)'
        : safeNum(cbVal, 0) < -0.05
          ? 'US SPOT SELLING DISCOUNT'
          : undefined,
      flagTone: cb.institutionalBuyFlag ? 'green' : 'red',
    });

    // Card (3) Bottom-Right: 30D Total Stablecoin Market Cap Change (Dry Powder Wedge + 90D Sparkline)
    const stb = onchainFlows.stablecoins;
    const stbFresh = formatFreshnessBadge(stb.cadence, stb.asOfDateStr, stb.lastUpdatedMs, {
      isLive: stb.isLive,
    });
    const stbInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + col1W + gap + col2W + gap, y: botY, width: col3W, height: botH },
      {
        title: 'STABLECOIN DRY POWDER',
        subtitle: '30D SUPPLY EXPANSION',
        badgeText: stbFresh.text,
        badgeTone: stb.expandingFlag ? 'live' : 'amber',
        accentColor: stb.expandingFlag ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_STROKE,
        timeSec,
        ...this.helpOpts('t3_stablecoins', hoverEnabled, params.hoveredButtonId),
      }
    );

    const wedgeH = Math.floor(stbInner.height * 0.62);
    const stbFill = clamp01(0.5 + stb.change30dPct / 14);
    drawLunarFuelWedge(
      ctx,
      { x: stbInner.x, y: stbInner.y, width: stbInner.width, height: wedgeH },
      {
        title: '30D MCAP DELTA',
        fuelRatio: stbFill,
        mainValue: `${formatBillions(stb.change30dUsdB, true)}`,
        subValue: `${formatPct(stb.change30dPct, 1)} · TOT ${formatBillions(stb.totalMcapUsdB)}`,
        accentColor: stb.expandingFlag ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT,
        isCritical: stb.change30dUsdB < -2,
      }
    );

    const stbSparkY = stbInner.y + wedgeH + 4;
    const stbSparkH = Math.max(36, stbInner.height - wedgeH - 4);
    drawSparklinePlot(
      ctx,
      { x: stbInner.x, y: stbSparkY, width: stbInner.width, height: stbSparkH },
      stb.history90d.map((p) => p.mcapUsdB),
      {
        color: stb.expandingFlag ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER,
        labelLeft: '90D STABLECOIN MCAP',
        labelRight: formatBillions(stb.totalMcapUsdB),
      }
    );
  }

  // ===========================================================================
  // TAB [4] MACRO PLUMBING (GLOBAL & US LIQUIDITY)
  // ===========================================================================

  private renderMacroPlumbingTab(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec } = params;
    const { macroPlumbing } = data;
    const gap = 6;

    const topH = Math.floor((rect.height - gap) * 0.54);
    const botY = rect.y + topH + gap;
    const botH = Math.max(150, rect.height - topH - gap);

    // --- TOP ROW: US NET LIQUIDITY (LEFT 58%) + GLOBAL G3 YoY% (RIGHT 42%) ---
    const topLeftW = Math.floor((rect.width - gap) * 0.58);
    const topRightX = rect.x + topLeftW + gap;
    const topRightW = Math.max(260, rect.width - topLeftW - gap);

    const nl = macroPlumbing.usNetLiquidity;
    const nlFresh = formatFreshnessBadge(nl.cadence, nl.asOfDateStr, macroPlumbing.lastUpdatedMs, {
      isLive: macroPlumbing.isLive,
    });
    const tgaTag =
      nl.tgaSource === 'FISCAL_DATA_DAILY'
        ? `TGA DAILY ${formatShortIsoDate(nl.tgaAsOfDate)}`
        : 'TGA H.4.1';
    const nlInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: topLeftW, height: topH },
      {
        title: 'US NET LIQUIDITY',
        subtitle: `WALCL − TGA − RRP · ${tgaTag}`,
        badgeText: nlFresh.text,
        badgeTone: nlFresh.tone,
        accentColor: nl.roc4wPct >= 0 ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t4_net_liq', hoverEnabled, params.hoveredButtonId),
      }
    );

    // Split US Net Liquidity panel: Left 66% Oscilloscope | Right 34% RoC Thrust + Component Ledger
    const nlChartW = Math.floor((nlInner.width - gap) * 0.66);
    const nlSideX = nlInner.x + nlChartW + gap;
    const nlSideW = Math.max(138, nlInner.width - nlChartW - gap);

    const nlPoints: MacroScopePoint[] = nl.history.map((p) => ({
      dateStr: p.dateStr,
      value: p.netLiqB / 1000, // $T for super clean axis ticks
    }));
    const nlSeries: MacroScopeSeries[] = [
      {
        id: 'us-net-liq',
        label: 'NET LIQ',
        points: nlPoints,
        color: THEME.TEXT_PRIMARY,
        axis: 'right',
        fillArea: true,
        formatValue: (v) => `$${v.toFixed(2)}T`,
      },
    ];
    // Overlay BTC spot on left axis over matching Net Liquidity timeframe!
    const startDate = nl.history[0]?.dateStr;
    if (startDate && nlPoints.length >= 2 && data.history.length >= 30) {
      const btcAligned: MacroScopePoint[] = data.history
        .filter((c) => c.dateStr >= startDate)
        .map((c) => ({ dateStr: c.dateStr, value: c.close }));
      if (btcAligned.length >= 2) {
        nlSeries.push({
          id: 'btc-overlay',
          label: 'BTC',
          points: btcAligned,
          color: THEME.ACCENT_AMBER,
          axis: 'left',
          lineWidth: 1.3,
          dash: [4, 3],
          formatValue: (v) => formatUsd(v, 0),
        });
      }
    }

    drawMultiLineMacroScope(
      ctx,
      { x: nlInner.x, y: nlInner.y, width: nlChartW, height: nlInner.height },
      {
        series: nlSeries,
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
        formatRightAxis: (v) => `$${v.toFixed(2)}T`,
        formatLeftAxis: (v) => `$${Math.round(v / 1000)}K`,
      }
    );

    const thrustH = Math.floor((nlInner.height - 6) * 0.56);
    drawBidirectionalThrustBars(
      ctx,
      { x: nlSideX, y: nlInner.y, width: nlSideW, height: thrustH },
      {
        title: 'LIQUIDITY IMPULSE',
        maxAbs: 6,
        unitSuffix: '%',
        rows: [
          {
            label: '4W RoC',
            value: nl.roc4wPct,
            valueText: formatPct(nl.roc4wPct, 1),
            subValue: formatBillions(nl.roc4wDeltaB, true),
          },
          {
            label: '13W RoC',
            value: nl.roc13wPct,
            valueText: formatPct(nl.roc13wPct, 1),
            subValue: formatBillions(nl.roc13wDeltaB, true),
          },
        ],
      }
    );

    // Compact 3-Row Liquidity Plumbing Ledger (WALCL, TGA, RRP)
    const ledgerY = nlInner.y + thrustH + 6;
    const ledgerH = Math.max(54, nlInner.height - thrustH - 6);
    this.drawKeyValueBox(ctx, { x: nlSideX, y: ledgerY, width: nlSideW, height: ledgerH }, [
      { k: 'FED WALCL', v: formatBillions(nl.walclB), col: THEME.TEXT_BRIGHT },
      {
        k: nl.tgaSource === 'FISCAL_DATA_DAILY' ? 'TGA (DAILY)' : 'TGA (H.4.1)',
        v: `−${formatBillions(nl.tgaB)}`,
        col: THEME.ACCENT_AMBER_HI,
      },
      { k: 'ON RRP', v: `−${formatBillions(nl.rrpB)}`, col: THEME.ACCENT_CYAN },
    ]);

    // Top-Right: Global G3 Central Bank Balance Sheet YoY% (Fed + ECB + BoJ)
    const g3 = macroPlumbing.g3BalanceSheet;
    const g3Fresh = formatFreshnessBadge(g3.cadence, g3.asOfDateStr, macroPlumbing.lastUpdatedMs, {
      isLive: macroPlumbing.isLive,
    });
    const g3Inner = drawNostromoPanelFrame(
      ctx,
      { x: topRightX, y: rect.y, width: topRightW, height: topH },
      {
        title: 'GLOBAL G3 LIQUIDITY YoY%',
        subtitle: `FED+ECB+BOJ ${formatBillions(g3.totalUsdB)}`,
        badgeText: g3Fresh.text,
        badgeTone: g3.yoyPct >= 0 ? 'live' : 'amber',
        accentColor: g3.yoyPct >= 0 ? THEME.ACCENT_CYAN : THEME.ACCENT_AMBER,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t4_g3_yoy', hoverEnabled, params.hoveredButtonId),
      }
    );

    const g3StripH = 44;
    const g3ChartH = Math.max(70, g3Inner.height - g3StripH - 5);
    const g3Pts: MacroScopePoint[] = g3.history
      .filter((p) => p.yoyPct !== null && Number.isFinite(p.yoyPct))
      .map((p) => ({ dateStr: p.dateStr, value: p.yoyPct! }));

    drawMultiLineMacroScope(
      ctx,
      { x: g3Inner.x, y: g3Inner.y, width: g3Inner.width, height: g3ChartH },
      {
        series: [
          {
            id: 'g3-yoy',
            label: 'G3 YoY%',
            points: g3Pts,
            color: THEME.ACCENT_CYAN,
            fillArea: true,
            formatValue: (v) => formatPct(v, 1),
          },
        ],
        refLines: [
          {
            value: 0,
            label: '0% DATUM',
            color: THEME.ACCENT_AMBER,
            shadeBelow: 'rgba(255, 74, 56, 0.08)',
          },
        ],
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
        formatRightAxis: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`,
      }
    );

    // Compact 3-cell Central Bank Breakdown Strip
    const g3StripY = g3Inner.y + g3ChartH + 5;
    this.drawMiniTripleMetricStrip(ctx, { x: g3Inner.x, y: g3StripY, width: g3Inner.width, height: g3StripH }, [
      { label: 'FED', value: formatBillions(g3.fedUsdB), accent: THEME.TEXT_PRIMARY },
      { label: 'ECB (USD)', value: formatBillions(g3.ecbUsdB), accent: THEME.ACCENT_CYAN },
      { label: 'BOJ (USD)', value: formatBillions(g3.bojUsdB), accent: THEME.ACCENT_AMBER_HI },
    ]);

    // --- BOTTOM ROW (3-ACROSS): TIPS/USD + BANK RESERVES WEDGE + SOFR-IORB ALTIMETER ---
    const bCol1W = Math.floor((rect.width - gap * 2) * 0.46);
    const bCol2W = Math.floor((rect.width - gap * 2) * 0.28);
    const bCol3W = Math.max(180, rect.width - gap * 2 - bCol1W - bCol2W);

    // Card (1) Bottom-Left: 10Y TIPS Real Yield (DFII10) & Broad USD (DTWEXBGS) Dual-Axis Scope
    const tips = macroPlumbing.realYield10y;
    const usd = macroPlumbing.broadUsd;
    const ratesFresh = formatFreshnessBadge('DAILY', tips.asOfDateStr, macroPlumbing.lastUpdatedMs, {
      isLive: macroPlumbing.isLive,
    });
    const ratesInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: botY, width: bCol1W, height: botH },
      {
        title: '10Y REAL YIELD vs BROAD USD',
        subtitle: `TIPS 4W ${formatBps(tips.change4wBps)} · USD 4W ${formatPct(usd.change4wPct, 1)}`,
        badgeText: ratesFresh.text,
        badgeTone: ratesFresh.tone,
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t4_tips_usd', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawMultiLineMacroScope(ctx, ratesInner, {
      series: [
        {
          id: 'dfii10',
          label: '10Y TIPS',
          points: tips.history,
          color: THEME.ACCENT_AMBER_HI,
          axis: 'right',
          formatValue: (v) => `${v.toFixed(2)}%`,
        },
        {
          id: 'dtwexbgs',
          label: 'BROAD USD',
          points: usd.history,
          color: THEME.ACCENT_CYAN,
          axis: 'left',
          lineWidth: 1.5,
          formatValue: (v) => v.toFixed(1),
        },
      ],
      refLines: [
        { value: 2.0, label: '2.0% TIGHT', color: 'rgba(255, 86, 60, 0.55)', axis: 'right' },
      ],
      cursor: params.cursor,
      hoverEnabled,
      timeSec,
      formatRightAxis: (v) => `${v.toFixed(2)}%`,
      formatLeftAxis: (v) => v.toFixed(0),
    });

    // Card (2) Bottom-Center: Bank Reserves (WRESBAL) Lunar-Lander Fuel Wedge
    const res = macroPlumbing.bankReserves;
    const resCritical = res.latestB < res.adequateFloorB;
    const resFresh = formatFreshnessBadge('WEEKLY_H41', res.asOfDateStr, macroPlumbing.lastUpdatedMs, {
      isLive: macroPlumbing.isLive,
    });
    const resInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + bCol1W + gap, y: botY, width: bCol2W, height: botH },
      {
        title: 'BANK RESERVES',
        subtitle: '$3.0T FLOOR',
        badgeText: resCritical ? '▲ LOW RES' : resFresh.text,
        badgeTone: resCritical ? 'red' : resFresh.tone,
        accentColor: resCritical ? THEME.ALERT_RED_STROKE : THEME.TEXT_PRIMARY,
        timeSec,
        ...this.helpOpts('t4_bank_reserves', hoverEnabled, params.hoveredButtonId),
      }
    );
    // Map reserves smoothly from $2.0T (empty) -> $4.2T (full)
    const resRatio = clamp01((res.latestB - 2000) / 2200);
    drawLunarFuelWedge(ctx, resInner, {
      title: 'FED WRESBAL BUFFER',
      fuelRatio: resRatio,
      mainValue: formatBillions(res.latestB),
      subValue: `4W ${formatBillions(res.change4wB, true)} · ${resCritical ? 'SCARCE' : 'AMPLE'}`,
      accentColor: resCritical ? THEME.ALERT_RED_TEXT : THEME.TEXT_PRIMARY,
      isCritical: resCritical,
      sparkline: res.history.slice(-30).map((p) => p.value),
    });

    // Card (3) Bottom-Right: Funding Stress (SOFR − IORB) Vertical Lunar-Lander Altimeter
    const stress = macroPlumbing.fundingStress;
    const stressFresh = formatFreshnessBadge('DAILY', stress.asOfDateStr, macroPlumbing.lastUpdatedMs, {
      isLive: macroPlumbing.isLive,
    });
    const stressInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + bCol1W + gap + bCol2W + gap, y: botY, width: bCol3W, height: botH },
      {
        title: 'FUNDING STRESS',
        subtitle: `SOFR ${stress.sofrPct.toFixed(2)}% · IORB ${stress.iorbPct.toFixed(2)}%`,
        badgeText: stress.dangerFlag ? '▲ >+5 BPS' : stressFresh.text,
        badgeTone: stress.dangerFlag ? 'red' : stressFresh.tone,
        accentColor: stress.dangerFlag ? THEME.ALERT_RED_STROKE : THEME.TEXT_PRIMARY,
        timeSec,
        ...this.helpOpts('t4_sofr_iorb', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawStressAltimeterTape(ctx, stressInner, {
      title: 'SOFR − IORB SPREAD',
      value: stress.spreadBps,
      minVal: -12,
      maxVal: 18,
      dangerThreshold: 5,
      dangerLabel: '+5 BP',
      valueText: formatBps(stress.spreadBps, 1),
      statusText: stress.dangerFlag ? 'REPO LIQUIDITY ALARM' : 'PLUMBING NOMINAL',
      isAlarm: stress.dangerFlag,
      timeSec,
    });
  }

  // ===========================================================================
  // TAB [5] CROSS-ASSET REGIMES & RISK CONTAGION
  // ===========================================================================

  private renderCrossAssetTab(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec } = params;
    const { crossAsset } = data;
    const gap = 6;

    const topH = Math.floor((rect.height - gap) * 0.50);
    const botY = rect.y + topH + gap;
    const botH = Math.max(150, rect.height - topH - gap);

    // --- TOP ROW: US HY OAS + ALTIMETER (LEFT 52%) | USD/JPY vs VIX CARRY (RIGHT 48%) ---
    const topLeftW = Math.floor((rect.width - gap) * 0.52);
    const topRightX = rect.x + topLeftW + gap;
    const topRightW = Math.max(260, rect.width - topLeftW - gap);

    const hy = crossAsset.hyOas;
    const hyFresh = formatFreshnessBadge(crossAsset.cadence, hy.asOfDateStr, crossAsset.lastUpdatedMs, {
      isLive: crossAsset.isLive,
    });
    const hyInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: topLeftW, height: topH },
      {
        title: 'US HIGH-YIELD CREDIT (HY OAS)',
        subtitle: `4W Δ ${formatBps(hy.delta4wBps)}`,
        badgeText: hy.contagionFlag ? '▲ CONTAGION' : hyFresh.text,
        badgeTone: hy.contagionFlag ? 'red' : hyFresh.tone,
        accentColor: hy.contagionFlag ? THEME.ALERT_RED_STROKE : THEME.TEXT_PRIMARY,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t5_hy_oas', hoverEnabled, params.hoveredButtonId),
      }
    );

    const altW = Math.max(122, Math.min(168, Math.floor(hyInner.width * 0.30)));
    const hyChartW = Math.max(160, hyInner.width - altW - gap);
    drawMultiLineMacroScope(
      ctx,
      { x: hyInner.x, y: hyInner.y, width: hyChartW, height: hyInner.height },
      {
        series: [
          {
            id: 'hy-oas',
            label: 'HY OAS',
            points: hy.history.map((p) => ({ dateStr: p.dateStr, value: p.bps })),
            color: hy.contagionFlag ? THEME.ALERT_RED_TEXT : THEME.ACCENT_AMBER_HI,
            fillArea: true,
            formatValue: (v) => `${Math.round(v)} bps`,
          },
        ],
        refLines: [
          {
            value: 450,
            label: '450 CONTAGION',
            color: THEME.ALERT_RED_STROKE,
            shadeAbove: 'rgba(255, 62, 48, 0.14)',
          },
          {
            value: 300,
            label: '300 CALM',
            color: 'rgba(68, 255, 119, 0.80)',
            dash: [3, 4],
          },
        ],
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
        formatRightAxis: (v) => `${Math.round(v)}`,
      }
    );

    drawStressAltimeterTape(
      ctx,
      { x: hyInner.x + hyChartW + gap, y: hyInner.y, width: altW, height: hyInner.height },
      {
        title: 'CREDIT STRESS',
        value: hy.latestBps,
        minVal: 200,
        maxVal: 700,
        dangerThreshold: 450,
        dangerLabel: '450 BP',
        valueText: `${Math.round(hy.latestBps)} bps`,
        statusText: hy.contagionFlag ? 'CONTAGION RISK' : 'SPREADS CALM',
        isAlarm: hy.contagionFlag,
        timeSec,
      }
    );

    // Top-Right: FX Carry Unwind Monitor (USD/JPY + VIX)
    const fx = crossAsset.fxCarry;
    const fxFresh = formatFreshnessBadge(crossAsset.cadence, fx.asOfDateStr, crossAsset.lastUpdatedMs, {
      isLive: crossAsset.isLive,
    });
    const fxInner = drawNostromoPanelFrame(
      ctx,
      { x: topRightX, y: rect.y, width: topRightW, height: topH },
      {
        title: 'FX CARRY UNWIND (USD/JPY · VIX)',
        subtitle: `JPY 4W ${formatPct(fx.usdjpyChange4wPct, 1)} · VIX ${fx.vix.toFixed(1)}`,
        badgeText: fx.carryUnwindFlag ? '▲ CARRY UNWIND' : fxFresh.text,
        badgeTone: fx.carryUnwindFlag ? 'red' : fxFresh.tone,
        accentColor: fx.carryUnwindFlag ? THEME.ALERT_RED_STROKE : THEME.ACCENT_CYAN,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t5_fx_carry', hoverEnabled, params.hoveredButtonId),
      }
    );

    drawMultiLineMacroScope(ctx, fxInner, {
      series: [
        {
          id: 'usdjpy',
          label: 'USD/JPY',
          points: fx.usdjpyHistory,
          color: THEME.ACCENT_CYAN,
          axis: 'right',
          formatValue: (v) => v.toFixed(1),
        },
        {
          id: 'vix',
          label: 'VIX',
          points: fx.vixHistory,
          color: fx.carryUnwindFlag ? THEME.ALERT_RED_TEXT : THEME.ACCENT_AMBER_HI,
          axis: 'left',
          lineWidth: 1.5,
          formatValue: (v) => v.toFixed(1),
        },
      ],
      refLines: [
        {
          value: 25,
          label: 'VIX 25 STRESS',
          color: 'rgba(255, 86, 60, 0.85)',
          axis: 'left',
          shadeAbove: 'rgba(255, 62, 48, 0.08)',
        },
        {
          value: 15,
          label: 'VIX 15 CALM',
          color: 'rgba(68, 255, 119, 0.80)',
          axis: 'left',
          dash: [3, 4],
        },
      ],
      cursor: params.cursor,
      hoverEnabled,
      timeSec,
      formatRightAxis: (v) => v.toFixed(0),
      formatLeftAxis: (v) => v.toFixed(0),
    });

    // --- BOTTOM ROW (3-ACROSS): BTC/XAU + BTC/NDX + 30D CORRELATION MATRIX ---
    const bW1 = Math.floor((rect.width - gap * 2) * 0.34);
    const bW2 = Math.floor((rect.width - gap * 2) * 0.33);
    const bW3 = Math.max(200, rect.width - gap * 2 - bW1 - bW2);

    // Card (1) Bottom-Left: BTC/XAU + 200D SMA + Compact Gold Parity Strip
    const xau = crossAsset.btcXau;
    const parity = crossAsset.goldParity;
    const xauFresh = formatFreshnessBadge(crossAsset.cadence, xau.asOfDateStr, crossAsset.lastUpdatedMs, {
      isLive: xau.isLive,
    });
    const xauInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: botY, width: bW1, height: botH },
      {
        title: 'BTC / XAU + 200D SMA',
        subtitle: xau.aboveSma200d ? 'ABOVE 200D TREND' : 'BELOW 200D TREND',
        badgeText: xauFresh.text,
        badgeTone: xau.aboveSma200d ? 'live' : 'amber',
        accentColor: xau.aboveSma200d ? THEME.ACCENT_AMBER_HI : THEME.ACCENT_AMBER,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t5_btc_xau', hoverEnabled, params.hoveredButtonId),
      }
    );

    const footerStripH = 22;
    const xauScopeH = Math.max(70, xauInner.height - footerStripH - 4);
    drawMultiLineMacroScope(
      ctx,
      { x: xauInner.x, y: xauInner.y, width: xauInner.width, height: xauScopeH },
      {
        series: [
          {
            id: 'btc-xau',
            label: 'BTC/XAU',
            points: xau.history.map((p) => ({ dateStr: p.dateStr, value: p.ratio })),
            color: THEME.ACCENT_AMBER_HI,
            fillArea: true,
            formatValue: (v) => `${v.toFixed(1)} oz`,
          },
          {
            id: 'btc-xau-200',
            label: '200D',
            points: xau.history
              .filter((p) => p.sma200d !== null)
              .map((p) => ({ dateStr: p.dateStr, value: p.sma200d! })),
            color: THEME.ACCENT_CYAN,
            lineWidth: 1.35,
            dash: [5, 3],
            formatValue: (v) => `${v.toFixed(1)} oz`,
          },
        ],
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
        formatRightAxis: (v) => `${v >= 100 ? Math.round(v) : v.toFixed(1)}oz`,
      }
    );

    const parityTxt = `GOLD PARITY ${
      parity.btcPctOfGold !== null ? `${parity.btcPctOfGold.toFixed(1)}%` : '--'
    } · 100% = ${formatUsdCompact(parity.goldParityBtcPriceUsd)}`;
    this.drawStatusStripBar(
      ctx,
      { x: xauInner.x, y: xauInner.y + xauScopeH + 4, width: xauInner.width, height: footerStripH },
      parityTxt,
      xau.aboveSma200d ? 'amber' : 'cyan'
    );

    // Card (2) Bottom-Center: BTC/NDX + 200D SMA
    const ndx = crossAsset.btcNdx;
    const ndxFresh = formatFreshnessBadge(crossAsset.cadence, ndx.asOfDateStr, crossAsset.lastUpdatedMs, {
      isLive: ndx.isLive,
    });
    const ndxInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + bW1 + gap, y: botY, width: bW2, height: botH },
      {
        title: 'BTC / NDX + 200D SMA',
        subtitle: ndx.aboveSma200d ? 'TECH OUTPERFORM' : 'TECH UNDERPERFORM',
        badgeText: ndxFresh.text,
        badgeTone: ndx.aboveSma200d ? 'live' : 'amber',
        accentColor: ndx.aboveSma200d ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER,
        timeSec,
        showGrid: false,
        ...this.helpOpts('t5_btc_ndx', hoverEnabled, params.hoveredButtonId),
      }
    );

    const ndxScopeH = Math.max(70, ndxInner.height - footerStripH - 4);
    drawMultiLineMacroScope(
      ctx,
      { x: ndxInner.x, y: ndxInner.y, width: ndxInner.width, height: ndxScopeH },
      {
        series: [
          {
            id: 'btc-ndx',
            label: 'BTC/NDX',
            points: ndx.history.map((p) => ({ dateStr: p.dateStr, value: p.ratio })),
            color: THEME.TEXT_PRIMARY,
            fillArea: true,
            formatValue: (v) => v.toFixed(2),
          },
          {
            id: 'btc-ndx-200',
            label: '200D',
            points: ndx.history
              .filter((p) => p.sma200d !== null)
              .map((p) => ({ dateStr: p.dateStr, value: p.sma200d! })),
            color: THEME.ACCENT_AMBER,
            lineWidth: 1.35,
            dash: [5, 3],
            formatValue: (v) => v.toFixed(2),
          },
        ],
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
        formatRightAxis: (v) => v.toFixed(2),
      }
    );

    const ndxStripTxt = `vs 200D ${formatPct(ndx.distanceFrom200dPct, 1)} · 2Y RNG ${Math.round(
      ndx.pctOf2YRange
    )}%${ndx.change1YPct !== null ? ` · 1Y ${formatPct(ndx.change1YPct, 0)}` : ''}`;
    this.drawStatusStripBar(
      ctx,
      { x: ndxInner.x, y: ndxInner.y + ndxScopeH + 4, width: ndxInner.width, height: footerStripH },
      ndxStripTxt,
      ndx.aboveSma200d ? 'green' : 'amber'
    );

    // Card (3) Bottom-Right: 30D Rolling Cross-Asset Correlation Matrix (BTC, QQQ, GLD, USD)
    const corr = crossAsset.correlation30d;
    const corrRegime =
      corr.btcVsQqq >= 0.48
        ? 'RISK-ON TECH BETA'
        : corr.btcVsGld >= 0.35
          ? 'MONETARY GOLD HEDGE'
          : corr.btcVsUsd <= -0.40
            ? 'ANTI-DOLLAR LIQUIDITY'
            : 'IDIOSYNCRATIC DECOUPLED';
    const corrFresh = formatFreshnessBadge(crossAsset.cadence, corr.asOfDateStr, crossAsset.lastUpdatedMs, {
      isLive: crossAsset.isLive,
    });
    const corrInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + bW1 + gap + bW2 + gap, y: botY, width: bW3, height: botH },
      {
        title: '30D CORRELATION MATRIX',
        badgeText: corrFresh.text,
        badgeTone: corrFresh.tone,
        accentColor: THEME.ACCENT_CYAN,
        timeSec,
        ...this.helpOpts('t5_corr_matrix', hoverEnabled, params.hoveredButtonId),
      }
    );
    drawCorrelationMatrixHeatmap(ctx, corrInner, {
      labels: corr.labels,
      matrix: corr.matrix,
      windowDays: Math.max(30, corr.overlappingDays || 30),
      regimeTag: corrRegime,
    });
  }

  // ===========================================================================
  // MU-TH-UR ANALYST BRIEFING MODAL (BEGINNER-FRIENDLY TAB STORY & PANEL INTEL)
  // ===========================================================================

  private renderIntelBriefingModal(
    ctx: CanvasRenderingContext2D,
    params: BtcCockpitRenderParams,
    view: BtcIntelModalView
  ): void {
    const { width: w, height: h, data, activeStation } = params;
    const tabPanels = getPanelsForTab(activeStation);
    const story = getTabLiveStory(activeStation, data);

    const isStory = view === 'STORY';
    const activeSpec = isStory ? null : getPanelIntel(view);
    const activeVerdict = activeSpec ? activeSpec.getLiveVerdict(data) : null;

    const modalAccent = isStory
      ? intelToneColor(story.headlineTone)
      : intelToneColor(activeVerdict!.tone);

    const fm = drawModalFrame(
      ctx,
      w,
      h,
      {
        title: isStory
          ? `BRIEFING // ${story.tabTitle}`
          : `${activeSpec!.title} // "${activeSpec!.nickname}"`,
        subtitle: isStory
          ? story.subtitle
          : 'PLAIN-ENGLISH BRIEFING · [←]/[→] STEP · [ESC] CLOSE',
        width: Math.min(920, w - 32),
        height: Math.min(626, h - TOP_CHROME_BAR_HEIGHT - 28),
        scrimTopY: TOP_CHROME_BAR_HEIGHT,
        accentColor: modalAccent,
        rightBadge: isStory
          ? {
              text: story.headlineBadge,
              tone: intelToneToModalTone(story.headlineTone),
            }
          : {
              text: activeVerdict!.badge,
              tone: intelToneToModalTone(activeVerdict!.tone),
            },
      },
      this.buttons
    );

    this.activeIntelModalRect = { x: fm.bx, y: fm.by, width: fm.boxW, height: fm.boxH };

    const hov = params.hoveredButtonId;
    const cx = fm.contentX;
    const cw = fm.contentW;

    // 1. Top Selector Pill Strip: [★ TAB STORY] + clickable pill for every panel on this tab (auto-wraps cleanly!)
    const pillH = 22;
    const pillGapX = 5;
    const pillGapY = 4;
    let px = cx;
    let py = fm.contentY - 4;
    const maxPillRight = cx + cw;

    const selectorItems: Array<{ id: string; label: string; active: boolean; isStoryPill?: boolean }> = [
      { id: BTC_UI_IDS.INTEL_STORY, label: '★ TAB STORY', active: isStory, isStoryPill: true },
      ...tabPanels.map((p) => ({
        id: `${BTC_UI_IDS.INTEL_SELECT_PREFIX}${p.id}`,
        label: p.shortLabel,
        active: view === p.id,
      })),
    ];

    for (const item of selectorItems) {
      const pw = this.measureMicroPillW(ctx, item.label, item.isStoryPill ? 94 : 58);
      if (px > cx && px + pw > maxPillRight) {
        px = cx;
        py += pillH + pillGapY;
      }
      drawChromeButton(
        ctx,
        { x: px, y: py, width: Math.min(pw, cw), height: pillH },
        item.label,
        {
          id: item.id,
          accent: item.isStoryPill ? 'amber' : 'cyan',
          active: item.active,
          hovered: hov === item.id,
          fontPx: 12,
        },
        this.buttons
      );
      px += pw + pillGapX;
    }

    const bodyTop = py + pillH + 10;
    const bodyBot = fm.footerY - 8;
    const bodyH = Math.max(160, bodyBot - bodyTop);

    // 2. Render Body (Either Tab 10-Second Live Story OR Specific Panel Deep Dive)
    if (isStory) {
      this.renderIntelTabStoryBody(ctx, { x: cx, y: bodyTop, width: cw, height: bodyH }, story, data, hov);
    } else if (activeSpec && activeVerdict) {
      this.renderIntelPanelDeepDiveBody(
        ctx,
        { x: cx, y: bodyTop, width: cw, height: bodyH },
        activeSpec,
        activeVerdict
      );
    }

    // 3. Footer Navigation Bar ([←] PREV | [→] NEXT | Step Counter | [✕] CLOSE [ESC])
    const order: BtcIntelModalView[] = ['STORY', ...tabPanels.map((p) => p.id)];
    const curIdx = Math.max(0, order.indexOf(view));
    const footH = 30;
    const footY = fm.footerY + 4;

    const prevW = this.measureMicroPillW(ctx, '◄ [←] PREV', 92);
    const nextW = this.measureMicroPillW(ctx, '[→] NEXT ►', 92);
    const closeW = this.measureMicroPillW(ctx, '✕ CLOSE [ESC]', 112);

    drawChromeButton(
      ctx,
      { x: cx, y: footY, width: prevW, height: footH },
      '◄ [←] PREV',
      { id: BTC_UI_IDS.INTEL_PREV, accent: 'cyan', hovered: hov === BTC_UI_IDS.INTEL_PREV, fontPx: 12 },
      this.buttons
    );
    drawChromeButton(
      ctx,
      { x: cx + prevW + 6, y: footY, width: nextW, height: footH },
      '[→] NEXT ►',
      { id: BTC_UI_IDS.INTEL_NEXT, accent: 'cyan', hovered: hov === BTC_UI_IDS.INTEL_NEXT, fontPx: 12 },
      this.buttons
    );
    drawChromeButton(
      ctx,
      { x: cx + cw - closeW, y: footY, width: closeW, height: footH },
      '✕ CLOSE [ESC]',
      { id: BTC_UI_IDS.INTEL_CLOSE, accent: 'amber', hovered: hov === BTC_UI_IDS.INTEL_CLOSE, fontPx: 12 },
      this.buttons
    );

    // Center step indicator
    const midLeft = cx + prevW + nextW + 14;
    const midRight = cx + cw - closeW - 8;
    if (midRight - midLeft > 80) {
      ctx.save();
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const stepLabel = isStory
        ? `TAB STORY · PAGE ${curIdx + 1} OF ${order.length}`
        : `${activeSpec!.shortLabel} · PAGE ${curIdx + 1} OF ${order.length}`;
      drawEllipsizedText(ctx, stepLabel, (midLeft + midRight) * 0.5, footY + footH * 0.5, midRight - midLeft);
      ctx.restore();
    }
  }

  private renderIntelTabStoryBody(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    story: ReturnType<typeof getTabLiveStory>,
    data: BtcOracleDataState,
    hov: string | null
  ): void {
    const gap = 8;
    const storyCol = intelToneColor(story.headlineTone);

    ctx.save();
    ctx.font = font('prose', 13);
    const storyLines = wrapTextLines(ctx, story.storyNow, rect.width - 28, 5);
    const storyLineH = 19;
    const card1H = Math.min(Math.floor(rect.height * 0.34), Math.max(76, 30 + storyLines.length * storyLineH + 8));

    // Card 1: WHAT THIS PAGE IS SAYING RIGHT NOW
    this.drawIntelCardBox(ctx, { x: rect.x, y: rect.y, width: rect.width, height: card1H }, {
      title: 'WHAT THIS PAGE IS SAYING RIGHT NOW',
      rightTag: story.headlineBadge,
      accent: storyCol,
      bg: intelToneBg(story.headlineTone),
    });

    ctx.font = font('prose', 13);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    storyLines.forEach((ln, idx) => {
      ctx.fillText(ln, rect.x + 14, rect.y + 28 + idx * storyLineH);
    });

    // Card 2: WHAT A BULLISH "ALL-CLEAR" FLIP LOOKS LIKE
    const card2Y = rect.y + card1H + gap;
    ctx.font = font('prose', 12);
    const wrappedChecks = story.allClearChecklist.slice(0, 4).map((item) =>
      wrapTextLines(ctx, item, rect.width - 40, 2)
    );
    const checkLineH = 17;
    const totalCheckLines = wrappedChecks.reduce((acc, ls) => acc + ls.length, 0);
    const card2H = Math.min(
      Math.floor((rect.height - card1H - gap) * 0.50),
      Math.max(82, 28 + totalCheckLines * checkLineH + wrappedChecks.length * 4 + 6)
    );

    this.drawIntelCardBox(ctx, { x: rect.x, y: card2Y, width: rect.width, height: card2H }, {
      title: 'WHAT A BULLISH "ALL-CLEAR" FLIP LOOKS LIKE',
      rightTag: 'TARGET CHECKLIST',
      accent: THEME.TEXT_PRIMARY,
      bg: 'rgba(5, 22, 12, 0.92)',
    });

    let cy = card2Y + 26;
    const card2MaxY = card2Y + card2H - 6;
    ctx.font = font('prose', 12);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (const lines of wrappedChecks) {
      if (cy + checkLineH > card2MaxY) break;
      ctx.fillStyle = THEME.TEXT_PRIMARY;
      ctx.fillText('▸', rect.x + 14, cy);
      ctx.fillStyle = THEME.TEXT_BRIGHT;
      for (let i = 0; i < lines.length; i++) {
        if (cy + checkLineH > card2MaxY) break;
        ctx.fillText(lines[i], rect.x + 28, cy);
        cy += checkLineH;
      }
      cy += 3;
    }

    // Card 3: CLICKABLE INSTRUMENT DEEP-DIVE DIRECTORY
    const card3Y = card2Y + card2H + gap;
    const card3H = Math.max(92, rect.y + rect.height - card3Y);
    this.drawIntelCardBox(ctx, { x: rect.x, y: card3Y, width: rect.width, height: card3H }, {
      title: 'SELECT ANY INSTRUMENT FOR A PLAIN-ENGLISH DEEP DIVE',
      rightTag: `${story.panelIds.length} PANELS`,
      accent: THEME.ACCENT_CYAN,
      bg: 'rgba(3, 12, 8, 0.92)',
    });

    const count = story.panelIds.length;
    const cols = count <= 3 ? Math.max(1, count) : count <= 4 ? 2 : count <= 6 ? 3 : 4;
    const rows = Math.ceil(count / cols);
    const padX = 10;
    const gridTop = card3Y + 25;
    const gridH = Math.max(44, card3H - 31);
    const cellGap = 6;
    const cellW = (rect.width - padX * 2 - cellGap * (cols - 1)) / cols;
    const cellH = Math.max(36, (gridH - cellGap * (rows - 1)) / rows);

    story.panelIds.forEach((pid, idx) => {
      const spec = getPanelIntel(pid);
      const v = spec.getLiveVerdict(data);
      const tCol = intelToneColor(v.tone);
      const colIdx = idx % cols;
      const rowIdx = Math.floor(idx / cols);
      const gx = rect.x + padX + colIdx * (cellW + cellGap);
      const gy = gridTop + rowIdx * (cellH + cellGap);
      const btnId = `${BTC_UI_IDS.INTEL_SELECT_PREFIX}${pid}`;
      const isHov = hov === btnId;

      ctx.fillStyle = isHov ? 'rgba(12, 42, 48, 0.96)' : 'rgba(5, 16, 11, 0.94)';
      ctx.fillRect(gx, gy, cellW, cellH);
      ctx.strokeStyle = isHov ? THEME.ACCENT_CYAN : tCol;
      ctx.globalAlpha = isHov ? 1 : 0.65;
      ctx.lineWidth = isHov ? 1.5 : 1.05;
      ctx.strokeRect(gx + 0.5, gy + 0.5, cellW - 1, cellH - 1);
      ctx.globalAlpha = 1;

      // Left live tone stripe
      ctx.fillStyle = tCol;
      ctx.fillRect(gx + 1, gy + 1, 3, cellH - 2);

      // Top line: Short label + live tone dot
      ctx.font = font('head', 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      drawEllipsizedText(ctx, spec.shortLabel, gx + 9, gy + 13, cellW - 22);

      ctx.fillStyle = tCol;
      ctx.beginPath();
      ctx.arc(gx + cellW - 9, gy + 13, 3.4, 0, Math.PI * 2);
      ctx.fill();

      // Middle live verdict badge pill (always fills cards cleanly!)
      if (cellH >= 52) {
        const bdgY = gy + 24;
        const bdgH = 17;
        const bdgW = Math.max(40, cellW - 18);
        ctx.fillStyle = intelToneBg(v.tone);
        ctx.fillRect(gx + 9, bdgY, bdgW, bdgH);
        ctx.strokeStyle = tCol;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1;
        ctx.strokeRect(gx + 9.5, bdgY + 0.5, bdgW - 1, bdgH - 1);
        ctx.globalAlpha = 1;

        ctx.font = font('micro', 12);
        ctx.fillStyle = tCol;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        drawEllipsizedText(ctx, v.badge, gx + 14, bdgY + bdgH * 0.5 + 0.5, bdgW - 10);
      }

      // Live reading preview lines on taller cards (e.g. Tab 1 3-card row or spacious 2-row grids)
      const footerY = gy + cellH - 11;
      if (cellH >= 80) {
        const previewTop = gy + 47;
        const previewAvailH = footerY - 10 - previewTop;
        const maxPreviewLines = Math.max(1, Math.min(4, Math.floor(previewAvailH / 16)));
        ctx.font = font('prose', 12);
        ctx.fillStyle = THEME.TEXT_BRIGHT;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const prevLines = wrapTextLines(ctx, v.readingNow, cellW - 18, maxPreviewLines);
        prevLines.forEach((ln, li) => {
          ctx.fillText(ln, gx + 9, previewTop + li * 16);
        });
      }

      // Bottom line: Plain-English nickname + OPEN ▸ cue
      if (cellH >= 38) {
        const showOpenCue = cellW >= 185;
        ctx.font = font('micro', 12);
        ctx.textBaseline = 'middle';
        if (showOpenCue) {
          ctx.textAlign = 'right';
          ctx.fillStyle = isHov ? '#FFFFFF' : THEME.ACCENT_CYAN;
          ctx.fillText('OPEN ▸', gx + cellW - 8, footerY);
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = THEME.TEXT_SECONDARY;
        drawEllipsizedText(ctx, spec.nickname, gx + 9, footerY, cellW - (showOpenCue ? 68 : 16));
      }

      this.buttons.push({
        id: btnId,
        rect: { x: gx, y: gy, width: cellW, height: cellH },
        label: spec.shortLabel,
      });
    });

    ctx.restore();
  }

  private renderIntelPanelDeepDiveBody(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    spec: ReturnType<typeof getPanelIntel>,
    verdict: ReturnType<ReturnType<typeof getPanelIntel>['getLiveVerdict']>
  ): void {
    const gap = 8;
    const vCol = intelToneColor(verdict.tone);

    ctx.save();

    // 1. Top Highlight Card: LIVE READING RIGHT NOW + BULLISH FLIP TARGET
    ctx.font = font('prose', 13);
    const readLines = wrapTextLines(ctx, verdict.readingNow, rect.width - 28, 3);
    ctx.font = font('micro', 12);
    const flipPrefix = '▲ BULLISH FLIP: ';
    const flipLines = wrapTextLines(ctx, `${flipPrefix}${verdict.bullishFlip}`, rect.width - 28, 2);
    const card1H = Math.min(
      Math.floor(rect.height * 0.31),
      Math.max(84, 28 + readLines.length * 18 + 6 + flipLines.length * 16 + 10)
    );

    this.drawIntelCardBox(ctx, { x: rect.x, y: rect.y, width: rect.width, height: card1H }, {
      title: 'LIVE READING RIGHT NOW',
      rightTag: verdict.badge,
      accent: vCol,
      bg: intelToneBg(verdict.tone),
    });

    ctx.font = font('prose', 13);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    let ry = rect.y + 26;
    for (const ln of readLines) {
      ctx.fillText(ln, rect.x + 14, ry);
      ry += 18;
    }

    ry = Math.min(rect.y + card1H - flipLines.length * 16 - 6, ry + 5);
    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_PRIMARY;
    for (const fl of flipLines) {
      ctx.fillText(fl, rect.x + 14, ry);
      ry += 16;
    }

    // 2. Middle Split Cards: WHAT IT IS (Left 50%) | WHY IT MATTERS FOR BITCOIN (Right 50%)
    const midY = rect.y + card1H + gap;
    const halfW = Math.floor((rect.width - gap) * 0.5);
    ctx.font = font('prose', 12);
    const whatLines = wrapTextLines(ctx, spec.whatItIs, halfW - 24, 5);
    const whyLines = wrapTextLines(ctx, spec.whyItMatters, rect.width - halfW - gap - 24, 5);
    const maxProseRows = Math.max(whatLines.length, whyLines.length);
    const midH = Math.min(
      Math.floor((rect.height - card1H - gap) * 0.44),
      Math.max(88, 28 + maxProseRows * 17 + 10)
    );

    this.drawIntelCardBox(ctx, { x: rect.x, y: midY, width: halfW, height: midH }, {
      title: 'WHAT IT IS (PLAIN ENGLISH)',
      accent: THEME.ACCENT_CYAN,
      bg: 'rgba(3, 12, 9, 0.94)',
    });
    ctx.font = font('prose', 12);
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    whatLines.forEach((ln, i) => {
      const ly = midY + 26 + i * 17;
      if (ly + 15 <= midY + midH - 4) ctx.fillText(ln, rect.x + 12, ly);
    });

    const rightColX = rect.x + halfW + gap;
    const rightColW = rect.width - halfW - gap;
    this.drawIntelCardBox(ctx, { x: rightColX, y: midY, width: rightColW, height: midH }, {
      title: 'WHY IT MATTERS FOR BITCOIN',
      accent: THEME.ACCENT_AMBER_HI,
      bg: 'rgba(12, 10, 4, 0.92)',
    });
    ctx.font = font('prose', 12);
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    whyLines.forEach((ln, i) => {
      const ly = midY + 26 + i * 17;
      if (ly + 15 <= midY + midH - 4) ctx.fillText(ln, rightColX + 12, ly);
    });

    // 3. Bottom Table Card: KEY LEVELS & THRESHOLDS
    const botY = midY + midH + gap;
    const botH = Math.max(106, rect.y + rect.height - botY);
    this.drawIntelCardBox(ctx, { x: rect.x, y: botY, width: rect.width, height: botH }, {
      title: 'KEY LEVELS & THRESHOLDS TO WATCH',
      rightTag: `${spec.keyLevels.length} ZONES`,
      accent: THEME.TEXT_PRIMARY,
      bg: 'rgba(2, 10, 6, 0.94)',
    });

    const levels = spec.keyLevels;
    if (levels.length > 0) {
      ctx.font = font('micro', 12);
      let maxRangeW = 96;
      let maxLabelW = 86;
      for (const lv of levels) {
        maxRangeW = Math.max(maxRangeW, Math.ceil(ctx.measureText(lv.range).width) + 18);
        maxLabelW = Math.max(maxLabelW, Math.ceil(ctx.measureText(`▶ ${lv.label}`).width) + 14);
      }
      const rangeColW = Math.min(182, maxRangeW);
      const labelColW = Math.min(168, maxLabelW);
      const tableX = rect.x + 12;
      const tableW = rect.width - 24;
      const tableTop = botY + 26;
      const tableAvailH = Math.max(48, botH - 32);
      const rowH = Math.floor(tableAvailH / levels.length);
      const meaningX = tableX + rangeColW + 10 + labelColW + 10;
      const meaningW = Math.max(140, tableX + tableW - meaningX);

      levels.forEach((lv, idx) => {
        const rowY = tableTop + idx * rowH;
        const midRowY = rowY + rowH * 0.5;
        const lCol = intelToneColor(lv.tone);
        const isActiveBand = verdict.activeLevelIndex === idx;

        if (isActiveBand) {
          ctx.fillStyle = intelToneBg(lv.tone);
          ctx.fillRect(tableX - 4, rowY + 1, tableW + 8, Math.max(16, rowH - 2));
          ctx.fillStyle = lCol;
          ctx.fillRect(tableX - 4, rowY + 1, 3, Math.max(16, rowH - 2));
        }

        if (idx > 0) {
          ctx.strokeStyle = 'rgba(28, 92, 49, 0.28)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(tableX, Math.round(rowY) + 0.5);
          ctx.lineTo(tableX + tableW, Math.round(rowY) + 0.5);
          ctx.stroke();
        }

        // Range Pill
        const rPillH = Math.min(20, Math.max(16, rowH - 6));
        const rPillY = Math.round(midRowY - rPillH * 0.5);
        ctx.fillStyle = intelToneBg(lv.tone);
        ctx.fillRect(tableX + 2, rPillY, rangeColW, rPillH);
        ctx.strokeStyle = lCol;
        ctx.globalAlpha = isActiveBand ? 1 : 0.72;
        ctx.lineWidth = isActiveBand ? 1.5 : 1;
        ctx.strokeRect(tableX + 2.5, rPillY + 0.5, rangeColW - 1, rPillH - 1);
        ctx.globalAlpha = 1;

        ctx.font = font('micro', 12);
        ctx.fillStyle = isActiveBand ? '#FFFFFF' : lCol;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawEllipsizedText(ctx, lv.range, tableX + 2 + rangeColW * 0.5, midRowY, rangeColW - 8);

        // Zone Label (with ▶ indicator on live active band!)
        ctx.textAlign = 'left';
        ctx.fillStyle = isActiveBand ? '#FFFFFF' : lCol;
        const lblText = isActiveBand ? `▶ ${lv.label}` : lv.label;
        drawEllipsizedText(ctx, lblText, tableX + rangeColW + 12, midRowY, labelColW);

        // Plain-English Meaning (wraps cleanly to 2 lines when row is tall enough!)
        ctx.font = font('prose', 12);
        ctx.fillStyle = isActiveBand ? '#FFFFFF' : THEME.TEXT_BRIGHT;
        if (rowH >= 34) {
          const mLines = wrapTextLines(ctx, lv.meaning, meaningW, 2);
          const totalMH = mLines.length * 15;
          const startMY = midRowY - totalMH * 0.5 + 7.5;
          mLines.forEach((ml, mi) => {
            ctx.fillText(ml, meaningX, startMY + mi * 15);
          });
        } else {
          drawEllipsizedText(ctx, lv.meaning, meaningX, midRowY, meaningW);
        }
      });
    }

    ctx.restore();
  }

  private drawIntelCardBox(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    opts: { title: string; rightTag?: string; accent: string; bg: string }
  ): void {
    ctx.save();
    ctx.fillStyle = opts.bg;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.strokeStyle = opts.accent;
    ctx.globalAlpha = 0.52;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
    ctx.globalAlpha = 1;

    // Left neon accent stripe
    ctx.fillStyle = opts.accent;
    ctx.fillRect(rect.x + 1, rect.y + 1, 3, rect.height - 2);

    // Subtle header rule
    ctx.fillStyle = 'rgba(8, 22, 14, 0.65)';
    ctx.fillRect(rect.x + 4, rect.y + 1, Math.max(0, rect.width - 5), 20);

    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';
    let rightReserved = 10;
    if (opts.rightTag) {
      ctx.textAlign = 'right';
      ctx.fillStyle = opts.accent;
      const rw = Math.ceil(ctx.measureText(opts.rightTag).width) + 12;
      drawEllipsizedText(ctx, opts.rightTag, rect.x + rect.width - 10, rect.y + 11, Math.min(rw, rect.width * 0.42));
      rightReserved = Math.min(rw, rect.width * 0.42) + 14;
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = opts.accent;
    drawEllipsizedText(ctx, opts.title, rect.x + 12, rect.y + 11, Math.max(60, rect.width - 16 - rightReserved));
    ctx.restore();
  }

  // ===========================================================================
  // SHARED MODALS (SYSTEM MENU & [H] INSTITUTIONAL METHODOLOGY GUIDE)
  // ===========================================================================

  private renderSystemMenu(ctx: CanvasRenderingContext2D, params: BtcCockpitRenderParams): void {
    const activeProgramId = 'bitcoin' as CartridgeProgramId;
    drawSystemMenuModal(
      ctx,
      params.width,
      params.height,
      {
        programTitle: 'BITCOIN ORACLE 2.0',
        activeProgramId,
        crtPreset: params.crtPreset,
        crtModeLocked: false,
        phosphorTheme: params.phosphorTheme,
        masterVolume: params.masterVolume,
        audioMuted: params.audioMuted,
        musicEnabled: params.musicEnabled,
        isFullscreen: params.isFullscreen,
        hoveredButtonId: params.hoveredButtonId,
        canRestart: false,
        leaderboardLabel: '↻ SYNC LIVE FEEDS',
        canReturnToGameMenu: params.activeStation !== 'COMMAND',
        gameMenuLabel: '◄ COMMAND CENTER',
        confirmExitPending: false,
      },
      this.buttons
    );
  }

  private renderGuideModal(ctx: CanvasRenderingContext2D, params: BtcCockpitRenderParams): void {
    drawControlsCardModal(
      ctx,
      params.width,
      params.height,
      {
        programTitle: 'BITCOIN ORACLE 2.0 // INSTITUTIONAL GUIDE',
        subtitle: 'MACRO LIQUIDITY · DERIVATIVES · ON-CHAIN FLOWS · CROSS-ASSET CONTAGION',
        leftColumnTitle: '5-TAB COCKPIT ARCHITECTURE',
        rightColumnTitle: 'CONTROLS & TELEMETRY KEYS',
        leftControls: [
          { keys: '[1] CMD', action: 'Composite Regime Score (0-100), 4 Pillar Cards & Triggers' },
          { keys: '[2] RISK', action: 'Cowen Log Risk, Perp Funding, OI/MCap, Deribit Skew & IV' },
          { keys: '[3] FLOW', action: 'STH Realized Price, SOPR/MVRV, Hash Ribbons, ETF & CB Prem' },
          { keys: '[4] MACR', action: 'US Net Liq (WALCL-TGA-RRP), G3 YoY, TIPS/USD, SOFR-IORB' },
          { keys: '[5] X-AS', action: 'HY OAS Contagion, USD/JPY+VIX Carry, BTC/XAU, BTC/NDX, Corr' },
        ],
        rightControls: [
          { keys: '1 - 5', action: 'Switch between the 5 Institutional Telemetry Tabs' },
          { keys: 'I / [?]', action: 'Open Plain-English Tab Story [I] or any Panel [?] Briefing' },
          { keys: 'L / T', action: 'Toggle LOG/LINEAR Y-Axis [L] or Cycle Timeframe [T]' },
          { keys: 'HOVER', action: 'Magnetic crosshairs & synchronized tooltips on all scopes' },
          { keys: 'R / ESC', action: 'Force Sync Feeds [R], Mute [M], or System Menu [ESC]' },
        ],
        coreRules: [
          'Composite Regime (0-100) weights Macro Plumbing (30%), Cross-Asset Regimes (25%), On-Chain & Flows (25%), and Derivatives Positioning (20%).',
          'Key Triggers: Funding >+25% + rising OI flags Crowded Leverage; 7D>30D IV backwardation or >=15% OI wipeout flags Flush Buy; ETF >2x issuance flags Absorption; SOFR-IORB >+5bps or HY OAS >450bps triggers Red Alarm.',
          'Honest Cadence Tagging: Every panel header stamps live cadence (LIVE WS, DAILY, WEEKLY H.4.1) and explicitly badges 7D LAG on free-tier on-chain UTXO metrics.',
        ],
        hoveredButtonId: params.hoveredButtonId,
      },
      this.buttons
    );
  }

  // ===========================================================================
  // COMPACT LAYOUT HELPERS
  // ===========================================================================

  private measureMicroPillW(
    ctx: CanvasRenderingContext2D,
    label: string,
    minW = 34
  ): number {
    ctx.save();
    ctx.font = font('micro', 12);
    const w = Math.ceil(ctx.measureText(label).width) + 18;
    ctx.restore();
    return Math.max(minW, w);
  }

  private drawStatusStripBar(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    text: string,
    tone: 'green' | 'amber' | 'red' | 'cyan'
  ): void {
    const col =
      tone === 'red'
        ? THEME.ALERT_RED_TEXT
        : tone === 'amber'
          ? THEME.ACCENT_AMBER_HI
          : tone === 'cyan'
            ? THEME.ACCENT_CYAN
            : THEME.TEXT_PRIMARY;
    const bg =
      tone === 'red'
        ? 'rgba(56, 12, 10, 0.90)'
        : tone === 'amber'
          ? 'rgba(42, 24, 4, 0.88)'
          : tone === 'cyan'
            ? 'rgba(6, 30, 38, 0.88)'
            : 'rgba(8, 36, 18, 0.90)';

    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1;
    ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
    ctx.globalAlpha = 1;

    ctx.font = font('micro', 12);
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, text, rect.x + rect.width * 0.5, rect.y + rect.height * 0.5 + 0.5, rect.width - 10);
    ctx.restore();
  }

  private drawKeyValueBox(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    rows: ReadonlyArray<{ k: string; v: string; col: string }>
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 10, 6, 0.92)';
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.strokeStyle = THEME.BORDER_SUBTLE;
    ctx.lineWidth = 1;
    ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

    const rowH = rect.height / Math.max(1, rows.length);
    ctx.font = font('micro', 12);
    ctx.textBaseline = 'middle';

    rows.forEach((r, idx) => {
      const cy = rect.y + rowH * (idx + 0.5);
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(28, 92, 49, 0.25)';
        ctx.beginPath();
        ctx.moveTo(rect.x + 4, rect.y + rowH * idx);
        ctx.lineTo(rect.x + rect.width - 4, rect.y + rowH * idx);
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, r.k, rect.x + 6, cy, rect.width * 0.54);

      ctx.textAlign = 'right';
      ctx.fillStyle = r.col;
      drawEllipsizedText(ctx, r.v, rect.x + rect.width - 6, cy, rect.width * 0.44);
    });
    ctx.restore();
  }

  private drawMiniTripleMetricStrip(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    items: ReadonlyArray<{ label: string; value: string; accent: string }>
  ): void {
    ctx.save();
    const gap = 4;
    const cellW = (rect.width - gap * (items.length - 1)) / Math.max(1, items.length);

    items.forEach((it, idx) => {
      const cx = rect.x + idx * (cellW + gap);
      ctx.fillStyle = 'rgba(3, 12, 7, 0.92)';
      ctx.fillRect(cx, rect.y, cellW, rect.height);
      ctx.strokeStyle = THEME.BORDER_SUBTLE;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx + 0.5, rect.y + 0.5, cellW - 1, rect.height - 1);

      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawEllipsizedText(ctx, it.label, cx + cellW * 0.5, rect.y + 13, cellW - 8);

      ctx.font = font('data', 14);
      ctx.fillStyle = it.accent;
      drawEllipsizedText(ctx, it.value, cx + cellW * 0.5, rect.y + rect.height - 13, cellW - 8);
    });
    ctx.restore();
  }
}

// Re-export helper to keep stance color accessible cleanly if needed
export { getStanceColor };
