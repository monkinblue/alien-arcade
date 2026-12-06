import {
  CONTROLS_STRIP_HEIGHT,
  drawAnnunciatorStrip,
  drawChromeButton,
  drawControlsCardModal,
  drawCornerBrackets,
  drawEllipsizedText,
  drawPersistentControlsStrip,
  drawStatusToast,
  drawSystemMenuModal,
  drawTopChromeBar,
  font,
  hitTestChromeButtons,
  SEMIOTIC_ICONS,
  THEME,
  TOP_CHROME_BAR_HEIGHT,
  wrapTextLines,
  type AnnunciatorLamp,
  type ChromeButtonHitbox,
  type ControlsStripItem,
} from '../../render/chrome';
import type { CartridgeProgramId, CrtPreset, PhosphorTheme } from '../../shell/Cartridge';
import type { ViewportRect } from '../../types';
import {
  drawCyclePilotScopeChart,
  drawCycleRoiChart,
  drawDcaEquityChart,
  drawFeeHistogramChart,
  drawHashrateChart,
  drawLowerOscillatorChart,
  drawMainPriceChart,
  filterCandlesByTimeframe,
} from './BtcChartRenderer';
import {
  clamp01,
  drawAvionicsArcGauge,
  drawBmsbHorizon,
  drawCowenRiskDial,
  drawDifficultyRing,
  drawMempoolBlockConveyor,
  drawNostromoPanelFrame,
  drawScarcityReactorRing,
  drawSegmentedBarGauge,
  drawStationTabsStrip,
  drawTelemetryRibbon,
  formatBtcAmount,
  formatFeeRate,
  formatPct,
  formatSatsPerDollar,
  formatUsd,
  formatUsdCompact,
  getFearGreedColor,
  getRiskBandLabel,
  getRiskColor,
  safeNum,
  type ConveyorBlockItem,
  type KpiRibbonItem,
  type StationTabDef,
} from './BtcDialPrimitives';
import {
  BTC_STATIONS,
  CYCLE_SIM_SCENARIOS,
  type BtcChartOverlays,
  type BtcChartScale,
  type BtcLowerOscillator,
  type BtcOracleDataState,
  type BtcStationId,
  type BtcTimeframe,
  type CycleSimAllocPct,
  type CycleSimScenarioId,
  type CycleSimState,
  type CycleSimWarpSpeed,
  type DcaBacktestConfig,
  type DcaBacktestResult,
  type DcaHorizon,
  type SovereignProjectorConfig,
  type SovereignProjectorResult,
} from './types';

// =============================================================================
// INTERACTIVE HITBOX ID REGISTRY
// =============================================================================

export const BTC_UI_IDS = {
  TAB_PREFIX: 'btc-tab-',
  REFRESH_FEEDS: 'btc-refresh-feeds',
  TF_PREFIX: 'btc-tf-',
  SCALE_TOGGLE: 'btc-scale-toggle',
  OV_PREFIX: 'btc-ov-',
  OSC_PREFIX: 'btc-osc-',
  BLOCK_PENDING_PREFIX: 'btc-block-pending-',
  BLOCK_CONFIRMED_PREFIX: 'btc-block-confirmed-',
  DCA_HORIZON_PREFIX: 'btc-dca-h-',
  DCA_BUY_DEC: 'btc-dca-buy-dec',
  DCA_BUY_INC: 'btc-dca-buy-inc',
  DCA_SELL_DEC: 'btc-dca-sell-dec',
  DCA_SELL_INC: 'btc-dca-sell-inc',
  DCA_SELL_TOGGLE: 'btc-dca-sell-toggle',
  PROJ_STACK_DEC: 'btc-proj-stack-dec',
  PROJ_STACK_INC: 'btc-proj-stack-inc',
  PROJ_MO_DEC: 'btc-proj-mo-dec',
  PROJ_MO_INC: 'btc-proj-mo-inc',
  PROJ_YR_DEC: 'btc-proj-yr-dec',
  PROJ_YR_INC: 'btc-proj-yr-inc',
  PROJ_CAGR_DEC: 'btc-proj-cagr-dec',
  PROJ_CAGR_INC: 'btc-proj-cagr-inc',
  SIM_SCENARIO_PREFIX: 'btc-sim-sc-',
  SIM_LAUNCH: 'btc-sim-launch',
  SIM_PAUSE: 'btc-sim-pause',
  SIM_RESET: 'btc-sim-reset',
  SIM_ALLOC_PREFIX: 'btc-sim-alloc-',
  SIM_WARP_PREFIX: 'btc-sim-warp-',
} as const;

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
  scale: BtcChartScale;
  overlays: BtcChartOverlays;
  oscillator: BtcLowerOscillator;
  selectedBlockId: string | null;
  dcaConfig: DcaBacktestConfig;
  dcaResult: DcaBacktestResult;
  projectorConfig: SovereignProjectorConfig;
  projectorResult: SovereignProjectorResult;
  cycleSim: CycleSimState;
  tickFlash: number; // -1..+1 decaying pulse on live spot trade
  cursor: { x: number; y: number } | null;
  hoveredButtonId: string | null;
  audioMuted: boolean;
  musicEnabled: boolean;
  masterVolume: number;
  crtPreset: CrtPreset;
  phosphorTheme: PhosphorTheme;
  isFullscreen: boolean;
  confirmExitPending: boolean;
  osdMenuOpen: boolean;
  controlsOpen: boolean;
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
const OSCILLATORS: readonly BtcLowerOscillator[] = ['RISK', 'MAYER', 'PUELL', 'FNG', 'VOL'];
const OVERLAY_PILLS: ReadonlyArray<{ key: keyof BtcChartOverlays; label: string }> = [
  { key: 'logBands', label: 'RAINBOW' },
  { key: 'bmsb', label: 'BMSB' },
  { key: 'sma200d', label: '200D' },
  { key: 'sma200w', label: '200W' },
  { key: 'piCycle', label: 'PI' },
  { key: 'halvings', label: 'HALV' },
];

const CONTROLS_STRIP_LIVE: readonly ControlsStripItem[] = [
  { key: '1-5', label: 'Stations', accent: 'amber' },
  { key: 'L', label: 'Log/Lin', accent: 'cyan' },
  { key: 'T', label: 'Timeframe', accent: 'cyan' },
  { key: 'R', label: 'Refresh Feeds', accent: 'green' },
  { key: 'H', label: 'Guide', accent: 'cyan' },
  { key: 'M', label: 'Mute', accent: 'green' },
  { key: 'ESC', label: 'Menu', accent: 'amber' },
];

const CONTROLS_STRIP_SIM: readonly ControlsStripItem[] = [
  { key: 'SPACE', label: 'Launch/Pause', accent: 'green' },
  { key: 'A / D', label: 'BTC Exposure', accent: 'amber' },
  { key: 'W', label: 'Warp Speed', accent: 'cyan' },
  { key: '1-5', label: 'Stations', accent: 'amber' },
  { key: 'H', label: 'Guide', accent: 'cyan' },
  { key: 'ESC', label: 'Menu', accent: 'amber' },
];

export class BtcPanelsRenderer {
  public buttons: ChromeButtonHitbox[] = [];

  public hitTestButton(cx: number, cy: number): string | null {
    return hitTestChromeButtons(this.buttons, cx, cy);
  }

  public render(ctx: CanvasRenderingContext2D, params: BtcCockpitRenderParams): void {
    this.buttons = [];
    const { width: w, height: h } = params;
    const modalOpen = params.osdMenuOpen || params.controlsOpen;

    // 1. Unified 46px Top Chrome Bar
    this.drawTopBar(ctx, params);

    // 2. Station Navigation Tabs Strip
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
      {
        id: BTC_UI_IDS.REFRESH_FEEDS,
        label: params.data.spot.wsStatus === 'LIVE' ? '↻ [R] SYNC' : '◌ [R] RETRY',
        accent: params.data.spot.wsStatus === 'LIVE' ? 'cyan' : 'amber',
      }
    );

