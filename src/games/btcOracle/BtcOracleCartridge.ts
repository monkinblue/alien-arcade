import {
  CONTROLS_CARD_IDS,
  handleSystemMenuAction,
  handleSystemMenuKey,
  SYSTEM_MENU_IDS,
  TOP_CHROME_IDS,
  type SystemMenuActionCallbacks,
} from '../../render/chrome';
import type {
  Cartridge,
  CrtShaderFrameParams,
  CrtShockwaveUniform,
  HostEnvironment,
} from '../../shell/Cartridge';
import type { ViewportRect } from '../../types';
import { BtcAudio } from './BtcAudio';
import { BtcFeedService } from './BtcFeedService';
import {
  computeSovereignProjection,
  createCycleSim,
  runDcaBacktest,
  setCycleSimAllocation,
  setCycleSimWarp,
  startCycleSim,
  stepCycleSim,
} from './BtcMetricsEngine';
import { BTC_UI_IDS, BtcPanelsRenderer } from './BtcPanelsRenderer';
import {
  BTC_STATIONS,
  DEFAULT_CHART_OVERLAYS,
  DEFAULT_DCA_CONFIG,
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

const TIMEFRAME_ORDER: readonly BtcTimeframe[] = ['30D', '90D', '1Y', '4Y', 'ALL'];
const ALLOC_STEPS: readonly CycleSimAllocPct[] = [0, 25, 50, 75, 100];
const WARP_CYCLE: readonly CycleSimWarpSpeed[] = [1, 2, 5];

export class BtcOracleCartridge implements Cartridge {
  public readonly id = 'bitcoin';

  private host: HostEnvironment;
  private listenerAbort: AbortController | null = null;
  private btcAudio: BtcAudio;
  private feedService: BtcFeedService;
  private panels = new BtcPanelsRenderer();

  private viewportWidth = 1280;
  private viewportHeight = 800;
  private offsetX = 0;
  private offsetY = 0;
  private crtRect: ViewportRect = { x: 0, y: 0, width: 1280, height: 800 };
  private backgroundPaused = false;

  // Cockpit view state
  private activeStation: BtcStationId = 'COMMAND';
  private timeframe: BtcTimeframe = '4Y';
  private scale: BtcChartScale = 'LOG';
  private overlays: BtcChartOverlays = { ...DEFAULT_CHART_OVERLAYS };
  private oscillator: BtcLowerOscillator = 'RISK';
  private selectedBlockId: string | null = null;

  // Interactive DCA & Sovereign Projector state + memoized results
  private dcaConfig: DcaBacktestConfig = { ...DEFAULT_DCA_CONFIG };
  private dcaResult: DcaBacktestResult;
  private lastDcaHistoryRef: readonly unknown[] | null = null;

  private projectorConfig: SovereignProjectorConfig = {
    stackBtc: 0.25,
    monthlyContributionUsd: 500,
    horizonYears: 10,
    assumedBtcCagrPct: 25,
    fiatDebasementPct: 7,
  };
  private projectorResult: SovereignProjectorResult;

  // Playable Cycle Pilot Simulator state
  private cycleSim: CycleSimState;
  private simHistoryArchiveWasFallback = true;

  // Pointer & UI interaction state
  private cursor: { x: number; y: number } | null = null;
  private hoveredButtonId: string | null = null;
  private osdMenuOpen = false;
  private controlsOpen = false;
  private confirmExitPending = false;
  private confirmExitTimer = 0;

  // Live visual juice timers
  private tickFlash = 0; // -1..+1 decaying pulse on live trade
  private blockPulseTimer = 0; // glows + shockwave when a new Bitcoin block is mined
  private glitchIntensity = 0;
  private lastWheelZoomMs = 0;

  private statusToast: {
    text: string;
    tone: 'green' | 'amber' | 'red' | 'cyan';
    timer: number;
    duration: number;
  } | null = null;

  constructor(host: HostEnvironment) {
    this.host = host;
    this.btcAudio = new BtcAudio(host.audio);

    this.feedService = new BtcFeedService({
      onStateChange: (state) => this.handleFeedStateChange(state),
      onSpotTick: (_price, dir, sizeBtc) => {
        this.tickFlash = dir >= 0 ? 1.0 : -1.0;
        if (!this.backgroundPaused && !this.isAnyModalOpen()) {
          this.btcAudio.playTradeTick(dir, sizeBtc);
        }
      },
      onNewBlockMined: (block) => {
        this.blockPulseTimer = 1.65;
        this.glitchIntensity = Math.max(this.glitchIntensity, 0.22);
        this.btcAudio.playNewBlockChime();
        this.showToast(
          `★ NEW BLOCK MINED #${block.height.toLocaleString()} · ${block.poolName || 'NETWORK'} (${block.txCount.toLocaleString()} TX) ★`,
          'cyan',
          3.4
        );
      },
      onRiskZoneChange: (_prev, next, score) => {
        this.btcAudio.playRiskZoneAlert(next);
        this.showToast(
          `COWEN RISK THRESHOLD: ${next} (${score.toFixed(3)})`,
          score >= 0.72 ? 'red' : score < 0.2 ? 'cyan' : 'amber',
          2.6
        );
      },
    });

    const initState = this.feedService.getState();
    this.lastDcaHistoryRef = initState.history;
    this.dcaResult = runDcaBacktest(initState.history, this.dcaConfig);
    this.projectorResult = computeSovereignProjection(initState.spot.price, this.projectorConfig);
    this.cycleSim = createCycleSim(initState.history, '2024');
    this.simHistoryArchiveWasFallback = initState.metrics.isArchiveFallback;
  }

  public mount(): void {
    this.unmount();
    this.listenerAbort = new AbortController();
    const signal = this.listenerAbort.signal;

    const vp = this.host.getViewport();
    this.resize(vp.width, vp.height, vp.offsetX, vp.offsetY);

    this.backgroundPaused = false;
    this.osdMenuOpen = false;
    this.controlsOpen = false;
    this.confirmExitPending = false;
    this.confirmExitTimer = 0;
    this.hoveredButtonId = null;
    this.cursor = null;
    this.tickFlash = 0;
    this.blockPulseTimer = 0;
    this.glitchIntensity = 0;
    this.statusToast = null;

    this.host.setModalOpen(false);
    this.host.setCrtModeLocked(false);

    this.btcAudio.mount();
    this.feedService.start();
    this.bindListeners(signal);
  }

  public unmount(): void {
    if (this.listenerAbort) {
      this.listenerAbort.abort();
      this.listenerAbort = null;
    }
    this.feedService.stop();
    this.btcAudio.unmount();
    this.host.music.stopGameplayMusic(0.5);
    this.host.audio.stopCartridgeLoops();
    this.host.setModalOpen(false);
    this.host.setCrtModeLocked(false);

    this.osdMenuOpen = false;
    this.controlsOpen = false;
    this.confirmExitPending = false;
    this.confirmExitTimer = 0;
    this.hoveredButtonId = null;
    this.cursor = null;
    document.body.style.cursor = 'default';
  }

  public resize(width: number, height: number, offsetX = 0, offsetY = 0): void {
    this.viewportWidth = Math.max(320, width);
    this.viewportHeight = Math.max(240, height);
    this.offsetX = offsetX;
    this.offsetY = offsetY;
    this.crtRect = { x: 0, y: 0, width: this.viewportWidth, height: this.viewportHeight };
  }

  public setBackgroundPaused(paused: boolean): void {
    this.backgroundPaused = paused;
    if (paused) {
      this.btcAudio.silenceAll();
      this.host.music.stopGameplayMusic(0.4);
    }
  }

  // ===========================================================================
  // LIVE DATA SYNC & MEMOIZED CALCULATIONS
  // ===========================================================================

  private handleFeedStateChange(state: BtcOracleDataState): void {
    if (state.history !== this.lastDcaHistoryRef) {
      this.lastDcaHistoryRef = state.history;
      this.dcaResult = runDcaBacktest(state.history, this.dcaConfig);

      // Upgrade Cycle Pilot dataset transparently when live history replaces offline archive while READY
      if (
        this.cycleSim.phase === 'READY' &&
        (this.simHistoryArchiveWasFallback !== state.metrics.isArchiveFallback ||
          this.cycleSim.candles.length < 100)
      ) {
        this.cycleSim = createCycleSim(state.history, this.cycleSim.scenarioId);
        this.simHistoryArchiveWasFallback = state.metrics.isArchiveFallback;
      }
    }
    this.projectorResult = computeSovereignProjection(state.spot.price, this.projectorConfig);
  }

  private recomputeDca(): void {
    this.dcaResult = runDcaBacktest(this.feedService.getState().history, this.dcaConfig);
  }

  private recomputeProjector(): void {
    this.projectorResult = computeSovereignProjection(
      this.feedService.getState().spot.price,
      this.projectorConfig
    );
  }

  private isAnyModalOpen(): boolean {
    return this.osdMenuOpen || this.controlsOpen;
  }

  private showToast(
    text: string,
    tone: 'green' | 'amber' | 'red' | 'cyan' = 'amber',
    duration = 1.6
  ): void {
    this.statusToast = { text, tone, timer: duration, duration };
  }

  private toggleMuteWithToast(): void {
    const nextMuted = !this.host.isMuted();
    this.host.setMuted(nextMuted);
    if (!nextMuted) {
      this.btcAudio.playUiClick('confirm');
    } else {
      this.btcAudio.silenceAll();
    }
    this.showToast(
      nextMuted ? 'AUDIO BUS: MUTED [M]' : 'AUDIO BUS: ONLINE [M]',
      nextMuted ? 'red' : 'green',
      1.2
    );
  }

  private toggleMusicWithToast(): void {
    const enabled = this.host.toggleMusic();
    this.btcAudio.playUiClick('toggle');
    this.showToast(enabled ? 'MUSIC: ON' : 'MUSIC: OFF', enabled ? 'green' : 'amber', 1.2);
  }

  private requestExitToHub(): void {
    const simRunning = this.activeStation === 'SIM' && this.cycleSim.phase === 'RUNNING';
    if (simRunning && !this.confirmExitPending) {
      this.confirmExitPending = true;
      this.confirmExitTimer = 3.5;
      this.btcAudio.playUiClick('toggle');
      this.showToast('CYCLE PILOT ACTIVE — CLICK [CONFIRM EXIT?] TO RETURN TO HUB', 'amber', 2.2);
      return;
    }
    this.confirmExitPending = false;
    this.confirmExitTimer = 0;
    this.host.exitToMuthurOs('EXITED BITCOIN ORACLE // TELEMETRY STREAMS CLOSED.');
  }

  private switchStation(station: BtcStationId): void {
    if (this.activeStation === station) return;
    this.activeStation = station;
    this.confirmExitPending = false;
    this.confirmExitTimer = 0;
    this.btcAudio.playUiClick('tab');
    const meta = BTC_STATIONS.find((s) => s.id === station);
    if (meta) {
      this.showToast(`STATION [${meta.keyNum}] // ${meta.label}`, 'cyan', 1.1);
    }
  }

  private getSystemMenuCallbacks(): SystemMenuActionCallbacks {
    return {
      onResume: () => {
        this.osdMenuOpen = false;
        this.confirmExitPending = false;
        this.confirmExitTimer = 0;
      },
      onRestart: () => {
        this.osdMenuOpen = false;
        this.cycleSim = createCycleSim(
          this.feedService.getState().history,
          this.cycleSim.scenarioId
        );
        this.btcAudio.playUiClick('confirm');
        this.showToast('CYCLE PILOT MISSION RESET', 'amber', 1.4);
      },
      onReturnToGameMenu: () => {
        this.osdMenuOpen = false;
        this.switchStation('COMMAND');
      },
      onOpenLeaderboard: () => {
        this.osdMenuOpen = false;
        this.feedService.refreshAll();
        this.btcAudio.playUiClick('confirm');
        this.showToast('FORCED REFRESH ON ALL LIVE TELEMETRY FEEDS...', 'cyan', 1.8);
      },
      onExitToHub: () => {
        this.requestExitToHub();
      },
    };
  }

  // ===========================================================================
  // EVENT LISTENERS (POINTER, WHEEL, KEYBOARD)
  // ===========================================================================

  private bindListeners(signal: AbortSignal): void {
    window.addEventListener(
      'pointermove',
      (e) => {
        const mapped = this.host.webglCrt.mapClientToCrtUv(
          e.clientX - this.offsetX,
          e.clientY - this.offsetY,
          this.crtRect,
          this.host.getCrtIntensity()
        );
        if (!mapped.inside) {
          this.cursor = null;
          this.hoveredButtonId = null;
          document.body.style.cursor = 'default';
          return;
        }
        const cx = mapped.u * this.crtRect.width;
        const cy = mapped.v * this.crtRect.height;
        this.cursor = { x: cx, y: cy };
        const hit = this.panels.hitTestButton(cx, cy);
        this.hoveredButtonId = hit;
        document.body.style.cursor = hit ? 'pointer' : 'default';
      },
      { signal }
    );

    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        void this.host.audio.unlock();
        const mapped = this.host.webglCrt.mapClientToCrtUv(
          e.clientX - this.offsetX,
          e.clientY - this.offsetY,
          this.crtRect,
          this.host.getCrtIntensity()
        );
        if (!mapped.inside) return;

        const cx = mapped.u * this.crtRect.width;
        const cy = mapped.v * this.crtRect.height;
        const hitId = this.panels.hitTestButton(cx, cy);
        if (hitId) {
          this.handleButtonClick(hitId);
          return;
        }

        // Clicking outside cancels pending exit confirm latch
        this.confirmExitPending = false;
        this.confirmExitTimer = 0;
      },
      { signal }
    );

    // Smooth mouse-wheel timeframe zoom on Command Deck / Risk & Cycles charts
    window.addEventListener(
      'wheel',
      (e) => {
        if (
          this.isAnyModalOpen() ||
          (this.activeStation !== 'COMMAND' && this.activeStation !== 'RISK') ||
          Math.abs(e.deltaY) < 4
        ) {
          return;
        }
        const now = performance.now();
        if (now - this.lastWheelZoomMs < 220) return;
        const mapped = this.host.webglCrt.mapClientToCrtUv(
          e.clientX - this.offsetX,
          e.clientY - this.offsetY,
          this.crtRect,
          this.host.getCrtIntensity()
        );
        if (!mapped.inside) return;

        e.preventDefault();
        this.lastWheelZoomMs = now;
        const curIdx = TIMEFRAME_ORDER.indexOf(this.timeframe);
        const dir = e.deltaY > 0 ? 1 : -1;
        const nextIdx = Math.max(0, Math.min(TIMEFRAME_ORDER.length - 1, curIdx + dir));
        if (nextIdx !== curIdx) {
          this.timeframe = TIMEFRAME_ORDER[nextIdx];
          this.btcAudio.playUiClick('rotary');
          this.showToast(`CHART TIMEFRAME: ${this.timeframe}`, 'cyan', 1.0);
        }
      },
      { signal, passive: false }
    );

    window.addEventListener(
      'keydown',
      (e) => {
        if (['Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
          e.preventDefault();
        }
        void this.host.audio.unlock();

        // Universal [M] Mute
        if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          this.toggleMuteWithToast();
          return;
        }

        // System Menu Modal open
        if (this.osdMenuOpen) {
          if (handleSystemMenuKey(e, this.host, this.getSystemMenuCallbacks())) {
            return;
          }
          if ((e.code === 'KeyH' || e.key === '?') && !e.repeat) {
            e.preventDefault();
            this.osdMenuOpen = false;
            this.controlsOpen = true;
            this.btcAudio.playUiClick('tab');
            return;
          }
          return;
        }

        // Guide / Controls Modal open
        if (this.controlsOpen) {
          if (e.code === 'Escape' || e.code === 'KeyH' || e.key === '?') {
            e.preventDefault();
            this.controlsOpen = false;
            this.btcAudio.playUiClick('toggle');
          }
          return;
        }

        // [H] or [?] opens Field Guide
        if ((e.code === 'KeyH' || e.key === '?') && !e.repeat) {
          e.preventDefault();
          this.controlsOpen = true;
          this.btcAudio.playUiClick('tab');
          return;
        }

        // [ESC] opens System Menu
        if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          this.confirmExitPending = false;
          this.osdMenuOpen = true;
          this.btcAudio.playUiClick('tab');
          return;
        }

        if (e.ctrlKey || e.metaKey || e.altKey) return;

        // [1]-[5] Switch Cockpit Stations
        if (!e.repeat) {
          const stationMap: Record<string, BtcStationId> = {
            Digit1: 'COMMAND',
            Numpad1: 'COMMAND',
            Digit2: 'RISK',
            Numpad2: 'RISK',
            Digit3: 'ONCHAIN',
            Numpad3: 'ONCHAIN',
            Digit4: 'MACRO',
            Numpad4: 'MACRO',
            Digit5: 'SIM',
            Numpad5: 'SIM',
          };
          const targetStation = stationMap[e.code];
          if (targetStation) {
            e.preventDefault();
            this.switchStation(targetStation);
            return;
          }
        }

        // [L] Toggle LOG / LINEAR scale
        if (e.code === 'KeyL' && !e.repeat) {
          this.scale = this.scale === 'LOG' ? 'LINEAR' : 'LOG';
          this.btcAudio.playUiClick('toggle');
          this.showToast(`Y-AXIS SCALE: ${this.scale}`, 'cyan', 1.1);
          return;
        }

        // [T] Cycle Timeframe
        if (e.code === 'KeyT' && !e.repeat) {
          const idx = TIMEFRAME_ORDER.indexOf(this.timeframe);
          this.timeframe = TIMEFRAME_ORDER[(idx + 1) % TIMEFRAME_ORDER.length];
          this.btcAudio.playUiClick('rotary');
          this.showToast(`CHART TIMEFRAME: ${this.timeframe}`, 'cyan', 1.1);
          return;
        }

        // [R] Force Refresh Live Feeds
        if (e.code === 'KeyR' && !e.repeat) {
          this.feedService.refreshAll();
          this.btcAudio.playUiClick('confirm');
          this.showToast('SYNCING ALL LIVE BITCOIN TELEMETRY FEEDS...', 'cyan', 1.8);
          return;
        }

        // Station 5: Cycle Pilot flight hotkeys
        if (this.activeStation === 'SIM' && !e.repeat) {
          if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
            this.toggleSimRunPause();
            return;
          }
          if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
            this.stepSimAllocation(-1);
            return;
          }
          if (e.code === 'KeyD' || e.code === 'ArrowRight') {
            this.stepSimAllocation(1);
            return;
          }
          if (e.code === 'KeyW') {
            const cur = WARP_CYCLE.indexOf(this.cycleSim.warpSpeed === 0 ? 1 : this.cycleSim.warpSpeed);
            const nextWarp = WARP_CYCLE[(cur + 1) % WARP_CYCLE.length];
            this.cycleSim = setCycleSimWarp(this.cycleSim, nextWarp);
            this.btcAudio.playUiClick('rotary');
            this.showToast(`CYCLE PILOT WARP: ${nextWarp}X`, 'cyan', 1.1);
          }
        }
      },
      { signal }
    );
  }

  private toggleSimRunPause(): void {
    if (this.cycleSim.phase === 'RUNNING') {
      this.cycleSim = setCycleSimWarp(this.cycleSim, 0);
      this.btcAudio.playUiClick('toggle');
      this.showToast('CYCLE PILOT PAUSED', 'amber', 1.1);
    } else {
      this.cycleSim = startCycleSim(this.cycleSim);
      this.btcAudio.playUiClick('confirm');
      this.showToast(`CYCLE PILOT ENGAGED (${this.cycleSim.warpSpeed}X)`, 'green', 1.2);
    }
  }

  private stepSimAllocation(delta: -1 | 1): void {
    const idx = ALLOC_STEPS.indexOf(this.cycleSim.targetAllocPct);
    const nextIdx = Math.max(0, Math.min(ALLOC_STEPS.length - 1, idx + delta));
    const nextAlloc = ALLOC_STEPS[nextIdx];
    if (nextAlloc !== this.cycleSim.targetAllocPct) {
      this.cycleSim = setCycleSimAllocation(this.cycleSim, nextAlloc);
      this.btcAudio.playSimTradeConfirm(nextAlloc);
      this.showToast(`BTC THRUSTER EXPOSURE: ${nextAlloc}%`, nextAlloc >= 75 ? 'amber' : 'green', 1.0);
    }
  }

  // ===========================================================================
  // BUTTON CLICK ROUTER
  // ===========================================================================

  private handleButtonClick(id: string): void {
    // 1. Unified System Menu
    if (this.osdMenuOpen) {
      if (id === SYSTEM_MENU_IDS.VOL_MUTE) {
        this.toggleMuteWithToast();
        return;
      }
      if (id === SYSTEM_MENU_IDS.MUSIC_TOGGLE) {
        this.toggleMusicWithToast();
        return;
      }
      if (handleSystemMenuAction(id, this.host, this.getSystemMenuCallbacks())) {
        return;
      }
    }

    // 2. Top Chrome Bar & Shared Modals
    if (id === TOP_CHROME_IDS.HUB) {
      this.requestExitToHub();
      return;
    }
    this.confirmExitPending = false;
    this.confirmExitTimer = 0;

    if (id === TOP_CHROME_IDS.CRT) {
      const next = this.host.toggle1979Crt();
      this.btcAudio.playUiClick('toggle');
      this.showToast(
        next === 'CLASSIC_1979' ? '1979 CRT MODE: ON' : '1979 CRT MODE: OFF (CLEAN)',
        next === 'CLASSIC_1979' ? 'amber' : 'green',
        1.4
      );
      return;
    }
    if (id === TOP_CHROME_IDS.AUDIO) {
      this.toggleMuteWithToast();
      return;
    }
    if (id === TOP_CHROME_IDS.MUSIC) {
      this.toggleMusicWithToast();
      return;
    }
    if (id === TOP_CHROME_IDS.CONTROLS) {
      this.osdMenuOpen = false;
      this.controlsOpen = !this.controlsOpen;
      this.btcAudio.playUiClick('tab');
      return;
    }
    if (id === TOP_CHROME_IDS.MENU) {
      this.controlsOpen = false;
      this.osdMenuOpen = !this.osdMenuOpen;
      this.btcAudio.playUiClick('tab');
      return;
    }
    if (id === CONTROLS_CARD_IDS.CLOSE) {
      this.controlsOpen = false;
      this.btcAudio.playUiClick('toggle');
      return;
    }

    // 3. Station Tabs & Manual Sync
    if (id.startsWith(BTC_UI_IDS.TAB_PREFIX)) {
      const st = id.slice(BTC_UI_IDS.TAB_PREFIX.length) as BtcStationId;
      this.switchStation(st);
      return;
    }
    if (id === BTC_UI_IDS.REFRESH_FEEDS) {
      this.feedService.refreshAll();
      this.btcAudio.playUiClick('confirm');
      this.showToast('SYNCING LIVE BITCOIN TELEMETRY...', 'cyan', 1.6);
      return;
    }

    // 4. Chart Controls (Timeframe, Scale, Overlays, Oscillator)
    if (id.startsWith(BTC_UI_IDS.TF_PREFIX)) {
      const tf = id.slice(BTC_UI_IDS.TF_PREFIX.length) as BtcTimeframe;
      this.timeframe = tf;
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.SCALE_TOGGLE) {
      this.scale = this.scale === 'LOG' ? 'LINEAR' : 'LOG';
      this.btcAudio.playUiClick('toggle');
      return;
    }
    if (id.startsWith(BTC_UI_IDS.OV_PREFIX)) {
      const key = id.slice(BTC_UI_IDS.OV_PREFIX.length) as keyof BtcChartOverlays;
      if (key in this.overlays) {
        this.overlays = { ...this.overlays, [key]: !this.overlays[key] };
        this.btcAudio.playUiClick('toggle');
      }
      return;
    }
    if (id.startsWith(BTC_UI_IDS.OSC_PREFIX)) {
      const mode = id.slice(BTC_UI_IDS.OSC_PREFIX.length) as BtcLowerOscillator;
      this.oscillator = mode;
      this.btcAudio.playUiClick('rotary');
      return;
    }

    // 5. Mempool & Confirmed Block Click Inspector
    if (
      id.startsWith(BTC_UI_IDS.BLOCK_PENDING_PREFIX) ||
      id.startsWith(BTC_UI_IDS.BLOCK_CONFIRMED_PREFIX)
    ) {
      this.selectedBlockId = id;
      this.btcAudio.playUiClick('confirm');
      if (this.activeStation === 'COMMAND') {
        this.activeStation = 'ONCHAIN';
        this.showToast('BLOCK LOCKED IN [3] ON-CHAIN INSPECTOR', 'cyan', 1.4);
      }
      return;
    }

    // 6. Station 2: DCA Backtester Steppers & Toggles
    if (id.startsWith(BTC_UI_IDS.DCA_HORIZON_PREFIX)) {
      const h = id.slice(BTC_UI_IDS.DCA_HORIZON_PREFIX.length) as DcaHorizon;
      this.dcaConfig = { ...this.dcaConfig, horizon: h };
      this.recomputeDca();
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.DCA_SELL_TOGGLE) {
      this.dcaConfig = {
        ...this.dcaConfig,
        enableDynamicSelling: !this.dcaConfig.enableDynamicSelling,
      };
      this.recomputeDca();
      this.btcAudio.playUiClick('toggle');
      return;
    }
    if (id === BTC_UI_IDS.DCA_BUY_DEC || id === BTC_UI_IDS.DCA_BUY_INC) {
      const delta = id === BTC_UI_IDS.DCA_BUY_INC ? 0.05 : -0.05;
      const next = Math.round(Math.max(0.15, Math.min(0.7, this.dcaConfig.buyMaxRisk + delta)) * 100) / 100;
      const sellMin = Math.max(this.dcaConfig.sellMinRisk, Math.min(0.95, Math.round((next + 0.1) * 100) / 100));
      this.dcaConfig = { ...this.dcaConfig, buyMaxRisk: next, sellMinRisk: sellMin };
      this.recomputeDca();
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.DCA_SELL_DEC || id === BTC_UI_IDS.DCA_SELL_INC) {
      const delta = id === BTC_UI_IDS.DCA_SELL_INC ? 0.05 : -0.05;
      const minAllowed = Math.max(0.55, Math.round((this.dcaConfig.buyMaxRisk + 0.1) * 100) / 100);
      const next = Math.round(Math.max(minAllowed, Math.min(0.95, this.dcaConfig.sellMinRisk + delta)) * 100) / 100;
      this.dcaConfig = { ...this.dcaConfig, sellMinRisk: next };
      this.recomputeDca();
      this.btcAudio.playUiClick('rotary');
      return;
    }

    // 7. Station 4: Sovereign Stack Projector Steppers
    if (id === BTC_UI_IDS.PROJ_STACK_DEC || id === BTC_UI_IDS.PROJ_STACK_INC) {
      const cur = this.projectorConfig.stackBtc;
      const step = cur >= 2 ? 0.5 : cur >= 0.5 ? 0.25 : 0.05;
      const next = Math.max(0, Math.round((cur + (id === BTC_UI_IDS.PROJ_STACK_INC ? step : -step)) * 100) / 100);
      this.projectorConfig = { ...this.projectorConfig, stackBtc: next };
      this.recomputeProjector();
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.PROJ_MO_DEC || id === BTC_UI_IDS.PROJ_MO_INC) {
      const delta = id === BTC_UI_IDS.PROJ_MO_INC ? 250 : -250;
      const next = Math.max(0, Math.min(25_000, this.projectorConfig.monthlyContributionUsd + delta));
      this.projectorConfig = { ...this.projectorConfig, monthlyContributionUsd: next };
      this.recomputeProjector();
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.PROJ_YR_DEC || id === BTC_UI_IDS.PROJ_YR_INC) {
      const delta = id === BTC_UI_IDS.PROJ_YR_INC ? 2 : -2;
      const next = Math.max(2, Math.min(24, this.projectorConfig.horizonYears + delta));
      this.projectorConfig = { ...this.projectorConfig, horizonYears: next };
      this.recomputeProjector();
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.PROJ_CAGR_DEC || id === BTC_UI_IDS.PROJ_CAGR_INC) {
      const delta = id === BTC_UI_IDS.PROJ_CAGR_INC ? 5 : -5;
      const next = Math.max(5, Math.min(60, this.projectorConfig.assumedBtcCagrPct + delta));
      this.projectorConfig = { ...this.projectorConfig, assumedBtcCagrPct: next };
      this.recomputeProjector();
      this.btcAudio.playUiClick('rotary');
      return;
    }

    // 8. Station 5: Cycle Pilot Simulator Controls
    if (id.startsWith(BTC_UI_IDS.SIM_SCENARIO_PREFIX)) {
      const scId = id.slice(BTC_UI_IDS.SIM_SCENARIO_PREFIX.length) as CycleSimScenarioId;
      this.cycleSim = createCycleSim(this.feedService.getState().history, scId);
      this.btcAudio.playUiClick('tab');
      this.showToast(`SCENARIO LOADED: ${scId}`, 'amber', 1.2);
      return;
    }
    if (id === BTC_UI_IDS.SIM_LAUNCH || id === BTC_UI_IDS.SIM_PAUSE) {
      this.toggleSimRunPause();
      return;
    }
    if (id === BTC_UI_IDS.SIM_RESET) {
      this.cycleSim = createCycleSim(
        this.feedService.getState().history,
        this.cycleSim.scenarioId
      );
      this.btcAudio.playUiClick('toggle');
      this.showToast('CYCLE PILOT RESET TO DAY 0', 'amber', 1.1);
      return;
    }
    if (id.startsWith(BTC_UI_IDS.SIM_ALLOC_PREFIX)) {
      const pct = Number(id.slice(BTC_UI_IDS.SIM_ALLOC_PREFIX.length)) as CycleSimAllocPct;
      if (ALLOC_STEPS.includes(pct)) {
        this.cycleSim = setCycleSimAllocation(this.cycleSim, pct);
        this.btcAudio.playSimTradeConfirm(pct);
      }
      return;
    }
    if (id.startsWith(BTC_UI_IDS.SIM_WARP_PREFIX)) {
      const sp = Number(id.slice(BTC_UI_IDS.SIM_WARP_PREFIX.length)) as CycleSimWarpSpeed;
      if (WARP_CYCLE.includes(sp)) {
        this.cycleSim = setCycleSimWarp(this.cycleSim, sp);
        this.btcAudio.playUiClick('rotary');
        this.showToast(`WARP SPEED: ${sp}X`, 'cyan', 1.0);
      }
    }
  }

  // ===========================================================================
  // MAIN FRAME UPDATE & RENDER LOOP
  // ===========================================================================

  public updateAndRender(
    dt: number,
    ctx: CanvasRenderingContext2D,
    totalTimeSec: number
  ): CrtShaderFrameParams {
    const clampedDt = Math.min(0.1, Math.max(0, dt));

    // Decay visual pulses & latches
    if (Math.abs(this.tickFlash) > 0.005) {
      this.tickFlash *= Math.exp(-clampedDt * 3.8);
    } else {
      this.tickFlash = 0;
    }

    if (this.blockPulseTimer > 0) {
      this.blockPulseTimer = Math.max(0, this.blockPulseTimer - clampedDt);
    }
    if (this.glitchIntensity > 0) {
      this.glitchIntensity = Math.max(0, this.glitchIntensity - clampedDt * 1.8);
    }
    if (this.confirmExitPending) {
      this.confirmExitTimer -= clampedDt;
      if (this.confirmExitTimer <= 0) {
        this.confirmExitPending = false;
        this.confirmExitTimer = 0;
      }
    }
    if (this.statusToast) {
      this.statusToast.timer -= clampedDt;
      if (this.statusToast.timer <= 0) {
        this.statusToast = null;
      }
    }

    const anyModal = this.isAnyModalOpen();
    this.host.setModalOpen(anyModal);

    // Step playable Cycle Pilot simulation when active on Station 5
    if (!anyModal && !this.backgroundPaused && this.activeStation === 'SIM' && this.cycleSim.phase === 'RUNNING') {
      const prevPhase = this.cycleSim.phase;
      this.cycleSim = stepCycleSim(this.cycleSim, clampedDt);
      if (prevPhase === 'RUNNING' && this.cycleSim.phase === 'DEBRIEF') {
        this.btcAudio.playSimDebriefFanfare(this.cycleSim.grade);
        this.showToast(
          `FLIGHT COMPLETE — GRADE ${this.cycleSim.grade} (ALPHA ${this.cycleSim.alphaVsHodlPct >= 0 ? '+' : ''}${this.cycleSim.alphaVsHodlPct.toFixed(1)}%)`,
          this.cycleSim.grade === 'S' || this.cycleSim.grade === 'A' ? 'green' : 'amber',
          3.4
        );
      }
    }

    const data = this.feedService.getState();

    // Update subtle cockpit hum & optional background music
    this.btcAudio.updateAmbience(clampedDt, !anyModal && !this.backgroundPaused, data.metrics.risk.score);
    this.host.music.setGameplayMusicActive(!anyModal && !this.backgroundPaused, 'bitcoin', {
      fadeInSec: 0.6,
      fadeOutSec: 0.6,
    });

    // Clear CRT void canvas
    ctx.fillStyle = '#030805';
    ctx.fillRect(0, 0, this.viewportWidth, this.viewportHeight);

    const toastAlpha = this.statusToast
      ? Math.min(1, this.statusToast.timer / Math.min(0.28, this.statusToast.duration))
      : 0;

    // Render complete 5-station cockpit UI + Top Chrome Bar + Controls Strip + Modals
    this.panels.render(ctx, {
      width: this.viewportWidth,
      height: this.viewportHeight,
      timeSec: totalTimeSec,
      data,
      activeStation: this.activeStation,
      timeframe: this.timeframe,
      scale: this.scale,
      overlays: this.overlays,
      oscillator: this.oscillator,
      selectedBlockId: this.selectedBlockId,
      dcaConfig: this.dcaConfig,
      dcaResult: this.dcaResult,
      projectorConfig: this.projectorConfig,
      projectorResult: this.projectorResult,
      cycleSim: this.cycleSim,
      tickFlash: this.tickFlash,
      cursor: this.cursor,
      hoveredButtonId: this.hoveredButtonId,
      audioMuted: this.host.isMuted(),
      musicEnabled: this.host.isMusicEnabled(),
      masterVolume: this.host.getMasterVolume(),
      crtPreset: this.host.getCrtPreset(),
      phosphorTheme: this.host.getPhosphorTheme(),
      isFullscreen: this.host.getViewport().isFullscreen,
      confirmExitPending: this.confirmExitPending,
      osdMenuOpen: this.osdMenuOpen,
      controlsOpen: this.controlsOpen,
      statusToast: this.statusToast
        ? { text: this.statusToast.text, tone: this.statusToast.tone, alpha: toastAlpha }
        : null,
    });

    // Subtle radial phosphor pulse shockwave on new mined Bitcoin block!
    const shockwaves: CrtShockwaveUniform[] = [];
    if (this.blockPulseTimer > 0) {
      const p = 1 - this.blockPulseTimer / 1.65;
      shockwaves.push({
        uvX: 0.5,
        uvY: 0.88,
        radius: 0.1 + p * 0.85,
        intensity: 0.24 * Math.pow(1 - p, 1.4),
      });
    }

    const blockOverdrive = this.blockPulseTimer > 0 ? Math.min(0.32, this.blockPulseTimer * 0.22) : 0;

    return {
      interference: 0.01 + (this.blockPulseTimer > 0 ? 0.04 : 0),
      glitch: this.glitchIntensity,
      overdrive: blockOverdrive,
      tubeTurnOn: 0,
      shockwaves,
      modalActive: anyModal,
      chromaScale: anyModal ? 0.06 : 0.16,
    };
  }
}
