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
import { getPanelsForTab, type BtcIntelPanelId } from './BtcBeginnerIntel';
import { BtcFeedService } from './BtcFeedService';
import { BTC_UI_IDS, BtcPanelsRenderer, type BtcIntelModalView } from './BtcPanelsRenderer';
import {
  BTC_STATIONS,
  DEFAULT_CHART_OVERLAYS,
  type BtcChartOverlays,
  type BtcChartScale,
  type BtcLowerOscillator,
  type BtcStationId,
  type BtcTimeframe,
} from './types';

const TIMEFRAME_ORDER: readonly BtcTimeframe[] = ['30D', '90D', '1Y', '4Y', 'ALL'];
const ONCHAIN_TIMEFRAME_ORDER: readonly BtcTimeframe[] = ['90D', '1Y', '4Y'];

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

  // Cockpit view state (5 Institutional Analytical Stations)
  private activeStation: BtcStationId = 'COMMAND';
  private timeframe: BtcTimeframe = '4Y';
  private onchainTimeframe: BtcTimeframe = '1Y';
  private scale: BtcChartScale = 'LOG';
  private overlays: BtcChartOverlays = { ...DEFAULT_CHART_OVERLAYS };
  private oscillator: BtcLowerOscillator = 'RISK';

  // Pointer & UI interaction state
  private cursor: { x: number; y: number } | null = null;
  private hoveredButtonId: string | null = null;
  private osdMenuOpen = false;
  private controlsOpen = false;
  private intelModalView: BtcIntelModalView | null = null;

  // Live visual juice timers
  private tickFlash = 0; // -1..+1 decaying pulse on live trade
  private blockPulseTimer = 0; // glows + subtle shockwave when a new Bitcoin block is mined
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
      onRegimeAlert: (flag) => {
        if (!flag.active) return;
        const sev = flag.severity === 'NEUTRAL' ? 'CAUTION' : flag.severity;
        this.btcAudio.playRegimeAlert(sev);
        this.showToast(
          `REGIME TRIGGER: ${flag.label} (${flag.valueText})`,
          flag.severity === 'BEARISH'
            ? 'red'
            : flag.severity === 'BULLISH'
              ? 'green'
              : 'amber',
          3.0
        );
      },
    });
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
    this.intelModalView = null;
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
    this.intelModalView = null;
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
  // UI HELPERS & NAVIGATION
  // ===========================================================================

  private isAnyModalOpen(): boolean {
    return this.osdMenuOpen || this.controlsOpen || this.intelModalView !== null;
  }

  private openIntelModal(view: BtcIntelModalView): void {
    this.osdMenuOpen = false;
    this.controlsOpen = false;
    this.intelModalView = view;
    this.btcAudio.playUiClick('tab');
  }

  private stepIntelModal(delta: -1 | 1): void {
    if (this.intelModalView === null) return;
    const panels = getPanelsForTab(this.activeStation);
    const order: BtcIntelModalView[] = ['STORY', ...panels.map((p) => p.id)];
    const cur = Math.max(0, order.indexOf(this.intelModalView));
    const next = (cur + delta + order.length) % order.length;
    this.intelModalView = order[next];
    this.btcAudio.playUiClick('rotary');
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

  private exitToHub(): void {
    this.host.exitToMuthurOs('EXITED BITCOIN ORACLE // TELEMETRY STREAMS CLOSED.');
  }

  private switchStation(station: BtcStationId): void {
    if (this.activeStation === station) return;
    this.activeStation = station;
    if (this.intelModalView !== null) {
      this.intelModalView = 'STORY';
    }
    // Align default oscillator gracefully when entering Tab 2 vs Tab 3
    if (station === 'ONCHAIN' && this.oscillator !== 'MVRV' && this.oscillator !== 'STH_SOPR') {
      this.oscillator = 'STH_SOPR';
    } else if (station === 'RISK' && (this.oscillator === 'MVRV' || this.oscillator === 'STH_SOPR')) {
      this.oscillator = 'RISK';
    }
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
      },
      onRestart: () => {
        this.osdMenuOpen = false;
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
        this.exitToHub();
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
        // Clicking outside the Analyst Briefing modal cleanly dismisses it
        if (this.intelModalView !== null && !this.panels.isInsideIntelModal(cx, cy)) {
          this.intelModalView = null;
          this.btcAudio.playUiClick('toggle');
        }
      },
      { signal }
    );

    // Smooth mouse-wheel timeframe zoom on price-scope tabs
    window.addEventListener(
      'wheel',
      (e) => {
        if (
          this.isAnyModalOpen() ||
          (this.activeStation !== 'COMMAND' &&
            this.activeStation !== 'RISK' &&
            this.activeStation !== 'ONCHAIN') ||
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
        const dir = e.deltaY > 0 ? 1 : -1;
        if (this.activeStation === 'ONCHAIN') {
          const curIdx = ONCHAIN_TIMEFRAME_ORDER.indexOf(this.onchainTimeframe);
          const nextIdx = Math.max(0, Math.min(ONCHAIN_TIMEFRAME_ORDER.length - 1, curIdx + dir));
          if (nextIdx !== curIdx) {
            this.onchainTimeframe = ONCHAIN_TIMEFRAME_ORDER[nextIdx];
            this.btcAudio.playUiClick('rotary');
            this.showToast(`ON-CHAIN SCOPE: ${this.onchainTimeframe}`, 'cyan', 1.0);
          }
        } else {
          const curIdx = TIMEFRAME_ORDER.indexOf(this.timeframe);
          const nextIdx = Math.max(0, Math.min(TIMEFRAME_ORDER.length - 1, curIdx + dir));
          if (nextIdx !== curIdx) {
            this.timeframe = TIMEFRAME_ORDER[nextIdx];
            this.btcAudio.playUiClick('rotary');
            this.showToast(`CHART TIMEFRAME: ${this.timeframe}`, 'cyan', 1.0);
          }
        }
      },
      { signal, passive: false }
    );

    window.addEventListener(
      'keydown',
      (e) => {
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

        // Guide / Methodology Modal open
        if (this.controlsOpen) {
          if (e.code === 'Escape' || e.code === 'KeyH' || e.key === '?') {
            e.preventDefault();
            this.controlsOpen = false;
            this.btcAudio.playUiClick('toggle');
          }
          return;
        }

        // Analyst Briefing Modal open
        if (this.intelModalView !== null) {
          if (e.code === 'Escape' || (e.code === 'KeyI' && !e.repeat)) {
            e.preventDefault();
            this.intelModalView = null;
            this.btcAudio.playUiClick('toggle');
            return;
          }
          if (e.code === 'ArrowRight' || e.code === 'KeyD') {
            e.preventDefault();
            this.stepIntelModal(1);
            return;
          }
          if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
            e.preventDefault();
            this.stepIntelModal(-1);
            return;
          }
          return;
        }

        // [I] opens MU-TH-UR Plain-English Tab Story Briefing
        if (e.code === 'KeyI' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          this.openIntelModal('STORY');
          return;
        }

        // [H] or [?] opens Institutional Methodology Guide
        if ((e.code === 'KeyH' || e.key === '?') && !e.repeat) {
          e.preventDefault();
          this.controlsOpen = true;
          this.btcAudio.playUiClick('tab');
          return;
        }

        // [ESC] opens System Menu
        if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          this.osdMenuOpen = true;
          this.btcAudio.playUiClick('tab');
          return;
        }

        if (e.ctrlKey || e.metaKey || e.altKey) return;

        // [1]-[5] Switch Institutional Cockpit Stations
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
            Digit5: 'CROSS_ASSET',
            Numpad5: 'CROSS_ASSET',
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
          if (this.activeStation === 'ONCHAIN') {
            const idx = ONCHAIN_TIMEFRAME_ORDER.indexOf(this.onchainTimeframe);
            this.onchainTimeframe = ONCHAIN_TIMEFRAME_ORDER[(idx + 1) % ONCHAIN_TIMEFRAME_ORDER.length];
            this.btcAudio.playUiClick('rotary');
            this.showToast(`ON-CHAIN SCOPE: ${this.onchainTimeframe}`, 'cyan', 1.1);
          } else {
            const idx = TIMEFRAME_ORDER.indexOf(this.timeframe);
            this.timeframe = TIMEFRAME_ORDER[(idx + 1) % TIMEFRAME_ORDER.length];
            this.btcAudio.playUiClick('rotary');
            this.showToast(`CHART TIMEFRAME: ${this.timeframe}`, 'cyan', 1.1);
          }
          return;
        }

        // [R] Force Refresh Live Feeds
        if (e.code === 'KeyR' && !e.repeat) {
          this.feedService.refreshAll();
          this.btcAudio.playUiClick('confirm');
          this.showToast('SYNCING ALL LIVE INSTITUTIONAL FEEDS...', 'cyan', 1.8);
        }
      },
      { signal }
    );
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
      this.exitToHub();
      return;
    }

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
      this.intelModalView = null;
      this.controlsOpen = !this.controlsOpen;
      this.btcAudio.playUiClick('tab');
      return;
    }
    if (id === TOP_CHROME_IDS.MENU) {
      this.controlsOpen = false;
      this.intelModalView = null;
      this.osdMenuOpen = !this.osdMenuOpen;
      this.btcAudio.playUiClick('tab');
      return;
    }
    if (id === CONTROLS_CARD_IDS.CLOSE) {
      this.controlsOpen = false;
      this.btcAudio.playUiClick('toggle');
      return;
    }

    // 2B. MU-TH-UR Analyst Briefing Modal Controls ([I] EXPLAIN, [?] Panel Badges, Modal Nav)
    if (id === BTC_UI_IDS.EXPLAIN_TAB) {
      if (this.intelModalView !== null) {
        this.intelModalView = null;
        this.btcAudio.playUiClick('toggle');
      } else {
        this.openIntelModal('STORY');
      }
      return;
    }
    if (id.startsWith(BTC_UI_IDS.HELP_PREFIX)) {
      const panelId = id.slice(BTC_UI_IDS.HELP_PREFIX.length) as BtcIntelPanelId;
      this.openIntelModal(panelId);
      return;
    }
    if (id === BTC_UI_IDS.INTEL_STORY) {
      this.intelModalView = 'STORY';
      this.btcAudio.playUiClick('tab');
      return;
    }
    if (id.startsWith(BTC_UI_IDS.INTEL_SELECT_PREFIX)) {
      const panelId = id.slice(BTC_UI_IDS.INTEL_SELECT_PREFIX.length) as BtcIntelPanelId;
      this.intelModalView = panelId;
      this.btcAudio.playUiClick('rotary');
      return;
    }
    if (id === BTC_UI_IDS.INTEL_PREV) {
      this.stepIntelModal(-1);
      return;
    }
    if (id === BTC_UI_IDS.INTEL_NEXT) {
      this.stepIntelModal(1);
      return;
    }
    if (id === BTC_UI_IDS.INTEL_CLOSE) {
      this.intelModalView = null;
      this.btcAudio.playUiClick('toggle');
      return;
    }

    // 3. Station Tabs, Pillar Card Jump Links & Manual Sync
    if (id.startsWith(BTC_UI_IDS.TAB_PREFIX)) {
      const st = id.slice(BTC_UI_IDS.TAB_PREFIX.length) as BtcStationId;
      this.switchStation(st);
      return;
    }
    if (id.startsWith(BTC_UI_IDS.PILLAR_CARD_PREFIX)) {
      const targetTab = id.slice(BTC_UI_IDS.PILLAR_CARD_PREFIX.length) as BtcStationId;
      this.switchStation(targetTab);
      return;
    }
    if (id === BTC_UI_IDS.REFRESH_FEEDS) {
      this.feedService.refreshAll();
      this.btcAudio.playUiClick('confirm');
      this.showToast('SYNCING LIVE INSTITUTIONAL TELEMETRY...', 'cyan', 1.6);
      return;
    }

    // 4. Chart Controls (Timeframe, Scale, Overlays, Oscillator)
    if (id.startsWith(BTC_UI_IDS.TF_PREFIX)) {
      const tf = id.slice(BTC_UI_IDS.TF_PREFIX.length) as BtcTimeframe;
      if (this.activeStation === 'ONCHAIN') {
        this.onchainTimeframe = tf;
      } else {
        this.timeframe = tf;
      }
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

    // Decay visual pulses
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
    if (this.statusToast) {
      this.statusToast.timer -= clampedDt;
      if (this.statusToast.timer <= 0) {
        this.statusToast = null;
      }
    }

    const anyModal = this.isAnyModalOpen();
    this.host.setModalOpen(anyModal);

    const data = this.feedService.getState();

    // Update subtle cockpit hum & optional background music
    this.btcAudio.updateAmbience(
      clampedDt,
      !anyModal && !this.backgroundPaused,
      data.metrics.risk.score
    );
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

    // Render complete 5-tab institutional cockpit UI + Top Chrome Bar + Controls Strip + Modals
    this.panels.render(ctx, {
      width: this.viewportWidth,
      height: this.viewportHeight,
      timeSec: totalTimeSec,
      data,
      activeStation: this.activeStation,
      timeframe: this.timeframe,
      onchainTimeframe: this.onchainTimeframe,
      scale: this.scale,
      overlays: this.overlays,
      oscillator: this.oscillator,
      tickFlash: this.tickFlash,
      cursor: this.cursor,
      hoveredButtonId: this.hoveredButtonId,
      audioMuted: this.host.isMuted(),
      musicEnabled: this.host.isMusicEnabled(),
      masterVolume: this.host.getMasterVolume(),
      crtPreset: this.host.getCrtPreset(),
      phosphorTheme: this.host.getPhosphorTheme(),
      isFullscreen: this.host.getViewport().isFullscreen,
      osdMenuOpen: this.osdMenuOpen,
      controlsOpen: this.controlsOpen,
      intelModalView: this.intelModalView,
      statusToast: this.statusToast
        ? { text: this.statusToast.text, tone: this.statusToast.tone, alpha: toastAlpha }
        : null,
    });

    // Subtle radial phosphor pulse shockwave on new mined Bitcoin block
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

    const blockOverdrive =
      this.blockPulseTimer > 0 ? Math.min(0.32, this.blockPulseTimer * 0.22) : 0;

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
