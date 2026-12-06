import type { AudioEngine } from '../../audio/AudioEngine';
import type { CycleSimGrade, RiskZoneLabel } from './types';

export type BtcUiClickKind = 'rotary' | 'toggle' | 'tab' | 'confirm';

/**
 * Procedural 1979 Nostromo / MU-TH-UR 6000 Telemetry Soundscape for Slot 06 ("BITCOIN ORACLE").
 *
 * - Shares `host.audio` (`AudioEngine`) unlocked `AudioContext` and `masterGain` (respecting mute & master volume).
 * - Synthesizes subtle rate-limited Geiger/sonar trade ticks, resonant relay chimes on newly mined blocks,
 *   tactile Bakelite rotary/toggle UI clicks, annunciator chimes on risk zone changes, and an optional
 *   ultra-low-level CRT/cockpit transformer hum.
 * - 100% safe when AudioContext is locked, suspended, or muted; cleans up every node & listener on unmount().
 */
export class BtcAudio {
  private readonly hostAudio: AudioEngine;
  private ctx: AudioContext | null = null;
  private busOutput: GainNode | null = null;
  private sfxInput: GainNode | null = null;

  // Optional low-level 1979 Nostromo cockpit hum bed
  private humOscA: OscillatorNode | null = null;
  private humOscB: OscillatorNode | null = null;
  private humFilter: BiquadFilterNode | null = null;
  private humGain: GainNode | null = null;
  private humNodes: AudioNode[] = [];
  private humEnabled = true;
  private curHumGain = 0;

  // Shared short white/pink noise buffer for mechanical switch transients
  private noiseBuffer: AudioBuffer | null = null;

  // Tracked transient sources for clean stop on silenceAll()/unmount()
  private activeSources = new Set<AudioScheduledSourceNode>();

  // Rate-limiting timestamps (ms)
  private lastTradeTickMs = 0;
  private lastUiClickMs = 0;
  private lastBlockChimeMs = 0;
  private lastRiskAlertMs = 0;
  private lastSimTradeMs = 0;

  private mounted = false;
  private unsubscribeUnlock: (() => void) | null = null;

  constructor(hostAudio: AudioEngine) {
    this.hostAudio = hostAudio;
  }