    // 3. Main Active Station Workspace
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
        this.renderCommandDeck(ctx, workRect, params, hoverEnabled);
        break;
      case 'RISK':
        this.renderRiskAndCycles(ctx, workRect, params, hoverEnabled);
        break;
      case 'ONCHAIN':
        this.renderOnChainStation(ctx, workRect, params, hoverEnabled);
        break;
      case 'MACRO':
        this.renderMacroTreasuryStation(ctx, workRect, params);
        break;
      case 'SIM':
        this.renderCyclePilotStation(ctx, workRect, params);
        break;
    }

    // 4. Persistent Bottom 22px Controls Strip
    drawPersistentControlsStrip(
      ctx,
      w,
      h,
      params.activeStation === 'SIM' ? CONTROLS_STRIP_SIM : CONTROLS_STRIP_LIVE,
      controlsStripY
    );

    // 5. Shared Exclusive Modal Overlays (isolates hitboxes automatically!)
    if (params.osdMenuOpen) {
      this.renderSystemMenu(ctx, params);
    } else if (params.controlsOpen) {
      this.renderGuideModal(ctx, params);
    }

    // 6. Transient Status Toast (positioned cleanly above bottom controls strip, clear of panel headers!)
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
    const { spot, metrics, mempool } = params.data;
    const priceStr = formatUsd(spot.price, spot.price >= 1000 ? 0 : 2);
    const riskStr = `RISK ${metrics.risk.score.toFixed(3)}`;
    const blkStr = mempool.blockHeight > 0 ? `#${mempool.blockHeight.toLocaleString()}` : '';
    const telemetryText = `${priceStr} · ${formatPct(spot.change24hPct, 1)} · ${riskStr}${blkStr ? ` · ${blkStr}` : ''}`;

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
        confirmExitPending: params.confirmExitPending,
      },
      this.buttons
    );
  }

  // ===========================================================================
  // STATION 1: [1] COMMAND DECK
  // ===========================================================================

  private renderCommandDeck(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec } = params;
    const { spot, metrics, mempool } = data;
    const compactH = rect.height < 640;
    const narrow = rect.width < 920;
    const gap = 6;

    // Row 1: Institutional KPI Telemetry Ribbon
    const kpiH = compactH ? 52 : 60;
    const kpiRect: ViewportRect = { x: rect.x, y: rect.y, width: rect.width, height: kpiH };
    const kpis: KpiRibbonItem[] = [
      {
        label: 'MARKET CAP',
        value: formatUsdCompact(spot.marketCap),
        sub: `FDV ${formatUsdCompact(spot.fdv21m)}`,
        accent: THEME.TEXT_BRIGHT,
      },
      {
        label: 'SATS / $1',
        value: formatSatsPerDollar(spot.price),
        sub: `ATH ${formatPct(metrics.ath.drawdownPct, 1)}`,
        accent: THEME.ACCENT_AMBER_HI,
      },
      {
        label: 'BTC DOMINANCE',
        value: spot.btcDominance !== null ? `${spot.btcDominance.toFixed(1)}%` : '--',
        sub: spot.ethBtc !== null ? `ETH ${spot.ethBtc.toFixed(4)}` : 'CRYPTO SHARE',
        accent: THEME.ACCENT_CYAN,
      },
      {
        label: 'HALVING COUNT',
        value: `${Math.round(metrics.supply.estDaysToHalving).toLocaleString()}D`,
        sub: `${metrics.supply.blocksToHalving.toLocaleString()} BLK`,
        accent: THEME.TEXT_PRIMARY,
      },
      {
        label: 'HASHRATE / FEE',
        value: `${Math.round(mempool.hashrateEh)} EH/s`,
        sub: `FAST ${formatFeeRate(mempool.feeRecommended.fastest)} sat/vB`,
        accent: THEME.TEXT_BRIGHT,
      },
    ];
    drawTelemetryRibbon(ctx, kpiRect, {
      spotPrice: spot.price,
      change24hPct: spot.change24hPct,
      tickFlash: params.tickFlash,
      wsStatus: spot.wsStatus,
      wsSource: spot.wsSource,
      kpis,
      timeSec,
    });

    // Row 3: Bottom Mempool Block Conveyor + Nostromo Annunciator Strip
    const annunciatorH = 26;
    const conveyorPanelH = compactH ? 72 : 84;
    const bottomTotalH = conveyorPanelH + 4 + annunciatorH;
    const bottomY = rect.y + rect.height - bottomTotalH;

    // Row 2: Main Split (Chart Left + Avionics Right)
    const mainY = rect.y + kpiH + gap;
    const mainH = Math.max(180, bottomY - gap - mainY);

    if (narrow) {
      // Narrow compact fallback: Chart top 55%, Risk + BMSB side-by-side bottom 45%
      const chartH = Math.floor(mainH * 0.56);
      const dialsY = mainY + chartH + gap;
      const dialsH = Math.max(110, mainH - chartH - gap);

      this.drawCommandChartPanel(
        ctx,
        { x: rect.x, y: mainY, width: rect.width, height: chartH },
        params,
        hoverEnabled,
        false
      );

      const halfW = Math.floor((rect.width - gap) * 0.5);
      const riskInner = drawNostromoPanelFrame(
        ctx,
        { x: rect.x, y: dialsY, width: halfW, height: dialsH },
        {
          title: 'COWEN RISK',
          badgeText: metrics.risk.zone,
          badgeTone: metrics.risk.score >= 0.72 ? 'red' : metrics.risk.score < 0.2 ? 'cyan' : 'live',
          accentColor: getRiskColor(metrics.risk.score),
          timeSec,
        }
      );
      drawCowenRiskDial(ctx, riskInner, {
        risk: metrics.risk.score,
        bandLabel: metrics.risk.zone,
        delta7d: metrics.risk.delta7d,
        timeSec,
      });

      const bmsbInner = drawNostromoPanelFrame(
        ctx,
        { x: rect.x + halfW + gap, y: dialsY, width: rect.width - halfW - gap, height: dialsH },
        {
          title: 'BMSB HORIZON',
          badgeText: formatPct(metrics.bmsb.distancePct, 1),
          badgeTone: metrics.bmsb.status === 'ABOVE_SUPPORT' ? 'live' : metrics.bmsb.status === 'TESTING_BAND' ? 'amber' : 'red',
          accentColor: THEME.ACCENT_AMBER,
          timeSec,
        }
      );
      drawBmsbHorizon(ctx, bmsbInner, {
        spotPrice: spot.price,
        sma20w: metrics.bmsb.sma20w,
        ema21w: metrics.bmsb.ema21w,
        pctAboveBand: metrics.bmsb.distancePct,
        regime:
          metrics.bmsb.status === 'ABOVE_SUPPORT'
            ? 'ABOVE'
            : metrics.bmsb.status === 'TESTING_BAND'
              ? 'TESTING'
              : 'BELOW',
        timeSec,
      });
    } else {
      const rightW = Math.round(Math.max(304, Math.min(410, rect.width * 0.345)));
      const leftW = Math.max(320, rect.width - rightW - gap);

      // Left: Main Price/Rainbow Oscilloscope (+ mini risk strip if height >= 360)
      this.drawCommandChartPanel(
        ctx,
        { x: rect.x, y: mainY, width: leftW, height: mainH },
        params,
        hoverEnabled,
        mainH >= 360
      );

      // Right: Avionics Stack (Cowen Risk Dial -> BMSB Artificial Horizon -> Mayer / F&G / Puell Triad)
      const rx = rect.x + leftW + gap;
      const triadH = Math.max(88, Math.min(116, Math.round(mainH * 0.24)));
      const bmsbH = Math.max(106, Math.min(138, Math.round(mainH * 0.28)));
      const riskH = Math.max(142, mainH - triadH - bmsbH - gap * 2);

      // 1. Master Cowen Risk Dial Panel
      const riskInner = drawNostromoPanelFrame(
        ctx,
        { x: rx, y: mainY, width: rightW, height: riskH },
        {
          title: 'COWEN RISK INDEX',
          subtitle: '0.00-1.00',
          badgeText: `FAIR ${formatUsdCompact(metrics.risk.logFairValue)}`,
          badgeTone: metrics.risk.score >= 0.72 ? 'red' : metrics.risk.score < 0.2 ? 'cyan' : 'live',
          accentColor: getRiskColor(metrics.risk.score),
          timeSec,
        }
      );
      drawCowenRiskDial(ctx, riskInner, {
        risk: metrics.risk.score,
        bandLabel: metrics.risk.zone,
        delta7d: metrics.risk.delta7d,
        timeSec,
      });

      // 2. BMSB Artificial Horizon Panel
      const bmsbY = mainY + riskH + gap;
      const bmsbRegime =
        metrics.bmsb.status === 'ABOVE_SUPPORT'
          ? 'ABOVE'
          : metrics.bmsb.status === 'TESTING_BAND'
            ? 'TESTING'
            : 'BELOW';
      const bmsbInner = drawNostromoPanelFrame(
        ctx,
        { x: rx, y: bmsbY, width: rightW, height: bmsbH },
        {
          title: 'BMSB ATTITUDE',
          subtitle: '20W SMA / 21W EMA',
          badgeText: bmsbRegime,
          badgeTone: bmsbRegime === 'ABOVE' ? 'live' : bmsbRegime === 'TESTING' ? 'amber' : 'red',
          accentColor:
            bmsbRegime === 'ABOVE'
              ? THEME.TEXT_PRIMARY
              : bmsbRegime === 'TESTING'
                ? THEME.ACCENT_AMBER
                : THEME.ALERT_RED_STROKE,
          timeSec,
        }
      );
      drawBmsbHorizon(ctx, bmsbInner, {
        spotPrice: spot.price,
        sma20w: metrics.bmsb.sma20w,
        ema21w: metrics.bmsb.ema21w,
        pctAboveBand: metrics.bmsb.distancePct,
        regime: bmsbRegime,
        timeSec,
      });

      // 3. Valuation & Sentiment Triad (Mayer | Fear & Greed | Puell)
      const triadY = bmsbY + bmsbH + gap;
      const tGap = 5;
      const tW = Math.floor((rightW - tGap * 2) / 3);
      const tLastW = rightW - (tW + tGap) * 2;

      drawAvionicsArcGauge(
        ctx,
        { x: rx, y: triadY, width: tW, height: triadH },
        {
          label: 'MAYER MULT',
          valueText: `${metrics.mayer.value.toFixed(2)}x`,
          subText: metrics.mayer.zone,
          normalized: clamp01((metrics.mayer.value - 0.5) / 2.2),
          accentColor:
            metrics.mayer.value < 0.8
              ? THEME.ACCENT_CYAN
              : metrics.mayer.value > 2.2
                ? THEME.ALERT_RED_TEXT
                : THEME.TEXT_PRIMARY,
          zones: [
            { from: 0, to: 0.2, color: THEME.ACCENT_CYAN },
            { from: 0.2, to: 0.55, color: THEME.TEXT_PRIMARY },
            { from: 0.55, to: 0.82, color: THEME.ACCENT_AMBER },
            { from: 0.82, to: 1, color: THEME.ALERT_RED_TEXT },
          ],
        }
      );

      drawAvionicsArcGauge(
        ctx,
        { x: rx + tW + tGap, y: triadY, width: tW, height: triadH },
        {
          label: 'FEAR & GREED',
          valueText: `${Math.round(metrics.fearGreed.value)}`,
          subText: metrics.fearGreed.label.toUpperCase(),
          normalized: clamp01(metrics.fearGreed.value / 100),
          accentColor: getFearGreedColor(metrics.fearGreed.value),
          zones: [
            { from: 0, to: 0.25, color: THEME.ACCENT_CYAN },
            { from: 0.25, to: 0.55, color: THEME.TEXT_PRIMARY },
            { from: 0.55, to: 0.78, color: THEME.ACCENT_AMBER },
            { from: 0.78, to: 1, color: THEME.ALERT_RED_TEXT },
          ],
        }
      );

      drawAvionicsArcGauge(
        ctx,
        { x: rx + (tW + tGap) * 2, y: triadY, width: tLastW, height: triadH },
        {
          label: 'PUELL MULT',
          valueText: `${metrics.puell.value.toFixed(2)}`,
          subText: metrics.puell.zone === 'MINER CAPITULATION' ? 'CAPITUL.' : metrics.puell.zone,
          normalized: clamp01((metrics.puell.value - 0.3) / 3.2),
          accentColor:
            metrics.puell.value < 0.6
              ? THEME.ACCENT_CYAN
              : metrics.puell.value > 2.5
                ? THEME.ALERT_RED_TEXT
                : THEME.ACCENT_AMBER_HI,
          zones: [
            { from: 0, to: 0.16, color: THEME.ACCENT_CYAN },
            { from: 0.16, to: 0.5, color: THEME.TEXT_PRIMARY },
            { from: 0.5, to: 0.78, color: THEME.ACCENT_AMBER },
            { from: 0.78, to: 1, color: THEME.ALERT_RED_TEXT },
          ],
        }
      );
    }

    // Bottom Row Part A: Live Mempool Block Conveyor
    const conveyorInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: bottomY, width: rect.width, height: conveyorPanelH },
      {
        title: 'LIVE MEMPOOL BLOCK CONVEYOR',
        subtitle: 'CLICK BLOCK TO INSPECT IN [3] ON-CHAIN',
        badgeText: `${mempool.mempoolTxCount.toLocaleString()} TX · ${mempool.mempoolVsizeMb.toFixed(1)} MB · ${formatFeeRate(mempool.feeRecommended.fastest)} sat/vB`,
        badgeTone: mempool.isLive ? 'live' : 'sync',
        accentColor: THEME.ACCENT_CYAN,
        headerHeight: 22,
        showGrid: false,
        timeSec,
      }
    );
    const { pendingItems, confirmedItems } = this.buildConveyorItems(data);
    drawMempoolBlockConveyor(
      ctx,
      conveyorInner,
      {
        pendingBlocks: pendingItems,
        confirmedBlocks: confirmedItems,
        tipHeight: mempool.blockHeight,
        selectedBlockId: params.selectedBlockId,
        hoveredButtonId: hoverEnabled ? params.hoveredButtonId : null,
        timeSec,
        compact: true,
      },
      this.buttons
    );

    // Bottom Row Part B: Nostromo Backlit Glass Annunciator Strip
    const lamps: AnnunciatorLamp[] = [
      {
        label: spot.wsStatus === 'LIVE' ? 'WS LIVE' : spot.wsStatus,
        icon: SEMIOTIC_ICONS.DOT_LIVE,
        state: spot.wsStatus === 'LIVE' ? 'INFO' : spot.wsStatus === 'OFFLINE' ? 'CRITICAL' : 'CAUTION',
      },
      {
        label:
          metrics.bmsb.status === 'ABOVE_SUPPORT'
            ? 'BMSB BULL'
            : metrics.bmsb.status === 'TESTING_BAND'
              ? 'BMSB TEST'
              : 'BMSB BEAR',
        icon: SEMIOTIC_ICONS.TRIANGLE,
        state:
          metrics.bmsb.status === 'ABOVE_SUPPORT'
            ? 'INFO'
            : metrics.bmsb.status === 'TESTING_BAND'
              ? 'CAUTION'
              : 'CRITICAL',
        pulse: false,
      },
      {
        label: `RISK ${metrics.risk.zone}`,
        icon: SEMIOTIC_ICONS.DIAMOND,
        state:
          metrics.risk.score >= 0.78
            ? 'CRITICAL'
            : metrics.risk.score >= 0.55
              ? 'CAUTION'
              : 'INFO',
        pulse: metrics.risk.score >= 0.85,
      },
      {
        label: `FEE ${formatFeeRate(mempool.feeRecommended.fastest)} s/vB`,
        icon: SEMIOTIC_ICONS.HEX,
        state:
          mempool.feeRecommended.fastest >= 80
            ? 'CRITICAL'
            : mempool.feeRecommended.fastest >= 25
              ? 'CAUTION'
              : 'OFF',
      },
      {
        label: `VOL ${Math.round(metrics.volatility.vol30dPct)}%`,
        state: metrics.volatility.vol30dPct >= 75 ? 'CAUTION' : 'OFF',
      },
      {
        label: `PI ${metrics.piCycle.isCrossed ? 'CROSS!' : `${Math.round(metrics.piCycle.ratio * 100)}%`}`,
        state: metrics.piCycle.isCrossed ? 'CRITICAL' : 'OFF',
      },
    ];
    drawAnnunciatorStrip(
      ctx,
      lamps,
      rect.x,
      bottomY + conveyorPanelH + 4,
      rect.width,
      annunciatorH,
      timeSec
    );
  }

  private drawCommandChartPanel(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean,
    showMiniRiskOsc: boolean
  ): void {
    const { data, timeframe, scale, overlays, timeSec } = params;
    const inner = drawNostromoPanelFrame(
      ctx,
      rect,
      {
        title: 'BTC/USD LOG-REGRESSION & TELEMETRY SCOPE',
        badgeText: data.metrics.isArchiveFallback ? '○ OFFLINE ARCHIVE' : `● ${timeframe} · ${scale}`,
        badgeTone: data.metrics.isArchiveFallback ? 'amber' : 'live',
        accentColor: THEME.TEXT_PRIMARY,
        showGrid: false,
        timeSec,
      }
    );

    // Compact Toolbar Row: Timeframes + Scale + Overlays
    const barH = 22;
    this.drawChartToolbar(
      ctx,
      { x: inner.x, y: inner.y, width: inner.width, height: barH },
      params,
      hoverEnabled
    );

    const chartTop = inner.y + barH + 4;
    const availH = Math.max(90, inner.height - barH - 4);
    const slice = filterCandlesByTimeframe(data.history, timeframe);

    if (showMiniRiskOsc) {
      const oscH = Math.min(82, Math.max(58, Math.round(availH * 0.22)));
      const priceH = availH - oscH - 4;
      const res = drawMainPriceChart(
        ctx,
        { x: inner.x, y: chartTop, width: inner.width, height: priceH },
        {
          candles: slice,
          liveSpotPrice: data.spot.price,
          athPrice: data.metrics.ath.athPrice,
          scale,
          overlays,
          cursor: params.cursor,
          hoverEnabled,
          timeSec,
        }
      );
      drawLowerOscillatorChart(
        ctx,
        { x: inner.x, y: chartTop + priceH + 4, width: inner.width, height: oscH },
        {
          candles: slice,
          mode: params.oscillator,
          hoveredIndex: res.hoveredIndex,
          fngFallback: data.fearGreed.history365d,
        }
      );
    } else {
      drawMainPriceChart(
        ctx,
        { x: inner.x, y: chartTop, width: inner.width, height: availH },
        {
          candles: slice,
          liveSpotPrice: data.spot.price,
          athPrice: data.metrics.ath.athPrice,
          scale,
          overlays,
          cursor: params.cursor,
          hoverEnabled,
          timeSec,
        }
      );
    }
  }

  private measureMicroPillW(ctx: CanvasRenderingContext2D, label: string, minW = 36): number {
    ctx.save();
    ctx.font = font('micro', 12);
    const w = Math.ceil(ctx.measureText(label).width) + 18;
    ctx.restore();
    return Math.max(minW, w);
  }

  private drawChartToolbar(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const gap = 4;
    let curX = rect.x;
    const maxRight = rect.x + rect.width;
    const hov = hoverEnabled ? params.hoveredButtonId : null;

    // 1. Timeframe pills (measured dynamically so CRISP & 1979 CRT NEVER ellipsize!)
    for (const tf of TIMEFRAMES) {
      const id = `${BTC_UI_IDS.TF_PREFIX}${tf}`;
      const pw = this.measureMicroPillW(ctx, tf, 40);
      if (curX + pw > maxRight) break;
      const act = params.timeframe === tf;
      drawChromeButton(
        ctx,
        { x: curX, y: rect.y, width: pw, height: rect.height },
        tf,
        { id, accent: act ? 'amber' : 'muted', active: act, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      curX += pw + gap;
    }

    curX += 4;
    // 2. LOG / LIN toggle
    const scaleLabel = params.scale === 'LOG' ? 'LOG' : 'LIN';
    const scaleW = this.measureMicroPillW(ctx, scaleLabel, 44);
    if (curX + scaleW <= maxRight) {
      drawChromeButton(
        ctx,
        { x: curX, y: rect.y, width: scaleW, height: rect.height },
        scaleLabel,
        {
          id: BTC_UI_IDS.SCALE_TOGGLE,
          accent: 'cyan',
          active: params.scale === 'LOG',
          hovered: hov === BTC_UI_IDS.SCALE_TOGGLE,
          fontPx: 12,
        },
        this.buttons
      );
      curX += scaleW + gap + 4;
    }

    // 3. Overlay pills (measured dynamically; gracefully drops lowest-priority trailing pill only if truly out of room)
    for (const ov of OVERLAY_PILLS) {
      const id = `${BTC_UI_IDS.OV_PREFIX}${ov.key}`;
      const pw = this.measureMicroPillW(ctx, ov.label, 38);
      if (curX + pw > maxRight) break;
      const act = params.overlays[ov.key];
      drawChromeButton(
        ctx,
        { x: curX, y: rect.y, width: pw, height: rect.height },
        ov.label,
        { id, accent: act ? 'green' : 'muted', active: act, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      curX += pw + gap;
    }
  }

  // ===========================================================================
  // STATION 2: [2] RISK & CYCLES (BEN COWEN DEEP DIVE)
  // ===========================================================================

  private renderRiskAndCycles(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec } = params;
    const gap = 6;
    const narrow = rect.width < 940;
    const leftW = narrow ? rect.width : Math.round(rect.width * 0.60);
    const rightW = narrow ? rect.width : rect.width - leftW - gap;
    const leftH = narrow ? Math.round(rect.height * 0.52) : rect.height;

    // LEFT COLUMN: Full Log-Regression Rainbow + Synchronized Switchable Oscillator
    const leftPanel = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: leftW, height: leftH },
      {
        title: 'COWEN LOG-REGRESSION RAINBOW & OSCILLATOR',
        badgeText: `RISK ${data.metrics.risk.score.toFixed(3)} · ${data.metrics.risk.zone}`,
        badgeTone: data.metrics.risk.score >= 0.72 ? 'red' : data.metrics.risk.score < 0.2 ? 'cyan' : 'live',
        accentColor: getRiskColor(data.metrics.risk.score),
        showGrid: false,
        timeSec,
      }
    );

    const barH = 22;
    this.drawChartToolbar(
      ctx,
      { x: leftPanel.x, y: leftPanel.y, width: leftPanel.width, height: barH },
      params,
      hoverEnabled
    );

    const oscTabH = 21;
    const bodyTop = leftPanel.y + barH + 4;
    const bodyAvailH = Math.max(120, leftPanel.height - barH - 4);
    const oscChartH = Math.max(72, Math.min(132, Math.round(bodyAvailH * 0.28)));
    const priceChartH = Math.max(90, bodyAvailH - oscChartH - oscTabH - 8);
    const slice = filterCandlesByTimeframe(data.history, params.timeframe);

    const mainRes = drawMainPriceChart(
      ctx,
      { x: leftPanel.x, y: bodyTop, width: leftPanel.width, height: priceChartH },
      {
        candles: slice,
        liveSpotPrice: data.spot.price,
        athPrice: data.metrics.ath.athPrice,
        scale: params.scale,
        overlays: params.overlays,
        cursor: params.cursor,
        hoverEnabled,
        timeSec,
      }
    );

    // Oscillator switcher pills right above the lower oscillator (dynamically measured)
    const oscTabY = bodyTop + priceChartH + 4;
    let ox = leftPanel.x;
    for (const mode of OSCILLATORS) {
      const id = `${BTC_UI_IDS.OSC_PREFIX}${mode}`;
      const pw = this.measureMicroPillW(ctx, mode, 50);
      if (ox + pw > leftPanel.x + leftPanel.width) break;
      const act = params.oscillator === mode;
      drawChromeButton(
        ctx,
        { x: ox, y: oscTabY, width: pw, height: oscTabH },
        mode,
        {
          id,
          accent: act ? 'amber' : 'muted',
          active: act,
          hovered: hoverEnabled && params.hoveredButtonId === id,
          fontPx: 12,
        },
        this.buttons
      );
      ox += pw + 4;
    }

    drawLowerOscillatorChart(
      ctx,
      { x: leftPanel.x, y: oscTabY + oscTabH + 3, width: leftPanel.width, height: oscChartH },
      {
        candles: slice,
        mode: params.oscillator,
        hoveredIndex: mainRes.hoveredIndex,
        fngFallback: data.fearGreed.history365d,
      }
    );

    // RIGHT COLUMN: Cycle Epoch ROI Comparator (top 46%) + Risk-Band DCA Backtester (bottom 54%)
    const rx = narrow ? rect.x : rect.x + leftW + gap;
    const ry = narrow ? rect.y + leftH + gap : rect.y;
    const rh = narrow ? Math.max(180, rect.height - leftH - gap) : rect.height;

    const roiH = Math.round(rh * 0.45);
    const dcaH = Math.max(150, rh - roiH - gap);

    const roiInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: ry, width: rightW, height: roiH },
      {
        title: 'HALVING CYCLE ROI COMPARATOR',
        badgeText: 'LOG MULTIPLES',
        badgeTone: 'cyan',
        accentColor: THEME.ACCENT_CYAN,
        showGrid: false,
        timeSec,
      }
    );
    drawCycleRoiChart(ctx, roiInner, {
      epochs: data.metrics.cycleEpochs,
      cursor: params.cursor,
      hoverEnabled,
      timeSec,
    });

    // Interactive Risk-Band DCA Backtester Panel
    const dcaInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: ry + roiH + gap, width: rightW, height: dcaH },
      {
        title: 'RISK-BAND DCA BACKTESTER',
        badgeText: `ALPHA ${formatPct(params.dcaResult.outperformanceVsFlatPct, 1)} VS FLAT`,
        badgeTone: params.dcaResult.outperformanceVsFlatPct >= 0 ? 'live' : 'amber',
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
      }
    );
    this.renderDcaBacktesterContent(ctx, dcaInner, params, hoverEnabled);
  }

  private renderDcaBacktesterContent(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { dcaConfig, dcaResult } = params;
    const hov = hoverEnabled ? params.hoveredButtonId : null;
    let curY = rect.y;

    // Row 1: Horizon selector + Dynamic Sell toggle (dynamically measured for 1979 CRT safety)
    const row1H = 22;
    const horizons: readonly DcaHorizon[] = ['1Y', '3Y', '4Y', 'ALL'];
    let hx = rect.x;
    for (const h of horizons) {
      const id = `${BTC_UI_IDS.DCA_HORIZON_PREFIX}${h}`;
      const bw = this.measureMicroPillW(ctx, h, 38);
      const act = dcaConfig.horizon === h;
      drawChromeButton(
        ctx,
        { x: hx, y: curY, width: bw, height: row1H },
        h,
        { id, accent: act ? 'amber' : 'muted', active: act, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      hx += bw + 4;
    }

    const trimW = Math.max(76, rect.x + rect.width - hx - 2);
    const trimLabel =
      trimW < 118
        ? dcaConfig.enableDynamicSelling
          ? 'TRIM: ON'
          : 'TRIM: OFF'
        : dcaConfig.enableDynamicSelling
          ? 'TRIM HIGH: ON'
          : 'TRIM HIGH: OFF';
    drawChromeButton(
      ctx,
      { x: hx + 2, y: curY, width: trimW, height: row1H },
      trimLabel,
      {
        id: BTC_UI_IDS.DCA_SELL_TOGGLE,
        accent: dcaConfig.enableDynamicSelling ? 'green' : 'muted',
        active: dcaConfig.enableDynamicSelling,
        hovered: hov === BTC_UI_IDS.DCA_SELL_TOGGLE,
        fontPx: 12,
      },
      this.buttons
    );
    curY += row1H + 5;

    // Row 2: Buy Max Risk & Sell Min Risk interactive steppers
    const stepH = 22;
    const halfW = Math.floor((rect.width - 6) * 0.5);
    this.drawMiniStepper(
      ctx,
      { x: rect.x, y: curY, width: halfW, height: stepH },
      `BUY ≤ ${dcaConfig.buyMaxRisk.toFixed(2)}`,
      BTC_UI_IDS.DCA_BUY_DEC,
      BTC_UI_IDS.DCA_BUY_INC,
      THEME.TEXT_PRIMARY,
      hov
    );
    this.drawMiniStepper(
      ctx,
      { x: rect.x + halfW + 6, y: curY, width: rect.width - halfW - 6, height: stepH },
      `SELL ≥ ${dcaConfig.sellMinRisk.toFixed(2)}`,
      BTC_UI_IDS.DCA_SELL_DEC,
      BTC_UI_IDS.DCA_SELL_INC,
      THEME.ACCENT_AMBER,
      hov
    );
    curY += stepH + 6;

    // Row 3: 3-Strategy Comparison Cards (Dynamic Risk DCA | Flat DCA | Lump Sum)
    const cardsH = 54;
    const cGap = 5;
    const cw = Math.floor((rect.width - cGap * 2) / 3);
    const strategies = [
      { stat: dcaResult.dynamic, col: THEME.TEXT_PRIMARY, tag: 'RISK DCA' },
      { stat: dcaResult.flatDca, col: THEME.ACCENT_AMBER, tag: 'FLAT DCA' },
      { stat: dcaResult.lumpSum, col: THEME.ACCENT_CYAN, tag: 'LUMP SUM' },
    ];
    strategies.forEach((s, idx) => {
      const cx = rect.x + idx * (cw + cGap);
      const w = idx === 2 ? rect.width - (cw + cGap) * 2 : cw;
      ctx.save();
      ctx.fillStyle = 'rgba(4, 14, 9, 0.92)';
      ctx.fillRect(cx, curY, w, cardsH);
      ctx.strokeStyle = idx === 0 ? s.col : THEME.BORDER_SUBTLE;
      ctx.lineWidth = idx === 0 ? 1.4 : 1;
      ctx.strokeRect(cx + 0.5, curY + 0.5, w - 1, cardsH - 1);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font('micro', 12);
      ctx.fillStyle = s.col;
      drawEllipsizedText(ctx, s.tag, cx + 6, curY + 11, w - 12);

      ctx.font = font('data', 13);
      ctx.fillStyle = '#FFFFFF';
      drawEllipsizedText(ctx, formatUsdCompact(s.stat.finalValueUsd), cx + 6, curY + 28, w - 12);

      ctx.font = font('micro', 12);
      ctx.fillStyle = s.stat.roiPct >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT;
      drawEllipsizedText(ctx, `${formatPct(s.stat.roiPct, 0)} ROI`, cx + 6, curY + 44, w - 12);
      ctx.restore();
    });
    curY += cardsH + 5;

    // Row 4: Equity Comparison Chart
    const chartH = Math.max(60, rect.y + rect.height - curY);
    drawDcaEquityChart(ctx, { x: rect.x, y: curY, width: rect.width, height: chartH }, dcaResult);
  }

  // ===========================================================================
  // STATION 3: [3] ON-CHAIN & NETWORK (CHECKONCHAIN + MEMPOOL REACTOR)
  // ===========================================================================

  private renderOnChainStation(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams,
    hoverEnabled: boolean
  ): void {
    const { data, timeSec } = params;
    const { mempool, metrics } = data;
    const compactH = rect.height < 640;
    const gap = 6;

    // Row 1: Full-Width Mempool Block Airlock Conveyor
    const conveyorH = compactH ? 104 : 122;
    const convInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: rect.width, height: conveyorH },
      {
        title: 'MEMPOOL BLOCK AIRLOCK CONVEYOR',
        subtitle: 'PROJECTED PENDING -> CONFIRMED CHAIN',
        badgeText: `${mempool.mempoolTxCount.toLocaleString()} UNCONF · ${mempool.mempoolVsizeMb.toFixed(1)} vMB · ${mempool.mempoolTotalFeesBtc.toFixed(2)} BTC FEES`,
        badgeTone: mempool.isLive ? 'live' : 'sync',
        accentColor: THEME.ACCENT_CYAN,
        showGrid: false,
        timeSec,
      }
    );
    const { pendingItems, confirmedItems } = this.buildConveyorItems(data);
    drawMempoolBlockConveyor(
      ctx,
      convInner,
      {
        pendingBlocks: pendingItems,
        confirmedBlocks: confirmedItems,
        tipHeight: mempool.blockHeight,
        selectedBlockId: params.selectedBlockId,
        hoveredButtonId: hoverEnabled ? params.hoveredButtonId : null,
        timeSec,
        compact: false,
      },
      this.buttons
    );

    const remY = rect.y + conveyorH + gap;
    const remH = Math.max(220, rect.height - conveyorH - gap);
    const midH = Math.round(remH * 0.45);
    const botH = Math.max(118, remH - midH - gap);

    // Row 2: 3-Column Network Operations (Block Inspector | Fee Ladder | Difficulty & Hashrate)
    const col1W = Math.round(rect.width * 0.31);
    const col2W = Math.round(rect.width * 0.25);
    const col3W = Math.max(180, rect.width - col1W - col2W - gap * 2);

    // Col 1: Selected Block CAD Inspector
    const inspInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: remY, width: col1W, height: midH },
      {
        title: 'BLOCK CAD INSPECTOR',
        badgeText: params.selectedBlockId ? 'LOCKED' : 'TIP BLOCK',
        badgeTone: 'cyan',
        accentColor: THEME.ACCENT_CYAN,
        timeSec,
      }
    );
    this.renderSelectedBlockInspector(ctx, inspInner, data, params.selectedBlockId);

    // Col 2: Fee Market Priority Ladder Histogram
    const feeInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + col1W + gap, y: remY, width: col2W, height: midH },
      {
        title: 'FEE PRIORITY LADDER',
        badgeText: 'sat/vB',
        badgeTone: 'amber',
        accentColor: THEME.ACCENT_AMBER,
        showGrid: false,
        timeSec,
      }
    );
    drawFeeHistogramChart(ctx, feeInner, mempool.feeRecommended);

    // Col 3: Difficulty Epoch Retarget + Hashrate Ribbons Trend
    const hashPanelX = rect.x + col1W + col2W + gap * 2;
    const hashInner = drawNostromoPanelFrame(
      ctx,
      { x: hashPanelX, y: remY, width: col3W, height: midH },
      {
        title: 'MINING & HASH RIBBONS',
        badgeText: `${Math.round(mempool.hashrateEh)} EH/s · ${mempool.hashrateRibbonStatus}`,
        badgeTone:
          mempool.hashrateRibbonStatus === 'CAPITULATION'
            ? 'red'
            : mempool.hashrateRibbonStatus === 'RECOVERY'
              ? 'cyan'
              : 'live',
        accentColor: THEME.TEXT_PRIMARY,
        showGrid: false,
        timeSec,
      }
    );
    const diffH = Math.min(82, Math.round(hashInner.height * 0.44));
    drawDifficultyRing(
      ctx,
      { x: hashInner.x, y: hashInner.y, width: hashInner.width, height: diffH },
      {
        progressPct: mempool.difficulty.progressPct,
        estimatedRetargetPct: mempool.difficulty.estimatedRetargetPct,
        remainingBlocks: mempool.difficulty.remainingBlocks,
        avgBlockTimeSec: mempool.difficulty.avgBlockTimeMs / 1000,
        timeSec,
      }
    );
    drawHashrateChart(
      ctx,
      {
        x: hashInner.x,
        y: hashInner.y + diffH + 4,
        width: hashInner.width,
        height: Math.max(46, hashInner.height - diffH - 4),
      },
      mempool.hashrateHistory
    );

    // Row 3: Checkonchain Valuation Gauges (Left 66%) + 21M Scarcity Reactor Ring (Right 34%)
    const botY = remY + midH + gap;
    const scarcityW = Math.round(Math.max(260, Math.min(390, rect.width * 0.34)));
    const valW = Math.max(300, rect.width - scarcityW - gap);

    const valInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: botY, width: valW, height: botH },
      {
        title: 'CHECKONCHAIN VALUATION SUITE',
        subtitle: 'MAYER · 200W HEATMAP · PUELL · STH 155D + PI CYCLE',
        accentColor: THEME.TEXT_PRIMARY,
        timeSec,
      }
    );

    const vGap = 6;
    const gW = Math.floor((valInner.width - vGap * 3) / 4);
    const gLastW = valInner.width - (gW + vGap) * 3;

    // Gauge 1: Mayer Multiple
    drawAvionicsArcGauge(
      ctx,
      { x: valInner.x, y: valInner.y, width: gW, height: valInner.height },
      {
        label: `MAYER (${Math.round(metrics.mayer.historicalPercentile)}%ile)`,
        valueText: `${metrics.mayer.value.toFixed(2)}x`,
        subText: `200D ${formatUsd(metrics.mayer.sma200d, 0)}`,
        normalized: clamp01((metrics.mayer.value - 0.5) / 2.2),
        accentColor:
          metrics.mayer.value < 0.8
            ? THEME.ACCENT_CYAN
            : metrics.mayer.value > 2.2
              ? THEME.ALERT_RED_TEXT
              : THEME.TEXT_PRIMARY,
      }
    );

    // Gauge 2: 200W MA Heatmap
    drawAvionicsArcGauge(
      ctx,
      { x: valInner.x + gW + vGap, y: valInner.y, width: gW, height: valInner.height },
      {
        label: `200W HEAT (${metrics.wma200.heatZone})`,
        valueText: `${metrics.wma200.multiple.toFixed(2)}x`,
        subText: `FLOOR ${formatUsd(metrics.wma200.value, 0)} (${formatPct(metrics.wma200.monthlyPctHeat, 1)}/m)`,
        normalized: clamp01(metrics.wma200.monthlyPctHeat / 12),
        accentColor:
          metrics.wma200.monthlyPctHeat < 3
            ? THEME.ACCENT_CYAN
            : metrics.wma200.monthlyPctHeat > 8
              ? THEME.ALERT_RED_TEXT
              : THEME.ACCENT_AMBER_HI,
      }
    );

    // Gauge 3: Puell Multiple
    drawAvionicsArcGauge(
      ctx,
      { x: valInner.x + (gW + vGap) * 2, y: valInner.y, width: gW, height: valInner.height },
      {
        label: 'PUELL MULTIPLE',
        valueText: metrics.puell.value.toFixed(2),
        subText: `ISS ${formatUsdCompact(metrics.puell.dailyIssuanceUsd)}/D`,
        normalized: clamp01((metrics.puell.value - 0.3) / 3.2),
        accentColor:
          metrics.puell.value < 0.6
            ? THEME.ACCENT_CYAN
            : metrics.puell.value > 2.5
              ? THEME.ALERT_RED_TEXT
              : THEME.ACCENT_AMBER,
      }
    );

    // Card 4: STH 155D Cost Basis & Pi Cycle Readout (compact labels when narrow so zero ellipsis!)
    const c4x = valInner.x + (gW + vGap) * 3;
    const tightC4 = gLastW < 210;
    ctx.save();
    ctx.fillStyle = 'rgba(3, 10, 6, 0.90)';
    ctx.fillRect(c4x, valInner.y, gLastW, valInner.height);
    ctx.strokeStyle = 'rgba(28, 92, 49, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(c4x + 0.5, valInner.y + 0.5, gLastW - 1, valInner.height - 1);

    const rowStep = Math.max(17, Math.floor((valInner.height - 14) / 5));
    const lines: Array<[string, string, string]> = [
      [tightC4 ? 'STH 155D' : 'STH 155D BASIS', formatUsd(metrics.sthBasis.basisPrice, 0), THEME.TEXT_BRIGHT],
      [
        'STH MVRV',
        tightC4
          ? `${metrics.sthBasis.ratio.toFixed(2)}x (${formatPct(metrics.sthBasis.distancePct, 0)})`
          : `${metrics.sthBasis.ratio.toFixed(2)}x (${formatPct(metrics.sthBasis.distancePct, 1)})`,
        metrics.sthBasis.inProfit ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT,
      ],
      [tightC4 ? 'PI 111D' : 'PI 111D SMA', metrics.piCycle.sma111d ? formatUsd(metrics.piCycle.sma111d, 0) : '--', THEME.ACCENT_AMBER_HI],
      [tightC4 ? 'PI 2x350' : 'PI 2×350D', metrics.piCycle.sma350dx2 ? formatUsd(metrics.piCycle.sma350dx2, 0) : '--', THEME.ACCENT_CYAN],
      [
        tightC4 ? 'PI GAP' : 'PI CYCLE GAP',
        metrics.piCycle.isCrossed ? 'CROSSED!' : formatPct(metrics.piCycle.gapPct, 1),
        metrics.piCycle.isCrossed ? THEME.ALERT_RED_TEXT : THEME.TEXT_SECONDARY,
      ],
    ];
    ctx.textBaseline = 'middle';
    ctx.font = font('micro', 12);
    lines.forEach(([k, v, col], idx) => {
      const ly = valInner.y + 12 + idx * rowStep;
      if (ly > valInner.y + valInner.height - 6) return;
      const keyW = Math.min(gLastW * 0.50, Math.ceil(ctx.measureText(k).width));
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, k, c4x + 6, ly, keyW + 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      drawEllipsizedText(ctx, v, c4x + gLastW - 6, ly, Math.max(44, gLastW - 16 - keyW));
    });
    ctx.restore();

    // Right: 21M Supply Scarcity Reactor Ring
    const scarInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x + valW + gap, y: botY, width: scarcityW, height: botH },
      {
        title: '21M SCARCITY REACTOR',
        badgeText: `${metrics.supply.currentSubsidyBtc} BTC/BLK`,
        badgeTone: 'amber',
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
      }
    );
    drawScarcityReactorRing(ctx, scarInner, {
      circulatingBtc: metrics.supply.circulatingBtc,
      pctMined: metrics.supply.pctMined,
      annualInflationPct: metrics.supply.annualInflationPct,
      blocksToHalving: metrics.supply.blocksToHalving,
      estDaysToHalving: metrics.supply.estDaysToHalving,
      timeSec,
    });
  }

  private renderSelectedBlockInspector(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    data: BtcOracleDataState,
    selectedId: string | null
  ): void {
    const { mempool } = data;
    let rows: Array<[string, string, string]> = [];
    let header = 'LATEST CONFIRMED TIP';
    let headerCol: string = THEME.TEXT_PRIMARY;

    if (selectedId?.startsWith(BTC_UI_IDS.BLOCK_PENDING_PREFIX)) {
      const idx = Number(selectedId.slice(BTC_UI_IDS.BLOCK_PENDING_PREFIX.length));
      const blk = mempool.mempoolBlocks[idx];
      if (blk) {
        header = `PROJECTED MEMPOOL BLOCK +${idx + 1}`;
        headerCol = THEME.ACCENT_AMBER_HI;
        rows = [
          ['STATUS', 'AWAITING PROOF-OF-WORK', THEME.ACCENT_AMBER],
          ['MEDIAN FEE', `${formatFeeRate(blk.medianFee)} sat/vB`, THEME.ACCENT_AMBER_HI],
          ['FEE RANGE', `${formatFeeRate(blk.feeRange[0])}–${formatFeeRate(blk.feeRange[1])} sat/vB`, THEME.TEXT_BRIGHT],
          ['TRANSACTIONS', blk.nTx.toLocaleString(), THEME.TEXT_BRIGHT],
          ['VSIZE / SIZE', `${(blk.blockVSize / 1e6).toFixed(2)} vMB`, THEME.ACCENT_CYAN],
          ['TOTAL FEES', `${(blk.totalFeesSats / 1e8).toFixed(3)} BTC`, THEME.TEXT_PRIMARY],
        ];
      }
    }

    if (rows.length === 0) {
      let idx = 0;
      if (selectedId?.startsWith(BTC_UI_IDS.BLOCK_CONFIRMED_PREFIX)) {
        const parsed = Number(selectedId.slice(BTC_UI_IDS.BLOCK_CONFIRMED_PREFIX.length));
        if (Number.isFinite(parsed) && mempool.confirmedBlocks[parsed]) idx = parsed;
      }
      const blk = mempool.confirmedBlocks[idx];
      if (blk) {
        const ageMin = Math.max(0, Math.round((Date.now() / 1000 - blk.timestampSec) / 60));
        const hashTail = blk.id.length > 8 ? `…${blk.id.slice(-8)}` : blk.id;
        header = `CONFIRMED BLOCK #${blk.height.toLocaleString()}`;
        headerCol = THEME.TEXT_PRIMARY;
        rows = [
          ['MINING POOL', blk.poolName || 'UNKNOWN POOL', THEME.ACCENT_AMBER_HI],
          ['MEDIAN FEE', `${formatFeeRate(blk.medianFee)} sat/vB`, THEME.TEXT_PRIMARY],
          ['TRANSACTIONS', blk.txCount.toLocaleString(), THEME.TEXT_BRIGHT],
          ['WEIGHT / SIZE', `${(blk.sizeBytes / 1e6).toFixed(2)} MB (${Math.round((blk.weight / 4_000_000) * 100)}%)`, THEME.ACCENT_CYAN],
          ['TOTAL FEES', `${(blk.totalFeesSats / 1e8).toFixed(3)} BTC`, THEME.TEXT_BRIGHT],
          ['AGE / HASH', `${ageMin}m ago · ${hashTail}`, THEME.TEXT_SECONDARY],
        ];
      }
    }

    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.font = font('data', 13);
    ctx.textAlign = 'left';
    ctx.fillStyle = headerCol;
    drawEllipsizedText(ctx, header, rect.x + 2, rect.y + 8, rect.width - 4);

    const rowY0 = rect.y + 24;
    const rowStep = Math.max(18, Math.floor((rect.height - 26) / Math.max(1, rows.length)));

    rows.forEach(([k, v, col], i) => {
      const y = rowY0 + i * rowStep;
      if (y > rect.y + rect.height - 6) return;
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(14, 34, 21, 0.36)';
        ctx.fillRect(rect.x, y - rowStep * 0.45, rect.width, rowStep * 0.92);
      }
      ctx.font = font('micro', 12);
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, k, rect.x + 4, y, rect.width * 0.44);
      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      drawEllipsizedText(ctx, v, rect.x + rect.width - 4, y, rect.width * 0.56);
    });
    ctx.restore();
  }

  // ===========================================================================
  // STATION 4: [4] TREASURY & MACRO (STRIVE + STRATEGY.COM WAR ROOM)
  // ===========================================================================

  private renderMacroTreasuryStation(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams
  ): void {
    const { data, timeSec } = params;
    const { spot, metrics, treasuries } = data;
    const gap = 6;
    const leftW = Math.round(rect.width * 0.53);
    const rightW = Math.max(260, rect.width - leftW - gap);

    // LEFT TOP: Corporate Bitcoin Treasuries Leaderboard (62%)
    const corpH = Math.round(rect.height * 0.62);
    const goldH = Math.max(120, rect.height - corpH - gap);

    const corpInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y, width: leftW, height: corpH },
      {
        title: 'CORPORATE BITCOIN TREASURIES',
        subtitle: `${treasuries.entries.length} ENTITIES`,
        badgeText: treasuries.isLive ? `● LIVE · ${treasuries.pctOf21M.toFixed(2)}% OF 21M` : `○ AS OF ${treasuries.asOfDate}`,
        badgeTone: treasuries.isLive ? 'live' : 'amber',
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
      }
    );
    this.renderCorporateTreasuriesTable(ctx, corpInner, data);

    // LEFT BOTTOM: BTC vs Gold Monetary Parity (38%)
    const goldInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: rect.y + corpH + gap, width: leftW, height: goldH },
      {
        title: 'BTC VS GOLD MONETARY PARITY',
        badgeText: spot.goldPriceUsd ? `XAU ${formatUsd(spot.goldPriceUsd, 0)}/oz` : 'GOLD BENCHMARK',
        badgeTone: 'amber',
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
      }
    );
    this.renderBtcVsGoldPanel(ctx, goldInner, data);

    // RIGHT COLUMN: Strive Hurdle CAGR (33%) + Strategy Vol/Sharpe (25%) + Sovereign Projector (42%)
    const rx = rect.x + leftW + gap;
    const cagrH = Math.round(rect.height * 0.33);
    const volH = Math.round(rect.height * 0.25);
    const projH = Math.max(146, rect.height - cagrH - volH - gap * 2);

    // 1. Strive Hurdle Rate & Multi-Horizon CAGR
    const cagrInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: rect.y, width: rightW, height: cagrH },
      {
        title: 'STRIVE HURDLE RATE & CAGR',
        badgeText: `HURDLE ${metrics.cagr.fiatDebasementHurdlePct}% / ${metrics.cagr.equityHurdlePct}%`,
        badgeTone: 'cyan',
        accentColor: THEME.TEXT_PRIMARY,
        timeSec,
      }
    );
    this.renderHurdleCagrBars(ctx, cagrInner, data);

    // 2. Strategy Realized Volatility, Sharpe & ATH Drawdown
    const volY = rect.y + cagrH + gap;
    const volInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: volY, width: rightW, height: volH },
      {
        title: 'STRATEGY VOLATILITY & DRAWDOWN',
        badgeText: `ATH ${formatUsd(metrics.ath.athPrice, 0)}`,
        badgeTone: metrics.ath.drawdownPct > -10 ? 'live' : 'amber',
        accentColor: THEME.ACCENT_CYAN,
        timeSec,
      }
    );
    this.renderVolatilityTelemetry(ctx, volInner, data);

    // 3. Interactive Sovereign Stack & Hurdle Projector
    const projY = volY + volH + gap;
    const projInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: projY, width: rightW, height: projH },
      {
        title: 'SOVEREIGN STACK & HURDLE PROJECTOR',
        badgeText: `${params.projectorConfig.horizonYears}Y REAL POWER`,
        badgeTone: 'live',
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
      }
    );
    this.renderSovereignProjector(ctx, projInner, params);
  }

  private renderCorporateTreasuriesTable(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    data: BtcOracleDataState
  ): void {
    const { treasuries } = data;
    const entries = treasuries.entries;
    const headerH = 20;
    const footerH = 24;
    const bodyH = Math.max(40, rect.height - headerH - footerH - 4);
    const rowH = 24;
    const maxRows = Math.max(3, Math.min(entries.length, Math.floor(bodyH / rowH)));
    const topHoldings = Math.max(1, entries[0]?.btcHoldings ?? 1);

    ctx.save();
    // Column headers
    const colRank = rect.x + 4;
    const colEntity = rect.x + 28;
    const colBtc = rect.x + rect.width * 0.56;
    const colUsd = rect.x + rect.width * 0.78;
    const colPct = rect.x + rect.width - 4;

    ctx.font = font('micro', 12);
    ctx.fillStyle = THEME.TEXT_MUTED;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('#', colRank, rect.y + 9);
    ctx.fillText('PUBLIC ENTITY / TICKER', colEntity, rect.y + 9);
    ctx.textAlign = 'right';
    ctx.fillText('BTC STACK', colBtc, rect.y + 9);
    ctx.fillText('VALUE USD', colUsd, rect.y + 9);
    ctx.fillText('% 21M', colPct, rect.y + 9);

    ctx.strokeStyle = THEME.BORDER_SUBTLE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y + headerH - 1);
    ctx.lineTo(rect.x + rect.width, rect.y + headerH - 1);
    ctx.stroke();

    for (let i = 0; i < maxRows; i++) {
      const e = entries[i];
      const ry = rect.y + headerH + i * rowH;
      const midY = ry + rowH * 0.5;

      if (i % 2 === 0) {
        ctx.fillStyle = THEME.BG_ROW_ALT;
        ctx.fillRect(rect.x, ry, rect.width, rowH);
      }

      // Subtle relative holdings bar along left background
      const barFrac = clamp01(e.btcHoldings / topHoldings);
      ctx.fillStyle = i === 0 ? 'rgba(255, 176, 0, 0.14)' : 'rgba(68, 255, 119, 0.08)';
      ctx.fillRect(rect.x, ry + 1, Math.round(rect.width * 0.45 * barFrac), rowH - 2);

      ctx.font = font('micro', 12);
      ctx.textAlign = 'left';
      ctx.fillStyle = i === 0 ? THEME.ACCENT_AMBER_HI : THEME.TEXT_MUTED;
      ctx.fillText(String(i + 1).padStart(2, '0'), colRank, midY);

      ctx.font = font('data', 12);
      ctx.fillStyle = i === 0 ? THEME.ACCENT_AMBER_HI : THEME.TEXT_BRIGHT;
      const entityLabel = e.ticker ? `${e.name} (${e.ticker})` : e.name;
      drawEllipsizedText(ctx, entityLabel, colEntity, midY, colBtc - colEntity - 76);

      ctx.textAlign = 'right';
      ctx.fillStyle = THEME.TEXT_PRIMARY;
      drawEllipsizedText(ctx, Math.round(e.btcHoldings).toLocaleString(), colBtc, midY, 82);

      ctx.fillStyle = THEME.TEXT_BRIGHT;
      drawEllipsizedText(ctx, formatUsdCompact(e.usdValue), colUsd, midY, 74);

      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.ACCENT_CYAN;
      ctx.fillText(`${e.pctOf21M.toFixed(2)}%`, colPct, midY);
    }

    // Total footer bar
    const fy = rect.y + rect.height - footerH;
    ctx.fillStyle = 'rgba(12, 34, 20, 0.92)';
    ctx.fillRect(rect.x, fy, rect.width, footerH);
    ctx.strokeStyle = THEME.BORDER_SUBTLE;
    ctx.strokeRect(rect.x + 0.5, fy + 0.5, rect.width - 1, footerH - 1);

    ctx.font = font('data', 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.ACCENT_AMBER_HI;
    drawEllipsizedText(
      ctx,
      `TOTAL TRACKED: ${formatBtcAmount(treasuries.totalBtc)} (${formatUsdCompact(treasuries.totalUsd)})`,
      rect.x + 8,
      fy + footerH * 0.5 + 0.5,
      rect.width * 0.72
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = THEME.ACCENT_CYAN;
    ctx.fillText(`${treasuries.pctOf21M.toFixed(2)}% OF 21M`, rect.x + rect.width - 8, fy + footerH * 0.5 + 0.5);

    ctx.restore();
  }

  private renderBtcVsGoldPanel(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    data: BtcOracleDataState
  ): void {
    const { spot } = data;
    const pctGold = safeNum(spot.btcPctOfGold, 0);
    const goldOz = safeNum(spot.btcGoldOz, 0);
    const goldCap = safeNum(spot.goldMarketCapUsd, 20e12);
    const parityPrice = goldCap / 21_000_000;

    ctx.save();

    // Top 3 KPI callouts
    const kH = Math.min(54, Math.round(rect.height * 0.44));
    const cols = [
      {
        label: '1 BTC IN GOLD',
        val: goldOz > 0 ? `${goldOz.toFixed(1)} OZ` : '--',
        col: THEME.ACCENT_AMBER_HI,
      },
      {
        label: 'GOLD PARITY TARGET',
        val: formatUsdCompact(parityPrice),
        col: THEME.TEXT_PRIMARY,
      },
      {
        label: 'GOLD MCAP / BTC MCAP',
        val: `${formatUsdCompact(goldCap)} / ${formatUsdCompact(spot.marketCap)}`,
        col: THEME.ACCENT_CYAN,
      },
    ];
    const cw = Math.floor((rect.width - 10) / 3);
    cols.forEach((c, i) => {
      const cx = rect.x + i * (cw + 5);
      const w = i === 2 ? rect.width - (cw + 5) * 2 : cw;
      ctx.fillStyle = 'rgba(4, 14, 9, 0.90)';
      ctx.fillRect(cx, rect.y, w, kH);
      ctx.strokeStyle = THEME.BORDER_SUBTLE;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx + 0.5, rect.y + 0.5, w - 1, kH - 1);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, c.label, cx + 6, rect.y + 13, w - 12);
      ctx.font = font('data', 14);
      ctx.fillStyle = c.col;
      drawEllipsizedText(ctx, c.val, cx + 6, rect.y + kH - 16, w - 12);
    });

    // Progress LED Gauge: BTC % of Above-Ground Gold Market Cap
    const barY = rect.y + kH + 10;
    const barH = Math.min(34, Math.max(26, rect.height - kH - 14));
    drawSegmentedBarGauge(
      ctx,
      { x: rect.x, y: barY, width: rect.width, height: barH },
      {
        label: 'BTC SHARE OF GOLD MONETARY NETWORK',
        valueText: `${pctGold.toFixed(2)}% OF GOLD`,
        ratio: clamp01(pctGold / 100),
        color: THEME.ACCENT_AMBER,
        segments: 36,
        markerRatio: 0.25,
        markerColor: THEME.ACCENT_CYAN,
      }
    );

    if (barY + barH + 16 <= rect.y + rect.height) {
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      drawEllipsizedText(
        ctx,
        `PURCHASING POWER: $1 = ${formatSatsPerDollar(spot.price)} · ETH/BTC ${spot.ethBtc ? spot.ethBtc.toFixed(4) : '--'}`,
        rect.x,
        barY + barH + 12,
        rect.width
      );
    }

    ctx.restore();
  }

  private renderHurdleCagrBars(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    data: BtcOracleDataState
  ): void {
    const { cagr } = data.metrics;
    const rows: Array<{ label: string; val: number | null }> = [
      { label: '1Y BTC CAGR', val: cagr.cagr1y },
      { label: '3Y BTC CAGR', val: cagr.cagr3y },
      { label: '4Y CYCLE CAGR', val: cagr.cagr4y },
      { label: '5Y BTC CAGR', val: cagr.cagr5y },
      { label: 'ALL-TIME CAGR', val: cagr.cagrAll },
    ];
    const maxScale = 120; // 120% full bar
    const rowH = Math.max(24, Math.floor((rect.height - 6) / rows.length));

    rows.forEach((r, i) => {
      const y = rect.y + i * rowH;
      if (y + 20 > rect.y + rect.height) return;
      const v = safeNum(r.val, 0);
      const col =
        r.val === null
          ? THEME.TEXT_MUTED
          : v >= cagr.equityHurdlePct
            ? THEME.TEXT_PRIMARY
            : v >= cagr.fiatDebasementHurdlePct
              ? THEME.ACCENT_AMBER
              : THEME.ALERT_RED_TEXT;
      drawSegmentedBarGauge(
        ctx,
        { x: rect.x, y, width: rect.width, height: Math.min(28, rowH - 2) },
        {
          label: r.label,
          valueText: r.val !== null ? formatPct(v, 1) : '--',
          ratio: clamp01(Math.max(0, v) / maxScale),
          color: col,
          segments: 24,
          markerRatio: cagr.equityHurdlePct / maxScale,
          markerColor: THEME.ACCENT_CYAN,
        }
      );
    });
  }

  private renderVolatilityTelemetry(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    data: BtcOracleDataState
  ): void {
    const { volatility, ath } = data.metrics;
    const cells: Array<{ label: string; val: string; col: string }> = [
      { label: '30D REALIZED VOL', val: `${volatility.vol30dPct.toFixed(1)}%`, col: THEME.ACCENT_AMBER_HI },
      { label: '90D REALIZED VOL', val: `${volatility.vol90dPct.toFixed(1)}%`, col: THEME.TEXT_BRIGHT },
      {
        label: '1Y SHARPE / SORTINO',
        val: `${volatility.sharpe1y.toFixed(2)} / ${volatility.sortino1y.toFixed(2)}`,
        col: volatility.sharpe1y >= 0.5 ? THEME.TEXT_PRIMARY : THEME.ACCENT_AMBER,
      },
      {
        label: 'ATH DRAWDOWN',
        val: `${formatPct(ath.drawdownPct, 1)} (${ath.daysSinceAth}D)`,
        col: ath.drawdownPct > -15 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT,
      },
    ];

    const gap = 6;
    const cols = 2;
    const rows = 2;
    const cw = Math.floor((rect.width - gap) / cols);
    const ch = Math.floor((rect.height - gap) / rows);

    ctx.save();
    cells.forEach((c, idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const cx = rect.x + colIdx * (cw + gap);
      const cy = rect.y + rowIdx * (ch + gap);
      const w = colIdx === 1 ? rect.width - cw - gap : cw;

      ctx.fillStyle = 'rgba(4, 14, 9, 0.90)';
      ctx.fillRect(cx, cy, w, ch);
      ctx.strokeStyle = THEME.BORDER_SUBTLE;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx + 0.5, cy + 0.5, w - 1, ch - 1);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, c.label, cx + 8, cy + ch * 0.30, w - 14);
      ctx.font = font('data', 14);
      ctx.fillStyle = c.col;
      drawEllipsizedText(ctx, c.val, cx + 8, cy + ch * 0.70, w - 14);
    });
    ctx.restore();
  }

  private renderSovereignProjector(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams
  ): void {
    const { projectorConfig: cfg, projectorResult: res } = params;
    const hov = params.osdMenuOpen || params.controlsOpen ? null : params.hoveredButtonId;
    const gap = 5;
    const halfW = Math.floor((rect.width - gap) * 0.5);
    const stepH = 22;

    // 2x2 Interactive Parameter Steppers
    this.drawMiniStepper(
      ctx,
      { x: rect.x, y: rect.y, width: halfW, height: stepH },
      `STACK ${cfg.stackBtc.toFixed(2)} BTC`,
      BTC_UI_IDS.PROJ_STACK_DEC,
      BTC_UI_IDS.PROJ_STACK_INC,
      THEME.ACCENT_AMBER_HI,
      hov
    );
    this.drawMiniStepper(
      ctx,
      { x: rect.x + halfW + gap, y: rect.y, width: rect.width - halfW - gap, height: stepH },
      `DCA $${cfg.monthlyContributionUsd}/MO`,
      BTC_UI_IDS.PROJ_MO_DEC,
      BTC_UI_IDS.PROJ_MO_INC,
      THEME.TEXT_PRIMARY,
      hov
    );

    const row2Y = rect.y + stepH + 4;
    this.drawMiniStepper(
      ctx,
      { x: rect.x, y: row2Y, width: halfW, height: stepH },
      `HORIZON ${cfg.horizonYears} YRS`,
      BTC_UI_IDS.PROJ_YR_DEC,
      BTC_UI_IDS.PROJ_YR_INC,
      THEME.ACCENT_CYAN,
      hov
    );
    this.drawMiniStepper(
      ctx,
      { x: rect.x + halfW + gap, y: row2Y, width: rect.width - halfW - gap, height: stepH },
      `CAGR ${cfg.assumedBtcCagrPct}%/YR`,
      BTC_UI_IDS.PROJ_CAGR_DEC,
      BTC_UI_IDS.PROJ_CAGR_INC,
      THEME.TEXT_BRIGHT,
      hov
    );

    // Output Projection Cards
    const outY = row2Y + stepH + 8;
    const outH = Math.max(54, rect.y + rect.height - outY);
    const cardW = Math.floor((rect.width - gap * 2) / 3);
    const cards = [
      {
        label: 'NOMINAL VALUE',
        val: formatUsdCompact(res.futureNominalUsd),
        sub: `${res.futureStackBtc.toFixed(2)} BTC`,
        col: THEME.ACCENT_AMBER_HI,
      },
      {
        label: 'REAL POWER (-7%/Y)',
        val: formatUsdCompact(res.futureRealUsd),
        sub: `${res.realMultiple.toFixed(1)}x REAL`,
        col: THEME.TEXT_PRIMARY,
      },
      {
        label: 'PROJECTED SATS/$1',
        val: `${Math.max(1, Math.round(res.satsPerDollarProjected)).toLocaleString()}`,
        sub: `COST ${formatUsdCompact(res.totalContributedUsd)}`,
        col: THEME.ACCENT_CYAN,
      },
    ];

    ctx.save();
    cards.forEach((c, idx) => {
      const cx = rect.x + idx * (cardW + gap);
      const w = idx === 2 ? rect.width - (cardW + gap) * 2 : cardW;
      ctx.fillStyle = 'rgba(4, 15, 9, 0.94)';
      ctx.fillRect(cx, outY, w, outH);
      ctx.strokeStyle = idx === 1 ? THEME.TEXT_PRIMARY : THEME.BORDER_SUBTLE;
      ctx.lineWidth = idx === 1 ? 1.4 : 1;
      ctx.strokeRect(cx + 0.5, outY + 0.5, w - 1, outH - 1);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, c.label, cx + 6, outY + 13, w - 12);

      ctx.font = font('display', 16);
      ctx.fillStyle = c.col;
      drawEllipsizedText(ctx, c.val, cx + 6, outY + outH * 0.54, w - 12);

      ctx.font = font('micro', 12);
      ctx.fillStyle = THEME.TEXT_SECONDARY;
      drawEllipsizedText(ctx, c.sub, cx + 6, outY + outH - 12, w - 12);
    });
    ctx.restore();
  }

  // ===========================================================================
  // STATION 5: [5] CYCLE PILOT (PLAYABLE HISTORICAL FLIGHT SIMULATOR)
  // ===========================================================================

  private renderCyclePilotStation(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    params: BtcCockpitRenderParams
  ): void {
    const { cycleSim: sim, timeSec } = params;
    const hov = params.osdMenuOpen || params.controlsOpen ? null : params.hoveredButtonId;
    const gap = 6;

    // Top Flight Scenario & Warp Control Bar
    const barH = 30;
    this.renderSimControlBar(ctx, { x: rect.x, y: rect.y, width: rect.width, height: barH }, sim, hov);

    const mainY = rect.y + barH + gap;
    const mainH = Math.max(200, rect.height - barH - gap);
    const rightW = Math.round(Math.max(280, Math.min(390, rect.width * 0.34)));
    const leftW = Math.max(300, rect.width - rightW - gap);

    // LEFT: Flight Telemetry Scope + Bottom Allocation Thruster Console
    const thrusterH = 62;
    const scopeH = Math.max(140, mainH - thrusterH - gap);

    const activeScenario =
      CYCLE_SIM_SCENARIOS.find((s) => s.id === sim.scenarioId) ?? CYCLE_SIM_SCENARIOS[0];
    const scopeInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: mainY, width: leftW, height: scopeH },
      {
        title: `CYCLE PILOT SCOPE // ${activeScenario.title}`,
        subtitle: activeScenario.subtitle,
        badgeText:
          sim.phase === 'RUNNING'
            ? `● FLYING ${sim.warpSpeed}X`
            : sim.phase === 'PAUSED'
              ? '❚❚ HOLD'
              : sim.phase === 'DEBRIEF'
                ? `GRADE ${sim.grade}`
                : 'READY',
        badgeTone: sim.phase === 'RUNNING' ? 'live' : sim.phase === 'DEBRIEF' ? 'cyan' : 'amber',
        accentColor: THEME.ACCENT_AMBER,
        showGrid: false,
        timeSec,
      }
    );

    drawCyclePilotScopeChart(ctx, scopeInner, sim, timeSec);

    // Debrief Overlay Card right over scope when flight finishes!
    if (sim.phase === 'DEBRIEF') {
      this.renderSimDebriefCard(ctx, scopeInner, sim, hov);
    } else if (sim.phase === 'READY') {
      this.renderSimReadyBanner(ctx, scopeInner, activeScenario.description, hov);
    }

    // Bottom Left: Allocation Thruster Buttons (0% / 25% / 50% / 75% / 100% BTC)
    const thrInner = drawNostromoPanelFrame(
      ctx,
      { x: rect.x, y: mainY + scopeH + gap, width: leftW, height: thrusterH },
      {
        title: 'BTC EXPOSURE THRUSTERS [A / D]',
        badgeText: `EQUITY ${formatUsd(sim.equityUsd, 0)} · CASH ${formatUsd(sim.cashUsd, 0)} · ${sim.btcHoldings.toFixed(3)} BTC`,
        badgeTone: 'amber',
        accentColor: THEME.TEXT_PRIMARY,
        headerHeight: 21,
        showGrid: false,
        timeSec,
      }
    );

    const allocs: readonly CycleSimAllocPct[] = [0, 25, 50, 75, 100];
    const aGap = 5;
    const aW = Math.floor((thrInner.width - aGap * (allocs.length - 1)) / allocs.length);
    allocs.forEach((pct, i) => {
      const id = `${BTC_UI_IDS.SIM_ALLOC_PREFIX}${pct}`;
      const ax = thrInner.x + i * (aW + aGap);
      const w = i === allocs.length - 1 ? thrInner.width - (aW + aGap) * (allocs.length - 1) : aW;
      const act = sim.targetAllocPct === pct;
      const label = pct === 0 ? '0% CASH' : pct === 100 ? '100% BTC' : `${pct}% BTC`;
      drawChromeButton(
        ctx,
        { x: ax, y: thrInner.y, width: w, height: thrInner.height },
        label,
        {
          id,
          accent: act ? (pct === 0 ? 'cyan' : pct >= 75 ? 'amber' : 'green') : 'muted',
          active: act,
          hovered: hov === id,
          fontPx: 12,
        },
        this.buttons
      );
    });

    // RIGHT: Real-Time Simulated Cockpit Avionics (Simulated Cowen Risk + BMSB + Live Flight Telemetry)
    const rx = rect.x + leftW + gap;
    const curCandle = sim.candles[Math.min(sim.candles.length - 1, Math.max(0, sim.currentIndex))];
    const simRisk = curCandle ? curCandle.riskScore : 0.5;
    const simPrice = curCandle ? curCandle.close : params.data.spot.price;
    const simSma = curCandle?.bmsb20wSma ?? null;
    const simEma = curCandle?.bmsb21wEma ?? null;
    const simBandHi = simSma && simEma ? Math.max(simSma, simEma) : simPrice;
    const simBandLo = simSma && simEma ? Math.min(simSma, simEma) : simPrice;
    const simBandMid = (simBandHi + simBandLo) * 0.5;
    const simBmsbPct = simBandMid > 0 ? ((simPrice - simBandMid) / simBandMid) * 100 : 0;
    const simBmsbRegime: 'ABOVE' | 'TESTING' | 'BELOW' =
      simPrice > simBandHi ? 'ABOVE' : simPrice < simBandLo ? 'BELOW' : 'TESTING';

    const scoreH = Math.max(114, Math.min(148, Math.round(mainH * 0.28)));
    const bmsbH = Math.max(104, Math.min(134, Math.round(mainH * 0.26)));
    const riskH = Math.max(138, mainH - scoreH - bmsbH - gap * 2);

    const riskInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: mainY, width: rightW, height: riskH },
      {
        title: 'SIM COWEN RISK',
        badgeText: curCandle ? curCandle.dateStr : 'STANDBY',
        badgeTone: simRisk >= 0.72 ? 'red' : simRisk < 0.22 ? 'cyan' : 'live',
        accentColor: getRiskColor(simRisk),
        timeSec,
      }
    );
    drawCowenRiskDial(ctx, riskInner, {
      risk: simRisk,
      bandLabel: getRiskBandLabel(simRisk),
      subLabel: curCandle?.mayerMultiple ? `MAYER ${curCandle.mayerMultiple.toFixed(2)}x` : undefined,
      timeSec,
    });

    const bmsbY = mainY + riskH + gap;
    const bmsbInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: bmsbY, width: rightW, height: bmsbH },
      {
        title: 'SIM BMSB ATTITUDE',
        badgeText: simBmsbRegime,
        badgeTone: simBmsbRegime === 'ABOVE' ? 'live' : simBmsbRegime === 'TESTING' ? 'amber' : 'red',
        accentColor: THEME.ACCENT_AMBER,
        timeSec,
      }
    );
    drawBmsbHorizon(ctx, bmsbInner, {
      spotPrice: simPrice,
      sma20w: simSma,
      ema21w: simEma,
      pctAboveBand: simBmsbPct,
      regime: simBmsbRegime,
      timeSec,
    });

    // Live Flight Scoreboard
    const scoreY = bmsbY + bmsbH + gap;
    const scoreInner = drawNostromoPanelFrame(
      ctx,
      { x: rx, y: scoreY, width: rightW, height: scoreH },
      {
        title: 'FLIGHT TELEMETRY & GRADE',
        badgeText: `GRADE ${sim.grade}`,
        badgeTone: sim.grade === 'S' || sim.grade === 'A' ? 'live' : sim.grade === 'B' ? 'cyan' : 'amber',
        accentColor: THEME.ACCENT_CYAN,
        timeSec,
      }
    );
    const sRows: Array<[string, string, string]> = [
      ['PILOT EQUITY', `${formatUsd(sim.equityUsd, 0)} (${formatPct(sim.pilotRoiPct, 1)})`, THEME.TEXT_PRIMARY],
      ['HODL BENCHMARK', `${formatUsd(sim.hodlEquityUsd, 0)} (${formatPct(sim.hodlRoiPct, 1)})`, THEME.ACCENT_AMBER_HI],
      [
        'ALPHA VS HODL',
        formatPct(sim.alphaVsHodlPct, 1),
        sim.alphaVsHodlPct >= 0 ? THEME.TEXT_PRIMARY : THEME.ALERT_RED_TEXT,
      ],
      [
        'MAX DRAWDOWN',
        `${sim.maxDrawdownPct.toFixed(1)}% (HODL ${sim.hodlMaxDrawdownPct.toFixed(1)}%)`,
        Math.abs(sim.maxDrawdownPct) < Math.abs(sim.hodlMaxDrawdownPct) ? THEME.ACCENT_CYAN : THEME.ACCENT_AMBER,
      ],
      ['RISK DISCIPLINE', `${Math.round(sim.riskDisciplineScore)}/100 · ${sim.trades.length} MOVES`, THEME.TEXT_BRIGHT],
    ];
    ctx.save();
    ctx.textBaseline = 'middle';
    const step = Math.max(16, Math.floor(scoreInner.height / sRows.length));
    sRows.forEach(([k, v, col], idx) => {
      const ly = scoreInner.y + 8 + idx * step;
      if (ly > scoreInner.y + scoreInner.height - 4) return;
      ctx.font = font('micro', 12);
      ctx.textAlign = 'left';
      ctx.fillStyle = THEME.TEXT_MUTED;
      drawEllipsizedText(ctx, k, scoreInner.x + 2, ly, scoreInner.width * 0.44);
      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      drawEllipsizedText(ctx, v, scoreInner.x + scoreInner.width - 2, ly, scoreInner.width * 0.56);
    });
    ctx.restore();
  }

  private renderSimControlBar(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    sim: CycleSimState,
    hov: string | null
  ): void {
    const gap = 5;
    const warps: readonly CycleSimWarpSpeed[] = [1, 2, 5];
    const warpW = this.measureMicroPillW(ctx, '5X', 40);
    const resetW = this.measureMicroPillW(ctx, '↻ RST', 64);
    const isRunning = sim.phase === 'RUNNING';
    const playLabel = isRunning ? '❚❚ PAUSE' : sim.phase === 'DEBRIEF' ? '► REFLY' : '► LAUNCH';
    const playW = this.measureMicroPillW(ctx, playLabel, 96);
    const rightRailTotalW = warps.length * warpW + resetW + playW + gap * (warps.length + 2);

    // Dynamically size scenario pills (use full titles whenever they fit cleanly with zero ellipsis!)
    const availLeftW = Math.max(200, rect.width - rightRailTotalW - 10);
    const fullWidths = CYCLE_SIM_SCENARIOS.map((sc) => this.measureMicroPillW(ctx, sc.title, 96));
    const fullSum = fullWidths.reduce((a, b) => a + b, 0) + gap * (CYCLE_SIM_SCENARIOS.length - 1);
    const useFullTitles = fullSum <= availLeftW;

    const shortTitles: Record<CycleSimScenarioId, string> = {
      '2017': '2017 MANIA',
      '2021': '2021 TOP',
      '2024': '2024-26',
      '10Y': '10Y RUN',
    };

    let cx = rect.x;
    CYCLE_SIM_SCENARIOS.forEach((sc, idx) => {
      const id = `${BTC_UI_IDS.SIM_SCENARIO_PREFIX}${sc.id}`;
      const label = useFullTitles ? sc.title : shortTitles[sc.id];
      const w = useFullTitles ? fullWidths[idx] : this.measureMicroPillW(ctx, label, 72);
      const act = sim.scenarioId === sc.id;
      drawChromeButton(
        ctx,
        { x: cx, y: rect.y, width: w, height: rect.height },
        label,
        { id, accent: act ? 'amber' : 'muted', active: act, hovered: hov === id, fontPx: 12 },
        this.buttons
      );
      cx += w + gap;
    });

    // Right-aligned Flight Playback + Warp Controls
    let rx = rect.x + rect.width;

    for (let i = warps.length - 1; i >= 0; i--) {
      const sp = warps[i];
      const id = `${BTC_UI_IDS.SIM_WARP_PREFIX}${sp}`;
      rx -= warpW;
      drawChromeButton(
        ctx,
        { x: rx, y: rect.y, width: warpW, height: rect.height },
        `${sp}X`,
        {
          id,
          accent: sim.warpSpeed === sp ? 'cyan' : 'muted',
          active: sim.warpSpeed === sp,
          hovered: hov === id,
          fontPx: 12,
        },
        this.buttons
      );
      rx -= gap;
    }

    rx -= resetW;
    drawChromeButton(
      ctx,
      { x: rx, y: rect.y, width: resetW, height: rect.height },
      '↻ RST',
      { id: BTC_UI_IDS.SIM_RESET, accent: 'muted', hovered: hov === BTC_UI_IDS.SIM_RESET, fontPx: 12 },
      this.buttons
    );
    rx -= gap;

    rx -= playW;
    const playId = isRunning ? BTC_UI_IDS.SIM_PAUSE : BTC_UI_IDS.SIM_LAUNCH;
    drawChromeButton(
      ctx,
      { x: rx, y: rect.y, width: playW, height: rect.height },
      playLabel,
      {
        id: playId,
        accent: isRunning ? 'amber' : 'green',
        active: !isRunning,
        hovered: hov === playId,
        fontPx: 12,
      },
      this.buttons
    );
  }

  private renderSimReadyBanner(
    ctx: CanvasRenderingContext2D,
    scopeRect: ViewportRect,
    desc: string,
    hov: string | null
  ): void {
    const bw = Math.min(440, scopeRect.width - 28);
    const bh = 112;
    const bx = Math.round(scopeRect.x + (scopeRect.width - bw) * 0.5);
    const by = Math.round(scopeRect.y + (scopeRect.height - bh) * 0.5);

    ctx.save();
    ctx.fillStyle = 'rgba(3, 12, 7, 0.94)';
    ctx.fillRect(bx, by, bw, bh);
    drawCornerBrackets(ctx, bx, by, bw, bh, 12, THEME.ACCENT_AMBER, 2);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font('head', 14);
    ctx.fillStyle = THEME.ACCENT_AMBER_HI;
    ctx.fillText('CYCLE PILOT FLIGHT SIMULATOR', bx + bw * 0.5, by + 20);

    ctx.font = font('prose', 12);
    ctx.fillStyle = THEME.TEXT_BRIGHT;
    const lines = wrapTextLines(ctx, desc, bw - 28, 2);
    lines.forEach((l, i) => ctx.fillText(l, bx + bw * 0.5, by + 42 + i * 16));

    const btnW = 196;
    drawChromeButton(
      ctx,
      { x: Math.round(bx + (bw - btnW) * 0.5), y: by + bh - 34, width: btnW, height: 26 },
      '► LAUNCH MISSION [SPACE]',
      {
        id: BTC_UI_IDS.SIM_LAUNCH,
        accent: 'green',
        active: true,
        hovered: hov === BTC_UI_IDS.SIM_LAUNCH,
        fontPx: 12,
      },
      this.buttons
    );
    ctx.restore();
  }

  private renderSimDebriefCard(
    ctx: CanvasRenderingContext2D,
    scopeRect: ViewportRect,
    sim: CycleSimState,
    hov: string | null
  ): void {
    const bw = Math.min(460, scopeRect.width - 24);
    const bh = Math.min(206, scopeRect.height - 20);
    const bx = Math.round(scopeRect.x + (scopeRect.width - bw) * 0.5);
    const by = Math.round(scopeRect.y + (scopeRect.height - bh) * 0.5);

    ctx.save();
    ctx.fillStyle = 'rgba(3, 12, 7, 0.96)';
    ctx.fillRect(bx, by, bw, bh);
    drawCornerBrackets(ctx, bx, by, bw, bh, 14, THEME.ACCENT_CYAN, 2.2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font('display', 17);
    ctx.fillStyle = THEME.ACCENT_CYAN;
    ctx.fillText(`FLIGHT DEBRIEF // GRADE ${sim.grade}`, bx + 14, by + 22);

    ctx.font = font('data', 13);
    ctx.fillStyle = THEME.TEXT_PRIMARY;
    ctx.fillText(
      `PILOT: ${formatUsd(sim.equityUsd, 0)} (${formatPct(sim.pilotRoiPct, 1)})   |   HODL: ${formatPct(sim.hodlRoiPct, 1)}`,
      bx + 14,
      by + 48
    );

    ctx.fillStyle = sim.alphaVsHodlPct >= 0 ? THEME.TEXT_BRIGHT : THEME.ACCENT_AMBER_HI;
    ctx.fillText(
      `ALPHA VS HODL: ${formatPct(sim.alphaVsHodlPct, 1)}   |   MAX DD: ${sim.maxDrawdownPct.toFixed(1)}%   |   DISCIPLINE: ${Math.round(sim.riskDisciplineScore)}/100`,
      bx + 14,
      by + 72
    );

    ctx.font = font('prose', 12);
    ctx.fillStyle = THEME.TEXT_SECONDARY;
    const lines = wrapTextLines(ctx, sim.debriefNote, bw - 28, 3);
    lines.forEach((l, i) => ctx.fillText(l, bx + 14, by + 98 + i * 17));

    const btnW = 160;
    const btnY = by + bh - 36;
    drawChromeButton(
      ctx,
      { x: bx + 14, y: btnY, width: btnW, height: 28 },
      '► FLY AGAIN',
      { id: BTC_UI_IDS.SIM_LAUNCH, accent: 'green', active: true, hovered: hov === BTC_UI_IDS.SIM_LAUNCH, fontPx: 12 },
      this.buttons
    );

    const nextIds: readonly CycleSimScenarioId[] = ['2017', '2021', '2024', '10Y'];
    const nextSc = nextIds[(nextIds.indexOf(sim.scenarioId) + 1) % nextIds.length];
    const nextId = `${BTC_UI_IDS.SIM_SCENARIO_PREFIX}${nextSc}`;
    drawChromeButton(
      ctx,
      { x: bx + bw - 14 - btnW, y: btnY, width: btnW, height: 28 },
      `NEXT: ${nextSc} ►`,
      { id: nextId, accent: 'amber', hovered: hov === nextId, fontPx: 12 },
      this.buttons
    );
    ctx.restore();
  }

  // ===========================================================================
  // SHARED MODALS (SYSTEM MENU & [H] GUIDE)
  // ===========================================================================

  private renderSystemMenu(ctx: CanvasRenderingContext2D, params: BtcCockpitRenderParams): void {
    const activeProgramId = 'bitcoin' as CartridgeProgramId;
    drawSystemMenuModal(
      ctx,
      params.width,
      params.height,
      {
        programTitle: 'BITCOIN ORACLE',
        activeProgramId,
        crtPreset: params.crtPreset,
        crtModeLocked: false,
        phosphorTheme: params.phosphorTheme,
        masterVolume: params.masterVolume,
        audioMuted: params.audioMuted,
        musicEnabled: params.musicEnabled,
        isFullscreen: params.isFullscreen,
        hoveredButtonId: params.hoveredButtonId,
        canRestart: params.activeStation === 'SIM',
        restartLabel: '↻ RESET CYCLE PILOT',
        leaderboardLabel: '↻ SYNC LIVE FEEDS',
        canReturnToGameMenu: params.activeStation !== 'COMMAND',
        gameMenuLabel: '◄ COMMAND DECK',
        confirmExitPending: params.confirmExitPending,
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
        programTitle: 'BITCOIN ORACLE // FIELD GUIDE',
        subtitle: 'LIVE KEYLESS BITCOIN TELEMETRY // COWEN · CHECKONCHAIN · STRIVE · STRATEGY',
        leftColumnTitle: 'COCKPIT STATIONS & CHART KEYS',
        rightColumnTitle: 'CYCLE PILOT & SYSTEM KEYS',
        leftControls: [
          { keys: '1 - 5', action: 'Switch Stations (Command, Risk, On-Chain, Macro, Sim)' },
          { keys: 'L', action: 'Toggle Logarithmic / Linear chart Y-axis scale' },
          { keys: 'T', action: 'Cycle chart timeframe (30D -> 90D -> 1Y -> 4Y -> ALL)' },
          { keys: 'HOVER', action: 'Magnetic crosshair & synchronized oscillator tooltip' },
          { keys: 'CLICK', action: 'Inspect live Mempool / Confirmed blocks & steppers' },
        ],
        rightControls: [
          { keys: 'SPACE', action: 'Launch or Pause Cycle Pilot historical flight' },
          { keys: 'A / D', action: 'Throttle BTC exposure (0% -> 100%) in Cycle Pilot' },
          { keys: 'W', action: 'Cycle Cycle Pilot warp speed (1X / 2X / 5X)' },
          { keys: 'R', action: 'Force refresh live WebSocket & REST telemetry feeds' },
          { keys: 'H / ESC', action: 'Toggle Field Guide [H] or MU-TH-UR System Menu [ESC]' },
        ],
        coreRules: [
          'Cowen Risk (0.00–1.00) fuses Log Regression Rainbow, Mayer Multiple, 200W MA, and Puell Multiple. Below 0.25 signals Deep Value; above 0.75 warns of Euphoria.',
          'BMSB Attitude compares spot BTC against the 20W SMA & 21W EMA bull-market support corridor; Checkonchain tracks live Mempool blocks, Hash Ribbons, and 21M scarcity.',
          'Strive & Strategy panels track BTC Hurdle CAGR vs 7% fiat debasement, Corporate Treasuries, and Gold parity. Test cycle timing in [5] Cycle Pilot to beat HODL!',
        ],
        hoveredButtonId: params.hoveredButtonId,
      },
      this.buttons
    );
  }

  // ===========================================================================
  // UTILITY HELPERS
  // ===========================================================================

  private drawMiniStepper(
    ctx: CanvasRenderingContext2D,
    rect: ViewportRect,
    label: string,
    decId: string,
    incId: string,
    accentColor: string,
    hov: string | null
  ): void {
    const btnW = 24;
    drawChromeButton(
      ctx,
      { x: rect.x, y: rect.y, width: btnW, height: rect.height },
      '-',
      { id: decId, accent: 'green', hovered: hov === decId, fontPx: 13 },
      this.buttons
    );
    drawChromeButton(
      ctx,
      { x: rect.x + rect.width - btnW, y: rect.y, width: btnW, height: rect.height },
      '+',
      { id: incId, accent: 'green', hovered: hov === incId, fontPx: 13 },
      this.buttons
    );

    const midX = rect.x + btnW + 2;
    const midW = Math.max(20, rect.width - btnW * 2 - 4);
    ctx.save();
    ctx.fillStyle = 'rgba(4, 14, 9, 0.94)';
    ctx.fillRect(midX, rect.y, midW, rect.height);
    ctx.strokeStyle = THEME.BORDER_SUBTLE;
    ctx.lineWidth = 1;
    ctx.strokeRect(midX + 0.5, rect.y + 0.5, midW - 1, rect.height - 1);
    ctx.font = font('micro', 12);
    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsizedText(ctx, label, midX + midW * 0.5, rect.y + rect.height * 0.5 + 0.5, midW - 6);
    ctx.restore();
  }

  private buildConveyorItems(data: BtcOracleDataState): {
    pendingItems: ConveyorBlockItem[];
    confirmedItems: ConveyorBlockItem[];
  } {
    const { mempool } = data;
    const pendingItems: ConveyorBlockItem[] = mempool.mempoolBlocks.slice(0, 6).map((b, idx) => ({
      id: `${BTC_UI_IDS.BLOCK_PENDING_PREFIX}${idx}`,
      kind: 'PENDING',
      topLabel: idx === 0 ? 'NEXT +1' : `MEM +${idx + 1}`,
      midLabel: `${formatFeeRate(b.medianFee)} sat/vB`,
      botLabel: `${(b.nTx / 1000).toFixed(1)}k TX`,
      fillRatio: clamp01(b.blockVSize / 1_000_000),
    }));

    const confirmedItems: ConveyorBlockItem[] = mempool.confirmedBlocks.slice(0, 6).map((b, idx) => ({
      id: `${BTC_UI_IDS.BLOCK_CONFIRMED_PREFIX}${idx}`,
      kind: 'CONFIRMED',
      topLabel: `#${b.height.toLocaleString()}`,
      midLabel: `${formatFeeRate(b.medianFee)} sat/vB`,
      botLabel: `${(b.sizeBytes / 1_000_000).toFixed(2)} MB`,
      fillRatio: clamp01(b.weight / 4_000_000),
    }));

    return { pendingItems, confirmedItems };
  }
}