  public mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    this.unsubscribeUnlock = this.hostAudio.onUnlock(() => {
      if (this.mounted) {
        this.ensureGraph();
      }
    });
    this.ensureGraph();
  }

  public unmount(): void {
    this.mounted = false;
    if (this.unsubscribeUnlock) {
      this.unsubscribeUnlock();
      this.unsubscribeUnlock = null;
    }
    this.silenceAll();
    this.teardownGraph();
  }

  public setHumEnabled(enabled: boolean): void {
    this.humEnabled = Boolean(enabled);
    if (!this.humEnabled && this.humGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.humGain.gain.cancelScheduledValues(now);
        this.humGain.gain.setTargetAtTime(0, now, 0.08);
        this.curHumGain = 0;
      } catch {
        // Ignore Web Audio state errors
      }
    }
  }

  public isHumEnabled(): boolean {
    return this.humEnabled;
  }

  /**
   * Smoothly updates the ultra-subtle 1979 cockpit transformer hum level.
   * Call once per animation frame from BtcOracleCartridge.updateAndRender().
   */
  public updateAmbience(dt: number, active: boolean, riskScore = 0.5): void {
    if (!this.mounted) return;
    if (!this.ensureGraph() || !this.ctx || !this.humGain || !this.humFilter) return;

    const muted = this.hostAudio.isMuted() || !active || !this.humEnabled;
    const clampedRisk = Number.isFinite(riskScore) ? Math.max(0, Math.min(1, riskScore)) : 0.5;
    const targetGain = muted ? 0 : 0.011 + clampedRisk * 0.004;
    const alpha = 1 - Math.exp(-Math.max(0.001, Math.min(0.2, dt)) * 4.5);
    this.curHumGain += (targetGain - this.curHumGain) * alpha;

    const now = this.ctx.currentTime;
    try {
      this.humGain.gain.setValueAtTime(this.curHumGain, now);
      this.humFilter.frequency.setValueAtTime(118 + clampedRisk * 42, now);
    } catch {
      // Ignore Web Audio scheduling errors
    }
  }

  /**
   * Subtle sonar / Geiger telemetry tick on live WebSocket price ticks.
   * Aggressively rate-limited (~220ms) and soft so streaming trades feel tactile, never fatiguing.
   */
  public playTradeTick(dir: -1 | 0 | 1, sizeBtc = 0.05): void {
    if (!this.mounted || this.hostAudio.isMuted()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastTradeTickMs < 220) return;
    if (!this.ensureGraph() || !this.ctx || !this.sfxInput) return;

    this.lastTradeTickMs = nowMs;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const safeSize = Number.isFinite(sizeBtc) ? Math.max(0, sizeBtc) : 0.05;
    const whaleBoost = Math.min(1, Math.log10(1 + safeSize * 20) * 0.55);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = dir > 0 ? 1240 : dir < 0 ? 840 : 1020;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * (dir >= 0 ? 1.04 : 0.94), now + 0.024);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(baseFreq, now);
    bp.Q.value = 3.6;

    const gain = ctx.createGain();
    const peak = 0.016 + whaleBoost * 0.014;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxInput);

    this.trackSource(osc);
    osc.start(now);
    osc.stop(now + 0.036);
  }

  /**
   * Resonant 1979 MU-TH-UR relay clack + dual-harmonic phosphor bell chime when a new Bitcoin block is mined.
   */
  public playNewBlockChime(): void {
    if (!this.mounted || this.hostAudio.isMuted()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBlockChimeMs < 3000) return;
    if (!this.ensureGraph() || !this.ctx || !this.sfxInput) return;

    this.lastBlockChimeMs = nowMs;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Electromechanical airlock/relay clack
    this.scheduleMechanicalTransient(now, 1180, 260, 0.085, 0.016);

    // 2. Two-note resonant phosphor telemetry chime (C5 -> G5, warm lowpassed triangle + sine harmonic)
    const notes: ReadonlyArray<readonly [number, number, number, number]> = [
      [0.018, 523.25, 0.095, 0.42],
      [0.145, 783.99, 0.085, 0.56],
      [0.145, 1567.98, 0.026, 0.34],
    ];

    for (const [offset, freq, amp, dur] of notes) {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      osc.type = freq > 1000 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t0);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(2800, freq * 2.4), t0);
      lp.frequency.exponentialRampToValueAtTime(freq * 1.15, t0 + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(amp, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxInput);

      this.trackSource(osc);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
  }

  /**
   * Tactile 1979 Nostromo Bakelite rotary switch / pushbutton detent click for UI interactions.
   */
  public playUiClick(kind: BtcUiClickKind = 'rotary'): void {
    if (!this.mounted || this.hostAudio.isMuted()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastUiClickMs < 45) return;
    if (!this.ensureGraph() || !this.ctx || !this.sfxInput) return;

    this.lastUiClickMs = nowMs;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    switch (kind) {
      case 'toggle':
        this.scheduleMechanicalTransient(now, 1650, 340, 0.075, 0.014);
        break;
      case 'tab':
        this.scheduleMechanicalTransient(now, 1320, 290, 0.09, 0.018);
        this.scheduleBlip(now + 0.014, 740, 880, 0.032, 0.042);
        break;
      case 'confirm':
        this.scheduleMechanicalTransient(now, 1480, 320, 0.085, 0.016);
        this.scheduleBlip(now + 0.012, 660, 990, 0.042, 0.075);
        break;
      case 'rotary':
      default:
        this.scheduleMechanicalTransient(now, 1420, 260, 0.068, 0.012);
        break;
    }
  }

  /**
   * Annunciator chime when Cowen composite risk crosses a zone threshold.
   */
  public playRiskZoneAlert(zone: RiskZoneLabel): void {
    if (!this.mounted || this.hostAudio.isMuted()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastRiskAlertMs < 2500) return;
    if (!this.ensureGraph() || !this.ctx || !this.sfxInput) return;

    this.lastRiskAlertMs = nowMs;
    const now = this.ctx.currentTime;

    const isHighRisk = zone === 'EUPHORIA' || zone === 'BUBBLE';
    const isValueZone = zone === 'DEEP VALUE' || zone === 'ACCUMULATE';

    if (isHighRisk) {
      // Urgent Nostromo caution dual-pulse
      this.scheduleBlip(now, 620, 620, 0.06, 0.11);
      this.scheduleBlip(now + 0.14, 490, 490, 0.06, 0.14);
    } else if (isValueZone) {
      // Calm ascending phosphor confirmation
      this.scheduleBlip(now, 440, 440, 0.05, 0.12);
      this.scheduleBlip(now + 0.12, 659.25, 659.25, 0.05, 0.16);
    } else {
      // Neutral single annunciator pulse
      this.scheduleBlip(now, 520, 520, 0.045, 0.12);
    }
  }

  /**
   * Tactile allocation switch click + thruster pitch confirmation for Cycle Pilot simulator.
   */
  public playSimTradeConfirm(allocPct: number): void {
    if (!this.mounted || this.hostAudio.isMuted()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastSimTradeMs < 65) return;
    if (!this.ensureGraph() || !this.ctx || !this.sfxInput) return;

    this.lastSimTradeMs = nowMs;
    const now = this.ctx.currentTime;
    const norm = Math.max(0, Math.min(1, allocPct / 100));
    const freq = 420 + norm * 480;

    this.scheduleMechanicalTransient(now, 1520, 310, 0.08, 0.015);
    this.scheduleBlip(now + 0.012, freq, freq * 1.08, 0.044, 0.065);
  }

  /**
   * Mission debrief telemetry cadence when a Cycle Pilot simulation completes.
   */
  public playSimDebriefFanfare(grade: CycleSimGrade): void {
    if (!this.mounted || this.hostAudio.isMuted()) return;
    if (!this.ensureGraph() || !this.ctx || !this.sfxInput) return;

    const now = this.ctx.currentTime;
    if (grade === 'S' || grade === 'A') {
      this.scheduleBlip(now, 523.25, 523.25, 0.065, 0.12);
      this.scheduleBlip(now + 0.11, 659.25, 659.25, 0.065, 0.12);
      this.scheduleBlip(now + 0.22, 783.99, 783.99, 0.07, 0.24);
    } else if (grade === 'B' || grade === 'C') {
      this.scheduleBlip(now, 440, 440, 0.055, 0.12);
      this.scheduleBlip(now + 0.13, 554.37, 554.37, 0.055, 0.18);
    } else {
      this.scheduleBlip(now, 370, 330, 0.06, 0.16);
      this.scheduleBlip(now + 0.18, 293.66, 260, 0.06, 0.22);
    }
  }

  public silenceAll(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeSources.clear();

    if (this.humGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.humGain.gain.cancelScheduledValues(now);
        this.humGain.gain.setValueAtTime(0, now);
      } catch {
        // Ignore
      }
    }
    this.curHumGain = 0;
  }

  // ===========================================================================
  // INTERNAL WEB AUDIO GRAPH & HELPERS
  // ===========================================================================

  private ensureGraph(): boolean {
    const hostCtx = this.hostAudio.getAudioContext();
    const masterNode = this.hostAudio.getMasterOutputNode();
    if (!hostCtx || !masterNode) return false;

    if (this.ctx !== hostCtx) {
      this.teardownGraph();
      this.ctx = hostCtx;
    }

    if (this.busOutput && this.sfxInput) {
      return hostCtx.state === 'running';
    }

    try {
      const ctx = hostCtx;
      this.busOutput = ctx.createGain();
      this.busOutput.gain.value = 0.85;
      this.busOutput.connect(masterNode);

      this.sfxInput = ctx.createGain();
      this.sfxInput.gain.value = 1.0;
      this.sfxInput.connect(this.busOutput);

      // Build short deterministic white-noise buffer for mechanical switch clicks
      const sampleCount = Math.floor(ctx.sampleRate * 0.25);
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let seed = 0x51a7c3d1;
      for (let i = 0; i < sampleCount; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        ch[i] = (seed / 0xffffffff) * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Ultra-subtle Nostromo CRT / telemetry rack hum (60 Hz + soft 120 Hz harmonic)
      this.humFilter = ctx.createBiquadFilter();
      this.humFilter.type = 'lowpass';
      this.humFilter.frequency.value = 135;
      this.humFilter.Q.value = 0.8;

      this.humGain = ctx.createGain();
      this.humGain.gain.value = 0;

      this.humOscA = ctx.createOscillator();
      this.humOscA.type = 'sine';
      this.humOscA.frequency.value = 60;

      this.humOscB = ctx.createOscillator();
      this.humOscB.type = 'triangle';
      this.humOscB.frequency.value = 120.4;

      const humOscBGain = ctx.createGain();
      humOscBGain.gain.value = 0.24;

      this.humOscA.connect(this.humFilter);
      this.humOscB.connect(humOscBGain);
      humOscBGain.connect(this.humFilter);
      this.humFilter.connect(this.humGain);
      this.humGain.connect(this.busOutput);

      this.humOscA.start();
      this.humOscB.start();

      this.humNodes = [this.humOscA, this.humOscB, humOscBGain, this.humFilter, this.humGain];
      return ctx.state === 'running';
    } catch {
      return false;
    }
  }

  private teardownGraph(): void {
    try {
      this.humOscA?.stop();
    } catch {
      // Ignore
    }
    try {
      this.humOscB?.stop();
    } catch {
      // Ignore
    }
    for (const node of this.humNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.humNodes = [];
    this.humOscA = null;
    this.humOscB = null;
    this.humFilter = null;
    this.humGain = null;

    try {
      this.sfxInput?.disconnect();
    } catch {
      // Ignore
    }
    try {
      this.busOutput?.disconnect();
    } catch {
      // Ignore
    }
    this.sfxInput = null;
    this.busOutput = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }

  private trackSource(src: AudioScheduledSourceNode): void {
    this.activeSources.add(src);
    src.addEventListener('ended', () => {
      this.activeSources.delete(src);
    });
  }

  private scheduleMechanicalTransient(
    startTime: number,
    noiseFreq: number,
    bodyFreq: number,
    amp: number,
    durSec: number
  ): void {
    if (!this.ctx || !this.sfxInput) return;
    const ctx = this.ctx;

    // Chassis thock body
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(bodyFreq, startTime);
    body.frequency.exponentialRampToValueAtTime(Math.max(70, bodyFreq * 0.42), startTime + durSec);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, startTime);
    bodyGain.gain.linearRampToValueAtTime(amp * 0.65, startTime + 0.002);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + durSec + 0.008);

    body.connect(bodyGain);
    bodyGain.connect(this.sfxInput);
    this.trackSource(body);
    body.start(startTime);
    body.stop(startTime + durSec + 0.015);

    // Filtered click transient
    if (this.noiseBuffer) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(noiseFreq, startTime);
      bp.Q.value = 1.9;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, startTime);
      nGain.gain.linearRampToValueAtTime(amp, startTime + 0.0015);
      nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + durSec);

      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.sfxInput);
      this.trackSource(nSrc);
      nSrc.start(startTime, Math.random() * 0.15, durSec + 0.01);
    }
  }

  private scheduleBlip(
    startTime: number,
    startFreq: number,
    endFreq: number,
    amp: number,
    durSec: number
  ): void {
    if (!this.ctx || !this.sfxInput) return;
    const ctx = this.ctx;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + durSec);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(2600, Math.max(startFreq, endFreq) * 2.2), startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(amp, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durSec);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfxInput);
    this.trackSource(osc);
    osc.start(startTime);
    osc.stop(startTime + durSec + 0.015);
  }
}
