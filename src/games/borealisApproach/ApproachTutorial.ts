import type { Vec2 } from '../../types';
import type { ApproachSimulation } from './ApproachSimulation';
import {
  AIRCRAFT_PROFILES,
  AIRFIELD_GEOMETRY,
  getHoldingFixById,
  getRunwayFafNm,
  getRunwayHoldShortNm,
  getRunwayThresholdNm,
  sampleHoldingRacetrackNm,
  type ApproachAircraft,
  type ApproachTrainingIncident,
  type ApproachTutorialInstrumentSpotlight,
  type ApproachTutorialOverlayState,
  type VectorPreviewResult,
} from './types';

const DRILL_COMPLETED_STORAGE_KEY = 'muthur_approach_drill_done_v1';
/** Count of actual interactive hands-on drills (stepIndex 0..7). Graduation is separate (stepIndex === 8). */
export const TOTAL_DRILL_STEPS = 8;
const GRADUATION_LOCKOUT_SEC = 0.8;
const EXIT_LIVE_CONFIRM_SEC = 3.5;

// Verified safe spawn coordinates (ALL y <= 7.0 NM & |x| <= 11.2 NM so ZERO craft/rings hide behind
// the top directive card or clip horizontally at 1024×768, 1280×720, and 1440×900!)

// Drill 1/8: Basic Vectoring & VTOL Pad α
const D1_VIPER_POS: Vec2 = { x: -4.2, y: 6.2 };
const D1_VIPER_HDG = 112;

// Drill 2/8: Heavy ILS Localizer & Go-Around
const D2_ATLAS_POS: Vec2 = { x: 11.2, y: 2.0 };
const D2_ATLAS_HDG = 248;
const D2_TARGET_ILS: Vec2 = { x: 7.6, y: 0.0 };

// Drill 3/8: Salvage Cradle & Speed Control
const D3_TUG_POS: Vec2 = { x: 7.8, y: 3.6 };
const D3_TUG_HDG = 240;
const D3_ATLAS_POS: Vec2 = { x: 9.2, y: 0.0 };
const D3_CRADLE_CROSSING: Vec2 = { x: 3.6, y: 0.0 };

// Drill 4/8: Stacked Holds (RMB/[W]) & Protected Safe Exit
const D4_HAWK_POS: Vec2 = { x: 10.2, y: 4.4 };
const D4_HAWK_HDG = 345;
const D4_EXIT_TARGET: Vec2 = { x: 11.2, y: 1.6 };

// Drill 5/8: Hazards — Red R-118, Violet Ion Static & Uncontrollable Primary Bogey
const D5_STORM_POS: Vec2 = { x: 8.6, y: 0.2 };
const D5_ATLAS_POS: Vec2 = { x: 10.8, y: 0.0 };
const D5_VIPER_POS: Vec2 = { x: -4.6, y: -4.8 };
const D5_VIPER_HDG = 30;
const D5_BOGEY_POS: Vec2 = { x: -3.2, y: 4.8 };
const D5_BOGEY_HDG = 175;

// Drill 6/8: Departures [D] & +300 Gap Launch
const D6_ATLAS_SHORT_FINAL: Vec2 = { x: 4.4, y: 0.0 };

// Drill 7/8: Emergencies — MEDEVAC Express (+800×) & MAYDAY BINGO (3×)
const D7_MEDEVAC_POS: Vec2 = { x: -9.5, y: 2.2 };
const D7_MEDEVAC_HDG = 95;
const D7_MAYDAY_POS: Vec2 = { x: 4.2, y: -7.8 };
const D7_MAYDAY_HDG = 340;

// Drill 8/8: Crosswind RWY 36/18 & Live ATIS Wind Flip (27 → 09)
// Spawned W-NW well clear of R-118 & RWY 09's ring -> clean ~31-34° Textbook ILS drag onto RWY 09!
const D8_ATLAS_POS: Vec2 = { x: -10.8, y: 2.2 };
const D8_ATLAS_HDG = 102;
const D8_RWY09_ILS_TARGET: Vec2 = { x: -7.2, y: 0.0 };
const D8_RWY36_ILS_TARGET: Vec2 = { x: -5.0, y: -7.2 };

function readCompletedFlag(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(DRILL_COMPLETED_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore storage access errors in private/restricted contexts
  }
  return false;
}

function writeCompletedFlag(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DRILL_COMPLETED_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage access errors in private/restricted contexts
  }
}

function resetCraftToPose(
  craft: ApproachAircraft,
  pos: Vec2,
  headingDeg: number,
  fuelSec = 180
): void {
  craft.x = pos.x;
  craft.y = pos.y;
  craft.headingDeg = headingDeg;
  craft.targetHeadingDeg = headingDeg;
  craft.state = 'APPROACH';
  craft.waypoints = [];
  craft.trail = [{ x: pos.x, y: pos.y }];
  craft.lockedTarget = null;
  craft.assignedHoldFix = null;
  craft.holdAltitudeSlot = null;
  craft.exitingHoldFix = null;
  craft.exitingHoldSlot = null;
  craft.holdTrackArcNm = null;
  craft.holdEntrySector = null;
  craft.holdEntryPath = [];
  craft.holdEntryDistNm = 0;
  craft.holdEntryLockArcNm = null;
  craft.holdEntryFadeTimer = 0;
  craft.goAroundTimer = 0;
  craft.inRestrictedZone = false;
  craft.restrictedExposureSec = 0;
  craft.inConflict = false;
  craft.landingProgress = 0;
  craft.fuelSec = Math.max(craft.fuelSec, Math.min(craft.maxFuelSec, fuelSec));
  craft.fuelPct = Math.min(100, (craft.fuelSec / Math.max(1, craft.maxFuelSec)) * 100);
  if (!craft.isEmergency) {
    craft.fuelStatus = 'NOMINAL';
  }
}

function topUpNominalFuel(sim: ApproachSimulation, lowerFuelCraftId: number | null = null): void {
  for (const craft of sim.aircraft) {
    if (craft.isDeparture) continue;
    const floor =
      lowerFuelCraftId !== null && craft.id === lowerFuelCraftId
        ? Math.min(115, craft.maxFuelSec * 0.7)
        : Math.max(120, craft.maxFuelSec * 0.88);
    if (craft.fuelSec < floor) {
      craft.fuelSec = floor;
      craft.fuelPct = Math.min(100, (craft.fuelSec / Math.max(1, craft.maxFuelSec)) * 100);
      craft.fuelStatus = 'NOMINAL';
    }
  }
}

function placeCraftOnBoreaSlot0(craft: ApproachAircraft): void {
  const borea = getHoldingFixById('BOREA');
  const startArc = Math.PI * borea.turnRadiusNm * 0.65;
  const sample = sampleHoldingRacetrackNm(borea, startArc);
  craft.x = sample.x;
  craft.y = sample.y;
  craft.headingDeg = sample.headingDeg;
  craft.targetHeadingDeg = sample.headingDeg;
  craft.state = 'HOLDING';
  craft.waypoints = [];
  craft.trail = [{ x: sample.x, y: sample.y }];
  craft.lockedTarget = null;
  craft.assignedHoldFix = 'BOREA';
  craft.holdAltitudeSlot = 0;
  craft.exitingHoldFix = null;
  craft.exitingHoldSlot = null;
  craft.altitudeFt = 3500;
  craft.holdLegPhase = sample.phase;
  craft.holdLegDistNm = 0.25;
  craft.holdTrackArcNm = startArc;
  craft.holdEntrySector = null;
  craft.holdEntryPath = [];
  craft.holdEntryDistNm = 0;
  craft.holdEntryLockArcNm = null;
  craft.holdEntryFadeTimer = 0;
  craft.goAroundTimer = 0;
  craft.inConflict = false;
}

function spawnDrill5Storm(sim: ApproachSimulation): void {
  const storm = sim.spawnStormNow({ ...D5_STORM_POS });
  storm.vx = 0;
  storm.vy = 0;
  storm.ageSec = 5.0;
  storm.intensity = 1.0;
  storm.maxLifeSec = 9999;
}

/**
 * Unbreakable 8-Drill Interactive RAPCON Training Director + Separate Graduation Overlay
 * for Program #5: Borealis Approach // LV-118 RAPCON (v2.0).
 *
 * Interactive Drills (`stepIndex 0..7` -> `DRILL 1/8`..`DRILL 8/8`):
 * 1/8: Basic Vectoring & VTOL PAD α (LMB drag, Flight Strip spotlight, +350 & Clean Mult 1.00×→1.25×)
 * 2/8: Heavy ILS Localizer & Go-Around (>5 NM FAF, <=45° intercept, +250 TEXTBOOK 30° ILS)
 * 3/8: Salvage Cradle (240° SW) & Speed Control (Scroll/[S]/[F]/Strip Speed Pill across RWY 27)
 * 4/8: Stacked Holds (RMB/[W] onto BOREA FL45) & Protected Safe Exit (FL35·CLR under FL45)
 * 5/8: Hazards — Crimson R-118, Violet ION STATIC (0 dmg), & Uncontrollable PRIM-01 Bogey
 * 6/8: Departures [D] & +300 Gap Launch (FINAL BUSY amber → short final touchdown → GAP WINDOW)
 * 7/8: Emergencies — MEDEVAC Express (+800×/25s) & MAYDAY BINGO (260 KT, 3×, ICC Safety Seals)
 * 8/8: Crosswind RWY 36/18 & Live 5s ATIS Wind Flip (RWY 27 → RWY 09, Wind Rose/ATIS spotlight)
 *
 * Separate Graduation (`stepIndex === 8`, `isGraduated() === true`):
 * `CERTIFICATION COMPLETE // READY FOR LIVE SHIFT` modal (0.8s lockout, frozen sim, optional 3-Tab Manual).
 */
export class ApproachTutorialDirector {
  private active = false;
  private stepIndex = 0;
  private completedSessionFlag = false;
  private graduationManualOpen = false;

  private lastSim: ApproachSimulation | null = null;
  private stepCompleted = false;
  private celebrateTimer = 0;
  private graduationLockoutSec = 0;

  // Exit-to-Live 2-click safety latch (prevents stray 1-click exit!)
  private confirmExitLivePending = false;
  private confirmExitLiveTimer = 0;

  // Calm coaching banner (amber/cyan/green) shown cleanly inside/below directive card
  private coachBanner: string | null = null;
  private coachTone: 'amber' | 'cyan' | 'green' = 'amber';
  private coachTimerSec = 0;

  // Generic per-step recovery & coaching timers
  private goAroundRecoverTimer = 0;
  private holdGuardTimer = 0;
  private offCourseTimer = 0;
  private conflictGuardTimer = 0;
  private shortClickCount = 0;

  // Step-specific tracked craft IDs & completion latches
  private d1ViperId: number | null = null;

  private d2AtlasId: number | null = null;

  private d3TugId: number | null = null;
  private d3AtlasId: number | null = null;
  private d3SpeedDone = false;
  private d3CradleDone = false;

  private d4MuleId: number | null = null;
  private d4HawkId: number | null = null;
  private d4HoldEntered = false;
  private d4ExitDone = false;

  private d5AtlasId: number | null = null;
  private d5ViperId: number | null = null;
  private d5BogeyId: number | null = null;

  private d6AtlasId: number | null = null;
  private d6LaunchedCraftId: number | null = null;
  private d6LaunchedWithGap = false;
  private d6DepartureCleared = false;

  private d7MedevacId: number | null = null;
  private d7MaydayId: number | null = null;
  private d7MedevacDone = false;
  private d7MaydayDone = false;

  private d8AtlasId: number | null = null;
  private d8HoldAfterFlipTimer = 0;

  /** Fired on every step transition or stop so the cartridge clears audio queues, CA tone, and drags. */
  public onStepTransition: (() => void) | null = null;

  constructor() {
    this.completedSessionFlag = readCompletedFlag();
  }

  public isFirstVisit(): boolean {
    if (this.completedSessionFlag) return false;
    if (readCompletedFlag()) {
      this.completedSessionFlag = true;
      return false;
    }
    return true;
  }

  public markCompleted(): void {
    this.completedSessionFlag = true;
    writeCompletedFlag();
  }

  public isActive(): boolean {
    return this.active;
  }

  public isGraduated(): boolean {
    return this.active && this.stepIndex >= TOTAL_DRILL_STEPS;
  }

  public isGraduationManualOpen(): boolean {
    return this.isGraduated() && this.graduationManualOpen;
  }

  public setGraduationManualOpen(open: boolean): void {
    if (!this.isGraduated()) {
      this.graduationManualOpen = false;
      return;
    }
    this.graduationManualOpen = open;
  }

  public getGraduationLockoutSec(): number {
    return this.isGraduated() ? Math.max(0, this.graduationLockoutSec) : 0;
  }

  public isGraduationLocked(): boolean {
    return this.isGraduated() && this.graduationLockoutSec > 0;
  }

  public getStepIndex(): number {
    return this.stepIndex;
  }

  public getTotalSteps(): number {
    return TOTAL_DRILL_STEPS;
  }

  public isConfirmExitLivePending(): boolean {
    return this.active && !this.isGraduated() && this.confirmExitLivePending;
  }

  public clearExitLiveConfirm(): void {
    this.confirmExitLivePending = false;
    this.confirmExitLiveTimer = 0;
  }

  /**
   * 2-click safety latch for EXIT TO LIVE header button:
   * - 1st click arms `[CONFIRM LIVE?]` for 3.5s and returns `false`.
   * - 2nd click within 3.5s clears latch, marks completed, and returns `true`.
   */
  public requestExitToLive(): boolean {
    if (!this.active || this.isGraduated()) return true;
    if (!this.confirmExitLivePending) {
      this.confirmExitLivePending = true;
      this.confirmExitLiveTimer = EXIT_LIVE_CONFIRM_SEC;
      this.setCoach(
        'Click [CONFIRM LIVE?] again to exit Training Drill and start a Live Ranked Shift.',
        'amber',
        EXIT_LIVE_CONFIRM_SEC
      );
      return false;
    }
    this.clearExitLiveConfirm();
    this.markCompleted();
    return true;
  }

  /** All 8 drills are hands-on interactive — no passive text-wall Next button needed. */
  public canAdvanceWithNext(): boolean {
    return false;
  }

  public isNextEnteringManual(): boolean {
    return false;
  }

  public start(sim: ApproachSimulation): void {
    this.active = true;
    this.lastSim = sim;
    sim.onTrainingIncident = (incident) => this.handleTrainingIncident(sim, incident);
    this.enterStep(sim, 0);
  }

  public stop(sim: ApproachSimulation): void {
    this.active = false;
    this.stepIndex = 0;
    this.graduationManualOpen = false;
    this.stepCompleted = false;
    this.celebrateTimer = 0;
    this.graduationLockoutSec = 0;
    this.clearExitLiveConfirm();
    this.clearCoach();
    this.goAroundRecoverTimer = 0;
    this.holdGuardTimer = 0;
    this.offCourseTimer = 0;
    this.conflictGuardTimer = 0;
    this.shortClickCount = 0;
    this.lastSim = null;
    sim.onTrainingIncident = null;
    sim.trainingPreferredHoldFix = null;
    sim.trainingMode = false;
    sim.timeScale = 1.0;
    this.onStepTransition?.();
  }

  /**
   * Jumps to any drill (`0..7`) or Graduation (`8`). Used by navigation controls & DEV debug hooks.
   */
  public jumpToStep(sim: ApproachSimulation, stepIdx: number): void {
    const clamped = Math.max(0, Math.min(TOTAL_DRILL_STEPS, Math.floor(stepIdx)));
    this.active = true;
    this.lastSim = sim;
    sim.onTrainingIncident = (incident) => this.handleTrainingIncident(sim, incident);
    this.enterStep(sim, clamped);
  }

  public previousStep(sim: ApproachSimulation): boolean {
    if (!this.active || this.stepIndex <= 0) return false;
    const prevIdx = this.isGraduated() ? TOTAL_DRILL_STEPS - 1 : this.stepIndex - 1;
    this.enterStep(sim, prevIdx);
    return true;
  }

  public resetCurrentStep(sim: ApproachSimulation): boolean {
    if (!this.active || this.isGraduated()) return false;
    this.enterStep(sim, this.stepIndex);
    this.setCoach(`DRILL ${this.stepIndex + 1}/${TOTAL_DRILL_STEPS} RESET — TRY AGAIN!`, 'cyan', 2.4);
    return true;
  }

  public advanceStep(sim: ApproachSimulation): void {
    if (!this.active) {
      this.start(sim);
      return;
    }
    if (this.stepIndex < TOTAL_DRILL_STEPS) {
      this.enterStep(sim, this.stepIndex + 1);
    }
  }

  public notifyNext(): boolean {
    return false;
  }

  /** Tracks short-clicks without drag during early vectoring drills to coach beginners gently. */
  public notifyCraftShortClick(sim: ApproachSimulation, craftId: number): void {
    if (!this.active || this.isGraduated() || this.stepCompleted) return;
    if (this.stepIndex > 2) return;
    this.shortClickCount++;
    if (this.shortClickCount >= 2) {
      const craft = sim.getAircraftById(craftId);
      const callsign = craft?.callsign ?? 'CRAFT';
      const target =
        this.stepIndex === 0 ? 'PAD α' : this.stepIndex === 1 ? 'RWY 27 ILS' : 'SALVAGE CRADLE';
      this.setCoach(
        `HOLD LEFT MOUSE BUTTON & DRAG FROM ${callsign} TO ${target}!`,
        'cyan',
        4.5
      );
      this.shortClickCount = 0;
    }
  }

  /** Called after `sim.assignVectorPath()` so drill-specific feedback (short drag off BOREA, etc.) fires cleanly. */
  public notifyVectorAssigned(
    _sim: ApproachSimulation,
    craftId: number,
    res: VectorPreviewResult
  ): void {
    if (!this.active || this.isGraduated()) return;
    this.shortClickCount = 0;
    this.clearExitLiveConfirm();

    // Drill 4/8 Stage B: short drag re-snapped MULE-2 back onto BOREA
    if (
      this.stepIndex === 3 &&
      this.d4HoldEntered &&
      !this.d4ExitDone &&
      craftId === this.d4MuleId &&
      res.snapKind === 'HOLD_FIX' &&
      res.holdFix === 'BOREA'
    ) {
      this.setCoach(
        'Drag FURTHER outside the BOREA ring (>2 NM out) to release MULE-2 onto a base leg!',
        'amber',
        4.2
      );
      return;
    }

    // Drill 7/8: warn cleanly if player tries dragging MEDEVAC onto Salvage Cradle
    if (this.stepIndex === 6 && craftId === this.d7MedevacId && res.lockedTarget === null) {
      const lastPt = res.waypoints[res.waypoints.length - 1];
      if (lastPt) {
        const cr = AIRFIELD_GEOMETRY.salvageCradle.pos;
        if (Math.hypot(lastPt.x - cr.x, lastPt.y - cr.y) <= 2.6) {
          this.setCoach(
            'MEDEVAC lands on PAD α or ANY active RWY (NOT Salvage Cradle)!',
            'amber',
            4.0
          );
        }
      }
    }

    // Prevent Drill 1/2/3/5/7/8 accidental drift timer carryover on a brand-new player vector
    if (res.valid) {
      this.offCourseTimer = 0;
    }
  }

  /** Called when speed is changed via Scroll, [S]/[F], or Strip Speed Pill. */
  public notifySpeedChanged(_craftId: number): void {
    if (!this.active || this.isGraduated()) return;
    this.clearExitLiveConfirm();
    if (this.stepIndex === 2 && !this.d3SpeedDone) {
      this.d3SpeedDone = true;
      this.setCoach('SPEED ADJUSTED! Now dock RIG-4 into cyan CRADLE!', 'green', 3.0);
    }
  }

  /**
   * Checks whether launching a departure is allowed right now in Training Mode.
   * In Drill 6/8, gently coaches & blocks reckless launches during `FINAL BUSY` so there is
   * ZERO TCAS alarm during celebration!
   */
  public canClearDepartureNow(sim: ApproachSimulation): { allowed: boolean; coachMsg?: string } {
    if (!this.active || this.stepIndex !== 5) {
      return { allowed: true };
    }
    const rwyStatus = sim.getDepartureRunwayStatus('27');
    if (!rwyStatus.clear) {
      const msg =
        'FINAL BUSY — WAIT ~3S FOR ATLAS-8 TO LAND, THEN LAUNCH IN THE +300 GAP WINDOW!';
      this.setCoach(msg, 'amber', 3.2);
      return { allowed: false, coachMsg: msg };
    }
    return { allowed: true };
  }

  public notifyDepartureCleared(launched?: ApproachAircraft | null): void {
    if (!this.active || this.stepIndex !== 5) return;
    this.clearExitLiveConfirm();
    this.d6DepartureCleared = true;
    if (this.lastSim && !this.stepCompleted) {
      const craft = launched ?? this.lastSim.aircraft.find((c) => c.isDeparture) ?? null;
      if (craft) {
        this.d6LaunchedCraftId = craft.id;
        this.d6LaunchedWithGap = Boolean(craft.gapLaunchEligible);
      }
      this.stepCompleted = true;
      this.celebrateTimer = 2.0;
      this.clearCoach();
      this.lastSim.timeScale = 1.25;
    }
  }

  private setCoach(msg: string, tone: 'amber' | 'cyan' | 'green' = 'amber', duration = 4.2): void {
    this.coachBanner = msg;
    this.coachTone = tone;
    this.coachTimerSec = duration;
  }

  private clearCoach(): void {
    this.coachBanner = null;
    this.coachTimerSec = 0;
  }

  /**
   * Soft Training Mishap Intercept callback wired to `sim.onTrainingIncident`:
   * Calmly resets the affected craft with an encouraging amber/cyan coaching toast
   * instead of firing scary crash explosions, red flashes, or screen shake.
   */
  private handleTrainingIncident(
    sim: ApproachSimulation,
    incident: ApproachTrainingIncident
  ): void {
    if (!this.active || this.isGraduated()) return;

    sim.conflictActive = false;
    sim.conflictPairs = [];
    sim.minSeparationNm = 99;

    const resetIfFound = (id: number | null, pos: Vec2, hdg: number, fuelSec = 180): void => {
      if (id === null) return;
      const c = sim.getAircraftById(id);
      if (c) resetCraftToPose(c, pos, hdg, fuelSec);
    };

    if (this.stepIndex === 0) {
      resetIfFound(this.d1ViperId, D1_VIPER_POS, D1_VIPER_HDG);
      this.setCoach('Avoid red R-118 MOA — resetting VIPER-1. Drag onto green PAD α!', 'amber', 4.5);
      return;
    }

    if (this.stepIndex === 1) {
      resetIfFound(this.d2AtlasId, D2_ATLAS_POS, D2_ATLAS_HDG);
      this.setCoach('Resetting ATLAS-1 — drag into the green RWY 27 beam outside 5 NM FAF!', 'amber', 4.5);
      return;
    }

    if (this.stepIndex === 2) {
      resetIfFound(this.d3TugId, D3_TUG_POS, D3_TUG_HDG);
      this.resetDrill3Atlas(sim);
      this.d3CradleDone = false;
      this.setCoach(
        incident.reason === 'COLLISION'
          ? 'Keep >=3.0 NM sep crossing RWY 27 — adjust speed ([S]/[F]/Scroll) & retry!'
          : 'Avoid red R-118 MOA — resetting RIG-4. Dock into cyan CRADLE!',
        'amber',
        4.6
      );
      return;
    }

    if (this.stepIndex === 3) {
      const mule = this.d4MuleId !== null ? sim.getAircraftById(this.d4MuleId) : undefined;
      if (mule) placeCraftOnBoreaSlot0(mule);
      if (!this.d4HoldEntered) {
        resetIfFound(this.d4HawkId, D4_HAWK_POS, D4_HAWK_HDG);
      }
      this.setCoach(
        'Keep >=3.0 NM sep outside holds — resetting stack demo cleanly!',
        'amber',
        4.4
      );
      return;
    }

    if (this.stepIndex === 4) {
      resetIfFound(this.d5ViperId, D5_VIPER_POS, D5_VIPER_HDG);
      this.resetDrill5Bogey(sim);
      if (incident.reason === 'RESTRICTED_ZONE') {
        this.setCoach(
          'R-118 // HOT IS LETHAL (-0.5× / 2.8s Seal) — route NORTH/EAST around red MOA!',
          'amber',
          4.8
        );
      } else {
        this.setCoach(
          'STAY >=3.0 NM CLEAR OF PRIM-01 (<0.85 NM crash) — arc wide onto PAD α!',
          'amber',
          4.8
        );
      }
      return;
    }

    if (this.stepIndex === 6) {
      if (incident.involvedCraftIds.includes(this.d7MedevacId ?? -1)) {
        resetIfFound(this.d7MedevacId, D7_MEDEVAC_POS, D7_MEDEVAC_HDG, 95);
        this.d7MedevacDone = false;
      }
      if (incident.involvedCraftIds.includes(this.d7MaydayId ?? -1)) {
        resetIfFound(this.d7MaydayId, D7_MAYDAY_POS, D7_MAYDAY_HDG, 28);
        const may = this.d7MaydayId !== null ? sim.getAircraftById(this.d7MaydayId) : undefined;
        if (may) {
          may.fuelSec = 28;
          may.fuelStatus = 'BINGO';
        }
        this.d7MaydayDone = false;
      }
      this.setCoach(
        incident.reason === 'RESTRICTED_ZONE'
          ? 'Avoid red R-118 MOA — resetting craft cleanly!'
          : 'Keep >=3.0 NM sep between DUSTOFF-1 & MAYDAY-1 — resetting!',
        'amber',
        4.6
      );
      return;
    }

    if (this.stepIndex === 7) {
      resetIfFound(this.d8AtlasId, D8_ATLAS_POS, D8_ATLAS_HDG);
      this.setCoach(
        'Avoid red R-118 MOA — resetting ATLAS-9. Snap onto RWY 09 or Crosswind RWY 36!',
        'amber',
        4.6
      );
    }
  }

  private enterStep(sim: ApproachSimulation, idx: number): void {
    this.stepIndex = idx;
    this.graduationManualOpen = false;
    this.stepCompleted = false;
    this.celebrateTimer = 0;
    this.graduationLockoutSec = 0;
    this.clearExitLiveConfirm();
    this.clearCoach();
    this.goAroundRecoverTimer = 0;
    this.holdGuardTimer = 0;
    this.offCourseTimer = 0;
    this.conflictGuardTimer = 0;
    this.shortClickCount = 0;

    this.d1ViperId = null;
    this.d2AtlasId = null;
    this.d3TugId = null;
    this.d3AtlasId = null;
    this.d3SpeedDone = false;
    this.d3CradleDone = false;
    this.d4MuleId = null;
    this.d4HawkId = null;
    this.d4HoldEntered = false;
    this.d4ExitDone = false;
    this.d5AtlasId = null;
    this.d5ViperId = null;
    this.d5BogeyId = null;
    this.d6AtlasId = null;
    this.d6LaunchedCraftId = null;
    this.d6LaunchedWithGap = false;
    this.d6DepartureCleared = false;
    this.d7MedevacId = null;
    this.d7MaydayId = null;
    this.d7MedevacDone = false;
    this.d7MaydayDone = false;
    this.d8AtlasId = null;
    this.d8HoldAfterFlipTimer = 0;

    // Clear audio radio queue, conflict tone, and active drag cleanly on EVERY transition!
    this.onStepTransition?.();

    // Separate Graduation Overlay (stepIndex === TOTAL_DRILL_STEPS = 8)
    if (idx >= TOTAL_DRILL_STEPS) {
      sim.resetTrainingStepState({ logLine: 'CERTIFICATION COMPLETE // READY FOR SHIFT' });
      sim.timeScale = 0;
      this.graduationLockoutSec = GRADUATION_LOCKOUT_SEC;
      this.markCompleted();
      return;
    }

    // Drill 1/8: Basic Vectoring & VTOL PAD α
    if (idx === 0) {
      sim.resetTrainingStepState({ logLine: 'DRILL 1/8 · VECTORING & VTOL PAD α' });
      const viper = sim.spawnScenarioCraft('DROPSHIP', { ...D1_VIPER_POS }, D1_VIPER_HDG, {
        callsign: 'VIPER-1',
        fuelSec: 180,
      });
      this.d1ViperId = viper.id;
      sim.timeScale = 0.22;
      return;
    }

    // Drill 2/8: Heavy ILS Localizer & Go-Around
    if (idx === 1) {
      sim.resetTrainingStepState({ logLine: 'DRILL 2/8 · HEAVY ILS & GO-AROUND' });
      const atlas = sim.spawnScenarioCraft('HEAVY', { ...D2_ATLAS_POS }, D2_ATLAS_HDG, {
        callsign: 'ATLAS-1',
        fuelSec: 180,
      });
      this.d2AtlasId = atlas.id;
      sim.timeScale = 0.2;
      return;
    }

    // Drill 3/8: Salvage Cradle & Speed Control
    if (idx === 2) {
      sim.resetTrainingStepState({
        shiftPhase: 'BRAVO',
        atisLetter: 'B',
        logLine: 'DRILL 3/8 · SALVAGE CRADLE & SPEED',
      });
      const tug = sim.spawnScenarioCraft('TUG', { ...D3_TUG_POS }, D3_TUG_HDG, {
        callsign: 'RIG-4',
        fuelSec: 180,
      });
      this.d3TugId = tug.id;
      this.resetDrill3Atlas(sim);
      sim.timeScale = 0.22;
      return;
    }

    // Drill 4/8: Stacked Holds (RMB/[W]) & Protected Safe Exit
    if (idx === 3) {
      sim.resetTrainingStepState({ logLine: 'DRILL 4/8 · STACKED HOLDS & SAFE EXIT' });
      sim.trainingPreferredHoldFix = 'BOREA';

      const mule = sim.spawnScenarioCraft('HEAVY', { x: 8.0, y: 8.3 }, 30, {
        callsign: 'MULE-2',
        fuelSec: AIRCRAFT_PROFILES.HEAVY.initialFuelSec,
      });
      placeCraftOnBoreaSlot0(mule);
      mule.maxFuelSec = AIRCRAFT_PROFILES.HEAVY.initialFuelSec;
      mule.fuelSec = 115;
      mule.fuelPct = Math.min(100, (mule.fuelSec / Math.max(1, mule.maxFuelSec)) * 100);

      const hawk = sim.spawnScenarioCraft('DROPSHIP', { ...D4_HAWK_POS }, D4_HAWK_HDG, {
        callsign: 'HAWK-2',
        fuelSec: 180,
      });

      this.d4MuleId = mule.id;
      this.d4HawkId = hawk.id;
      sim.timeScale = 0.2;
      return;
    }

    // Drill 5/8: Hazards — Crimson R-118, Violet Ion Static & Uncontrollable PRIM-01 Bogey
    if (idx === 4) {
      sim.resetTrainingStepState({
        shiftPhase: 'DELTA',
        atisLetter: 'D',
        logLine: 'DRILL 5/8 · R-118, ION STATIC & BOGEYS',
      });
      spawnDrill5Storm(sim);

      const atlas4 = sim.spawnScenarioCraft('HEAVY', { ...D5_ATLAS_POS }, 270, {
        callsign: 'ATLAS-4',
        fuelSec: 180,
      });
      atlas4.lockedTarget = 'RWY_27';
      atlas4.state = 'ESTABLISHED';
      atlas4.waypoints = [getRunwayFafNm('27'), getRunwayThresholdNm('27')];
      atlas4.inStorm = true;

      const viper3 = sim.spawnScenarioCraft('DROPSHIP', { ...D5_VIPER_POS }, D5_VIPER_HDG, {
        callsign: 'VIPER-3',
        fuelSec: 180,
      });

      this.d5AtlasId = atlas4.id;
      this.d5ViperId = viper3.id;
      this.resetDrill5Bogey(sim, false);
      sim.timeScale = 0.42;
      return;
    }

    // Drill 6/8: Departures [D] & +300 Gap Launch
    if (idx === 5) {
      sim.resetTrainingStepState({ logLine: 'DRILL 6/8 · DEPARTURES & GAP LAUNCH' });
      sim.queueDepartureNow({
        callsign: 'VIPER-9',
        kind: 'DROPSHIP',
        runway: '27',
      });
      const atlas8 = sim.spawnScenarioCraft('HEAVY', { ...D6_ATLAS_SHORT_FINAL }, 270, {
        callsign: 'ATLAS-8',
        fuelSec: 180,
      });
      atlas8.lockedTarget = 'RWY_27';
      atlas8.state = 'ESTABLISHED';
      atlas8.waypoints = [getRunwayThresholdNm('27')];
      this.d6AtlasId = atlas8.id;
      sim.timeScale = 1.8;
      return;
    }

    // Drill 7/8: Emergencies — MEDEVAC Express (+800×) & MAYDAY BINGO (3×)
    if (idx === 6) {
      sim.resetTrainingStepState({
        shiftPhase: 'CHARLIE',
        atisLetter: 'C',
        logLine: 'DRILL 7/8 · MEDEVAC & MAYDAY BINGO',
      });
      const medevac = sim.spawnScenarioCraft('DROPSHIP', { ...D7_MEDEVAC_POS }, D7_MEDEVAC_HDG, {
        callsign: 'DUSTOFF-1',
        fuelSec: 95,
      });
      medevac.isMedevac = true;
      medevac.medevacExpressTimerSec = 25;

      const mayday = sim.spawnScenarioCraft('MAYDAY', { ...D7_MAYDAY_POS }, D7_MAYDAY_HDG, {
        callsign: 'MAYDAY-1',
        fuelSec: 28,
      });
      mayday.bingoAnnounced = true;
      mayday.jokerAnnounced = true;
      mayday.fuelStatus = 'BINGO';

      this.d7MedevacId = medevac.id;
      this.d7MaydayId = mayday.id;
      sim.timeScale = 0.2;
      return;
    }

    // Drill 8/8: Crosswind RWY 36/18 & Live 5s ATIS Wind Flip (27 → 09)
    sim.resetTrainingStepState({
      primaryRunway: '27',
      shiftPhase: 'DELTA',
      atisLetter: 'D',
      logLine: 'DRILL 8/8 · CROSSWIND & ATIS WIND FLIP',
    });
    sim.unlockSecondaryRunway('36');
    const atlas9 = sim.spawnScenarioCraft('HEAVY', { ...D8_ATLAS_POS }, D8_ATLAS_HDG, {
      callsign: 'ATLAS-9',
      fuelSec: 180,
    });
    this.d8AtlasId = atlas9.id;
    sim.triggerRunwayFlipNow({
      countdownSec: 5.0,
      nextPrimary: '09',
      keepSecondary: true,
    });
    sim.timeScale = 0.28;
  }

  private resetDrill3Atlas(sim: ApproachSimulation): void {
    let atlas = this.d3AtlasId !== null ? sim.getAircraftById(this.d3AtlasId) : undefined;
    if (!atlas) {
      atlas = sim.spawnScenarioCraft('HEAVY', { ...D3_ATLAS_POS }, 270, {
        callsign: 'ATLAS-2',
        fuelSec: 180,
      });
      this.d3AtlasId = atlas.id;
    } else {
      resetCraftToPose(atlas, D3_ATLAS_POS, 270, 180);
    }
    atlas.lockedTarget = 'RWY_27';
    atlas.state = 'ESTABLISHED';
    atlas.waypoints = [getRunwayFafNm('27'), getRunwayThresholdNm('27')];
  }

  private resetDrill5Bogey(sim: ApproachSimulation, silent = true): void {
    sim.bogeys = [];
    const bogey = sim.spawnBogeyNow({ ...D5_BOGEY_POS }, D5_BOGEY_HDG, {
      trackCode: 'PRIM-01',
      silent,
    });
    this.d5BogeyId = bogey.id;
  }

  public update(sim: ApproachSimulation, dt: number): void {
    if (!this.active) return;
    this.lastSim = sim;

    // Guarantee training safety invariants on every tick
    sim.trainingMode = true;
    sim.safetySeals = sim.maxSafetySeals;
    if (sim.incidentFreezeTimer > 0) {
      sim.incidentFreezeTimer = 0;
    }

    if (this.confirmExitLivePending) {
      this.confirmExitLiveTimer -= dt;
      if (this.confirmExitLiveTimer <= 0) {
        this.clearExitLiveConfirm();
      }
    }

    if (this.coachTimerSec > 0) {
      this.coachTimerSec -= dt;
      if (this.coachTimerSec <= 0) {
        this.clearCoach();
      }
    }

    if (this.stepIndex >= TOTAL_DRILL_STEPS) {
      sim.timeScale = 0;
      if (this.graduationLockoutSec > 0) {
        this.graduationLockoutSec = Math.max(0, this.graduationLockoutSec - dt);
      }
      return;
    }

    switch (this.stepIndex) {
      case 0:
        this.updateDrill1(sim, dt);
        break;
      case 1:
        this.updateDrill2(sim, dt);
        break;
      case 2:
        this.updateDrill3(sim, dt);
        break;
      case 3:
        this.updateDrill4(sim, dt);
        break;
      case 4:
        this.updateDrill5(sim, dt);
        break;
      case 5:
        this.updateDrill6(sim, dt);
        break;
      case 6:
        this.updateDrill7(sim, dt);
        break;
      case 7:
        this.updateDrill8(sim, dt);
        break;
    }
  }

  // ===========================================================================
  // DRILL 1/8 · BASIC VECTORING & VTOL PAD α
  // ===========================================================================
  private updateDrill1(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim);

    if (this.stepCompleted) {
      sim.timeScale = 1.0;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 1);
      }
      return;
    }

    // Complete when VIPER-1 actually touches down on PAD α (+350 & 1.00×→1.25× Clean Mult!)
    if (sim.landedCount >= 1) {
      this.stepCompleted = true;
      this.celebrateTimer = 1.65;
      this.clearCoach();
      sim.timeScale = 1.0;
      return;
    }

    let viper =
      (this.d1ViperId !== null ? sim.getAircraftById(this.d1ViperId) : undefined) ??
      sim.aircraft.find((c) => c.kind === 'DROPSHIP');

    if (!viper) {
      viper = sim.spawnScenarioCraft('DROPSHIP', { ...D1_VIPER_POS }, D1_VIPER_HDG, {
        callsign: 'VIPER-1',
        fuelSec: 180,
      });
      this.d1ViperId = viper.id;
      sim.timeScale = 0.22;
      return;
    }

    if (viper.lockedTarget === 'PAD_ALPHA' || viper.state === 'LANDING') {
      sim.timeScale = 1.65;
      this.holdGuardTimer = 0;
      this.offCourseTimer = 0;
      return;
    }

    sim.timeScale = 0.22;

    // Guard against accidental hold lock (RMB/[W]/drag to fix)
    if (viper.assignedHoldFix !== null) {
      if (this.holdGuardTimer === 0) {
        this.setCoach(
          'VIPER-1 entered a hold — drag it OUT onto green PAD α (no hold needed yet)!',
          'amber',
          4.8
        );
      }
      this.holdGuardTimer += dt;
      if (this.holdGuardTimer >= 4.5) {
        resetCraftToPose(viper, D1_VIPER_POS, D1_VIPER_HDG);
        this.holdGuardTimer = 0;
        this.setCoach('Resetting VIPER-1 — hold LMB & drag directly onto green PAD α!', 'cyan', 3.8);
      }
      return;
    }
    this.holdGuardTimer = 0;

    // Fast off-course drift recovery (6–8s instead of minutes!)
    const distFromSpawn = Math.hypot(viper.x - D1_VIPER_POS.x, viper.y - D1_VIPER_POS.y);
    const farOffCourse =
      viper.state === 'GO_AROUND' ||
      viper.x > 9.5 ||
      viper.x < -10.5 ||
      viper.y < -1.2 ||
      viper.y > 9.2 ||
      distFromSpawn > 8.0;
    if (viper.waypoints.length > 0 && viper.lockedTarget === null) {
      this.offCourseTimer += dt;
    } else {
      this.offCourseTimer = 0;
    }

    if (farOffCourse || this.offCourseTimer >= 7.0) {
      resetCraftToPose(viper, D1_VIPER_POS, D1_VIPER_HDG);
      this.offCourseTimer = 0;
      this.setCoach(
        'Resetting VIPER-1 — hold LMB on VIPER-1 & drag until the path snaps onto PAD α!',
        'cyan',
        4.0
      );
    }
  }

  // ===========================================================================
  // DRILL 2/8 · HEAVY ILS LOCALIZER & GO-AROUND
  // ===========================================================================
  private updateDrill2(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim);

    if (this.stepCompleted) {
      sim.timeScale = 1.3;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 2);
      }
      return;
    }

    let atlas =
      (this.d2AtlasId !== null ? sim.getAircraftById(this.d2AtlasId) : undefined) ??
      sim.aircraft.find((c) => c.kind === 'HEAVY');

    if (atlas && atlas.lockedTarget === 'RWY_27') {
      this.stepCompleted = true;
      this.celebrateTimer = 1.8;
      this.clearCoach();
      this.goAroundRecoverTimer = 0;
      this.holdGuardTimer = 0;
      this.offCourseTimer = 0;
      sim.timeScale = 1.3;
      return;
    }

    if (!atlas) {
      atlas = sim.spawnScenarioCraft('HEAVY', { ...D2_ATLAS_POS }, D2_ATLAS_HDG, {
        callsign: 'ATLAS-1',
        fuelSec: 180,
      });
      this.d2AtlasId = atlas.id;
      sim.timeScale = 0.2;
      return;
    }

    // Calm 1.4s Go-Around showcase so player visibly learns WHY it waved off before smooth reset!
    if (atlas.state === 'GO_AROUND') {
      sim.timeScale = 1.05;
      if (this.goAroundRecoverTimer === 0) {
        this.setCoach(
          'GO-AROUND! Heavy ILS requires <=45° OUTSIDE the 5 NM FAF cross — resetting ATLAS-1.',
          'amber',
          4.2
        );
      }
      this.goAroundRecoverTimer += dt;
      if (this.goAroundRecoverTimer >= 1.4) {
        resetCraftToPose(atlas, D2_ATLAS_POS, D2_ATLAS_HDG);
        this.goAroundRecoverTimer = 0;
        sim.timeScale = 0.2;
      }
      return;
    }
    this.goAroundRecoverTimer = 0;
    sim.timeScale = 0.2;

    // Guard against accidental hold lock (e.g. RMB/[W] to BOREA)
    if (atlas.assignedHoldFix !== null) {
      if (this.holdGuardTimer === 0) {
        this.setCoach(
          `ATLAS-1 is holding at ${atlas.assignedHoldFix} — drag it OUT into the green RWY 27 ILS beam!`,
          'amber',
          4.8
        );
      }
      this.holdGuardTimer += dt;
      if (this.holdGuardTimer >= 4.5) {
        resetCraftToPose(atlas, D2_ATLAS_POS, D2_ATLAS_HDG);
        this.holdGuardTimer = 0;
        this.setCoach(
          'Resetting ATLAS-1 — drag into the green RWY 27 beam OUTSIDE the 5 NM FAF!',
          'cyan',
          4.0
        );
      }
      return;
    }
    this.holdGuardTimer = 0;

    // Fast off-course drift recovery (6–8s)
    const driftedPastFaf = atlas.x < 5.8;
    const driftedTooFar = Math.hypot(atlas.x - D2_ATLAS_POS.x, atlas.y - D2_ATLAS_POS.y) > 7.2;
    if (atlas.waypoints.length > 0 && atlas.lockedTarget === null) {
      this.offCourseTimer += dt;
    } else {
      this.offCourseTimer = 0;
    }

    if (driftedPastFaf || driftedTooFar || this.offCourseTimer >= 7.0) {
      resetCraftToPose(atlas, D2_ATLAS_POS, D2_ATLAS_HDG);
      this.offCourseTimer = 0;
      this.setCoach(
        'Resetting ATLAS-1 — aim shallow (<=45°) into the green beam OUTSIDE the 5 NM cross!',
        'cyan',
        4.2
      );
    }
  }

  // ===========================================================================
  // DRILL 3/8 · SALVAGE CRADLE & SPEED CONTROL
  // ===========================================================================
  private updateDrill3(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim);

    if (this.stepCompleted) {
      sim.timeScale = 1.2;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 3);
      }
      return;
    }

    let tug =
      (this.d3TugId !== null ? sim.getAircraftById(this.d3TugId) : undefined) ??
      sim.aircraft.find((c) => c.kind === 'TUG');
    let atlas =
      (this.d3AtlasId !== null ? sim.getAircraftById(this.d3AtlasId) : undefined) ??
      sim.aircraft.find((c) => c.kind === 'HEAVY');

    if (!tug) {
      tug = sim.spawnScenarioCraft('TUG', { ...D3_TUG_POS }, D3_TUG_HDG, {
        callsign: 'RIG-4',
        fuelSec: 180,
      });
      this.d3TugId = tug.id;
    }

    if (!atlas) {
      const safeToRespawn =
        Math.hypot(tug.x - D3_ATLAS_POS.x, tug.y - D3_ATLAS_POS.y) >= 3.8;
      if (safeToRespawn) {
        this.resetDrill3Atlas(sim);
        atlas = this.d3AtlasId !== null ? sim.getAircraftById(this.d3AtlasId) : undefined;
      }
    }

    // Sub-check A: Player tested speed control (Scroll / [S] / [F] / Strip Speed Pill)
    if (tug.speedMode !== 'STD' || (atlas && atlas.speedMode !== 'STD')) {
      this.d3SpeedDone = true;
    }

    // Sub-check B: RIG-4 locked onto SALVAGE CRADLE without active CA
    if (tug.lockedTarget === 'SALVAGE_CRADLE' && !sim.conflictActive) {
      this.d3CradleDone = true;
    }

    if (this.d3SpeedDone && this.d3CradleDone && !sim.conflictActive) {
      this.stepCompleted = true;
      this.celebrateTimer = 1.85;
      this.clearCoach();
      sim.timeScale = 1.2;
      return;
    }

    sim.timeScale = 0.22;

    // Guard against prolonged CA during sequencing
    if (sim.conflictActive) {
      this.conflictGuardTimer += dt;
      if (this.conflictGuardTimer >= 1.4) {
        resetCraftToPose(tug, D3_TUG_POS, D3_TUG_HDG);
        this.resetDrill3Atlas(sim);
        this.d3CradleDone = false;
        this.conflictGuardTimer = 0;
        sim.conflictActive = false;
        sim.conflictPairs = [];
        this.setCoach(
          'Keep >=3.0 NM sep across RWY 27 — use Speed ([S]/[F]/Scroll/Strip Pill) & dock RIG-4!',
          'amber',
          4.5
        );
      }
      return;
    }
    this.conflictGuardTimer = 0;

    // Guard against accidental hold lock on RIG-4
    if (tug.assignedHoldFix !== null) {
      if (this.holdGuardTimer === 0) {
        this.setCoach(
          `RIG-4 is holding at ${tug.assignedHoldFix} — drag it OUT into the cyan 240° CRADLE chute!`,
          'amber',
          4.6
        );
      }
      this.holdGuardTimer += dt;
      if (this.holdGuardTimer >= 4.5) {
        resetCraftToPose(tug, D3_TUG_POS, D3_TUG_HDG);
        this.holdGuardTimer = 0;
        this.setCoach('Resetting RIG-4 — drag SW into cyan SALVAGE CRADLE!', 'cyan', 3.8);
      }
      return;
    }
    this.holdGuardTimer = 0;

    // Fast off-course recovery if RIG-4 misses CRADLE
    const tugDrifted =
      tug.state === 'GO_AROUND' ||
      tug.x < -5.0 ||
      tug.y < -6.0 ||
      Math.hypot(tug.x - D3_TUG_POS.x, tug.y - D3_TUG_POS.y) > 9.8;
    if (tug.waypoints.length > 0 && tug.lockedTarget !== 'SALVAGE_CRADLE') {
      this.offCourseTimer += dt;
    } else {
      this.offCourseTimer = 0;
    }

    if ((tugDrifted || this.offCourseTimer >= 7.5) && tug.lockedTarget !== 'SALVAGE_CRADLE') {
      resetCraftToPose(tug, D3_TUG_POS, D3_TUG_HDG);
      this.offCourseTimer = 0;
      this.setCoach(
        'Resetting RIG-4 — drag from NE down the cyan 240° SW chute into CRADLE!',
        'cyan',
        4.0
      );
    }
  }

  // ===========================================================================
  // DRILL 4/8 · STACKED HOLDS (RMB / [W]) & PROTECTED SAFE EXIT
  // ===========================================================================
  private updateDrill4(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim, this.d4MuleId);
    sim.trainingPreferredHoldFix = 'BOREA';

    if (this.stepCompleted) {
      sim.timeScale = 1.15;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 4);
      }
      return;
    }

    let mule = this.d4MuleId !== null ? sim.getAircraftById(this.d4MuleId) : undefined;
    let hawk = this.d4HawkId !== null ? sim.getAircraftById(this.d4HawkId) : undefined;

    if (!mule) {
      mule = sim.spawnScenarioCraft('HEAVY', { x: 8.0, y: 8.3 }, 30, {
        callsign: 'MULE-2',
        fuelSec: AIRCRAFT_PROFILES.HEAVY.initialFuelSec,
      });
      placeCraftOnBoreaSlot0(mule);
      mule.maxFuelSec = AIRCRAFT_PROFILES.HEAVY.initialFuelSec;
      mule.fuelSec = 115;
      mule.fuelPct = Math.min(100, (mule.fuelSec / Math.max(1, mule.maxFuelSec)) * 100);
      this.d4MuleId = mule.id;
    }
    if (!hawk) {
      hawk = sim.spawnScenarioCraft('DROPSHIP', { ...D4_HAWK_POS }, D4_HAWK_HDG, {
        callsign: 'HAWK-2',
        fuelSec: 180,
      });
      this.d4HawkId = hawk.id;
      this.d4HoldEntered = false;
    }

    // Keep MULE-2 pinned safely at BOREA FL35 during Stage A (prevents early bypass!)
    if (!this.d4HoldEntered) {
      if (mule.assignedHoldFix !== 'BOREA' || mule.state !== 'HOLDING') {
        placeCraftOnBoreaSlot0(mule);
        this.setCoach(
          'First stack HAWK-2 onto BOREA (RMB or [W] HAWK-2), then pull MULE-2 out!',
          'amber',
          4.0
        );
      }

      // If player dragged HAWK-2 to KRATO or VEXIS instead of BOREA, coach cleanly & reset!
      if (hawk.assignedHoldFix !== null && hawk.assignedHoldFix !== 'BOREA') {
        resetCraftToPose(hawk, D4_HAWK_POS, D4_HAWK_HDG);
        this.setCoach(
          'Stack HAWK-2 on BOREA above MULE-2 — right-click HAWK-2 or press [W]!',
          'amber',
          4.2
        );
        sim.timeScale = 0.2;
        return;
      }

      // If HAWK-2 is assigned to BOREA, boost tempo to 1.55× until it ACTUALLY reaches HOLDING!
      if (hawk.assignedHoldFix === 'BOREA') {
        if (hawk.state === 'HOLDING') {
          this.d4HoldEntered = true;
          this.offCourseTimer = 0;
          this.setCoach(
            'HAWK-2 ORBITING BOREA AT FL45! Now drag off BOREA (>2 NM) to release MULE-2!',
            'green',
            4.5
          );
          sim.timeScale = 0.3;
        } else {
          sim.timeScale = 1.55;
        }
        return;
      }

      // Guard HAWK-2 from landing elsewhere or drifting off-task before stacking
      sim.timeScale = 0.2;
      const hawkOffTask =
        hawk.lockedTarget !== null ||
        hawk.state === 'GO_AROUND' ||
        hawk.x < 3.0 ||
        hawk.y < -1.0 ||
        hawk.y > 10.5 ||
        Math.hypot(hawk.x - D4_HAWK_POS.x, hawk.y - D4_HAWK_POS.y) > 7.5;
      if (hawk.waypoints.length > 0 && hawk.assignedHoldFix === null) {
        this.offCourseTimer += dt;
      } else {
        this.offCourseTimer = 0;
      }
      if (hawkOffTask || this.offCourseTimer >= 7.0) {
        resetCraftToPose(hawk, D4_HAWK_POS, D4_HAWK_HDG);
        this.offCourseTimer = 0;
        this.setCoach(
          'Right-click HAWK-2 (blip or Flight Strip) or hover & press [W] for Smart Hold!',
          'cyan',
          4.2
        );
      }
      return;
    }

    // Stage B: BOTH ships are stacked on BOREA (MULE-2 FL35 + HAWK-2 FL45).
    // Player must drag lowest-fuel MULE-2 safely OUT of BOREA — NEVER reward collision (!mule MUST NOT pass!).
    sim.timeScale = 0.3;

    // Ensure HAWK-2 remains orbiting BOREA FL45 during Stage B
    if (hawk.assignedHoldFix !== 'BOREA') {
      // If player accidentally grabbed HAWK-2 instead of MULE-2, allow if MULE-2 is still holding cleanly
      // OR check authentic safe release of either stacked bird while the OTHER stays on BOREA!
      const hawkSafelyExited =
        hawk.assignedHoldFix === null &&
        !hawk.inConflict &&
        mule.assignedHoldFix === 'BOREA' &&
        (hawk.exitingHoldFix === 'BOREA' ||
          hawk.lockedTarget !== null ||
          hawk.waypoints.length > 0);
      if (hawkSafelyExited) {
        this.d4ExitDone = true;
      }
    }

    const muleSafelyExited =
      mule.assignedHoldFix === null &&
      !mule.inConflict &&
      hawk.assignedHoldFix === 'BOREA' &&
      (mule.exitingHoldFix === 'BOREA' ||
        mule.lockedTarget !== null ||
        mule.waypoints.length > 0);

    if (muleSafelyExited) {
      this.d4ExitDone = true;
    }

    if (this.d4ExitDone) {
      this.stepCompleted = true;
      this.celebrateTimer = 2.0;
      this.clearCoach();
      sim.timeScale = 1.15;
    }
  }

  // ===========================================================================
  // DRILL 5/8 · HAZARDS: RED R-118, VIOLET ION STATIC & PRIM-01 BOGEY
  // ===========================================================================
  private updateDrill5(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim);

    if (this.stepCompleted) {
      sim.timeScale = 1.35;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 5);
      }
      return;
    }

    // Keep stationary violet ION STATIC cell at full intensity on East ILS
    if (sim.storms.length === 0) {
      spawnDrill5Storm(sim);
    } else {
      const s = sim.storms[0];
      s.x = D5_STORM_POS.x;
      s.y = D5_STORM_POS.y;
      s.vx = 0;
      s.vy = 0;
      s.ageSec = 5.0;
      s.intensity = 1.0;
      s.maxLifeSec = 9999;
    }

    // Loop pre-locked ATLAS-4 gliding safely & undamaged straight through violet ION STATIC!
    // Reset at x < 6.4 (right after exiting the storm west edge at x=6.3) so ATLAS-4's 3.0 NM
    // separation bubble stays strictly east of x=3.4 and NEVER pinches the east-of-PRIM-01 arc!
    let atlas4 = this.d5AtlasId !== null ? sim.getAircraftById(this.d5AtlasId) : undefined;
    if (!atlas4) {
      atlas4 = sim.spawnScenarioCraft('HEAVY', { ...D5_ATLAS_POS }, 270, {
        callsign: 'ATLAS-4',
        fuelSec: 180,
      });
      this.d5AtlasId = atlas4.id;
    }
    if (atlas4.x < 6.5 || atlas4.lockedTarget !== 'RWY_27' || Math.abs(atlas4.y) > 1.2) {
      resetCraftToPose(atlas4, D5_ATLAS_POS, 270, 180);
      atlas4.lockedTarget = 'RWY_27';
      atlas4.state = 'ESTABLISHED';
      atlas4.waypoints = [getRunwayFafNm('27'), getRunwayThresholdNm('27')];
    }

    let viper3 = this.d5ViperId !== null ? sim.getAircraftById(this.d5ViperId) : undefined;

    // Victory if VIPER-3 actually landed on PAD α!
    if (!viper3 && sim.landedCount >= 1) {
      this.stepCompleted = true;
      this.celebrateTimer = 1.6;
      this.clearCoach();
      sim.timeScale = 1.35;
      return;
    }

    if (!viper3) {
      viper3 = sim.spawnScenarioCraft('DROPSHIP', { ...D5_VIPER_POS }, D5_VIPER_HDG, {
        callsign: 'VIPER-3',
        fuelSec: 180,
      });
      this.d5ViperId = viper3.id;
    }

    // Keep uncontrollable PRIM-01 Bogey cruising smoothly across the west-central corridor
    let bogey = this.d5BogeyId !== null ? sim.bogeys.find((b) => b.id === this.d5BogeyId) : sim.bogeys[0];
    if (!bogey || bogey.y < -6.8 || bogey.x > 6.5) {
      const safeToRespawn =
        Math.hypot(viper3.x - D5_BOGEY_POS.x, viper3.y - D5_BOGEY_POS.y) >= 4.5;
      if (safeToRespawn) {
        this.resetDrill5Bogey(sim);
        bogey = sim.bogeys[0];
      }
    }

    // Calm reset on <3.0 NM CA with PRIM-01 or ATLAS-4 so player learns genuine 3 NM dodge!
    if (viper3.inConflict || sim.conflictActive) {
      resetCraftToPose(viper3, D5_VIPER_POS, D5_VIPER_HDG);
      this.resetDrill5Bogey(sim);
      sim.conflictActive = false;
      sim.conflictPairs = [];
      sim.minSeparationNm = 99;
      this.setCoach(
        'CONFLICT ALERT (<3.0 NM)! Arc VIPER-3 wide around PRIM-01 (<0.85 NM = crash) onto PAD α!',
        'amber',
        4.6
      );
      sim.timeScale = 0.42;
      return;
    }

    // Once VIPER-3 is locked onto PAD α, accelerate smoothly & complete once safely near/on PAD α!
    if (viper3.lockedTarget === 'PAD_ALPHA') {
      sim.timeScale = 1.55;
      const padPos = AIRFIELD_GEOMETRY.padAlpha.pos;
      const distToPad = Math.hypot(viper3.x - padPos.x, viper3.y - padPos.y);
      if (distToPad <= 2.3 || viper3.state === 'LANDING') {
        this.stepCompleted = true;
        this.celebrateTimer = 1.65;
        this.clearCoach();
        sim.timeScale = 1.35;
      }
      return;
    }

    // Boost tempo once the player has vectored VIPER-3 (state === 'VECTORING' or active waypoints)
    // so it briskly reaches R-118 / PRIM-01 (calm safety resets) or completes multi-waypoint arcs!
    const hasDrawnVector = viper3.waypoints.length > 0 && viper3.lockedTarget === null;
    const isPlayerVectored =
      (hasDrawnVector || viper3.state === 'VECTORING') && viper3.lockedTarget === null;
    sim.timeScale = isPlayerVectored ? 1.05 : 0.42;

    // Guard accidental hold lock
    if (viper3.assignedHoldFix !== null) {
      if (this.holdGuardTimer === 0) {
        this.setCoach(
          'VIPER-3 entered a hold — drag it around R-118 & PRIM-01 onto green PAD α!',
          'amber',
          4.5
        );
      }
      this.holdGuardTimer += dt;
      if (this.holdGuardTimer >= 4.5) {
        resetCraftToPose(viper3, D5_VIPER_POS, D5_VIPER_HDG);
        this.holdGuardTimer = 0;
      }
      return;
    }
    this.holdGuardTimer = 0;

    // Fast drift recovery ONLY after an un-snapped vector finishes (waypoints.length === 0)
    // or hits airspace edge — never cut short an in-progress vector toward R-118 / PRIM-01!
    const offEdge =
      Math.abs(viper3.x) > 12.2 || viper3.y > 9.5 || viper3.y < -10.5;
    const distFromSpawn = Math.hypot(viper3.x - D5_VIPER_POS.x, viper3.y - D5_VIPER_POS.y);
    if (!hasDrawnVector && viper3.lockedTarget === null && distFromSpawn > 2.2) {
      this.offCourseTimer += dt;
    } else {
      this.offCourseTimer = 0;
    }
    if (offEdge || this.offCourseTimer >= 9.0) {
      resetCraftToPose(viper3, D5_VIPER_POS, D5_VIPER_HDG);
      this.offCourseTimer = 0;
      this.setCoach(
        'Resetting VIPER-3 — draw an arc clear of red R-118 & PRIM-01 onto green PAD α!',
        'cyan',
        4.2
      );
    }
  }

  // ===========================================================================
  // DRILL 6/8 · DEPARTURES [D] & +300 GAP LAUNCH
  // ===========================================================================
  private updateDrill6(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim);

    if (this.stepCompleted) {
      sim.timeScale = 1.25;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 6);
      }
      return;
    }

    // Keep VIPER-9 queued & patient (cap waitSec at 14s so 38s delay penalty never interrupts training)
    if (sim.departureQueue.length === 0 && !this.d6DepartureCleared) {
      sim.queueDepartureNow({
        callsign: 'VIPER-9',
        kind: 'DROPSHIP',
        runway: '27',
      });
    }
    for (const dep of sim.departureQueue) {
      if (dep.waitSec > 14) dep.waitSec = 14;
      dep.urgent = false;
    }

    const launched = sim.aircraft.find((c) => c.isDeparture);
    if (this.d6DepartureCleared || (sim.departureQueue.length === 0 && launched)) {
      this.d6DepartureCleared = true;
      if (launched) {
        this.d6LaunchedCraftId = launched.id;
        this.d6LaunchedWithGap = Boolean(launched.gapLaunchEligible);
      }
      this.stepCompleted = true;
      this.celebrateTimer = 2.0;
      this.clearCoach();
      sim.timeScale = 1.25;
      return;
    }

    const atlas8 = this.d6AtlasId !== null ? sim.getAircraftById(this.d6AtlasId) : undefined;
    if (atlas8) {
      // Short final runs at brisk 1.8× tempo so ATLAS-8 touches down in ~4 real seconds!
      sim.timeScale = 1.8;
    } else {
      // ATLAS-8 touched down! Slow sim to 0.45× so the 6s GAP WINDOW lasts ~13 real seconds!
      sim.timeScale = 0.45;
    }
  }

  // ===========================================================================
  // DRILL 7/8 · EMERGENCIES: MEDEVAC EXPRESS & MAYDAY BINGO
  // ===========================================================================
  private updateDrill7(sim: ApproachSimulation, dt: number): void {
    if (this.stepCompleted) {
      sim.timeScale = 1.35;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        this.enterStep(sim, 7);
      }
      return;
    }

    const medevac = this.d7MedevacId !== null ? sim.getAircraftById(this.d7MedevacId) : undefined;
    const mayday = this.d7MaydayId !== null ? sim.getAircraftById(this.d7MaydayId) : undefined;

    // Safe training fuel clamp: let MAYDAY visibly count down in flashing red BINGO without EVER
    // flaming out/soft-locking (>= 6.5s floor), and keep MEDEVAC timer generous before lock!
    if (medevac) {
      if (medevac.fuelSec < 50) {
        medevac.fuelSec = 50;
        medevac.fuelPct = (50 / Math.max(1, medevac.maxFuelSec)) * 100;
        medevac.fuelStatus = 'NOMINAL';
      }
      if (medevac.lockedTarget === null && medevac.medevacExpressTimerSec < 12) {
        medevac.medevacExpressTimerSec = 22;
      }
      if (medevac.lockedTarget !== null) {
        this.d7MedevacDone = true;
      }
    } else if (this.d7MedevacId !== null) {
      // Landed cleanly!
      this.d7MedevacDone = true;
    }

    if (mayday) {
      if (mayday.fuelSec < 6.5) {
        mayday.fuelSec = 6.5;
        mayday.fuelPct = (6.5 / Math.max(1, mayday.maxFuelSec)) * 100;
        mayday.fuelStatus = 'BINGO';
      }
      if (mayday.lockedTarget !== null) {
        this.d7MaydayDone = true;
      }
    } else if (this.d7MaydayId !== null) {
      // Landed cleanly!
      this.d7MaydayDone = true;
    }

    if (this.d7MedevacDone && this.d7MaydayDone) {
      this.stepCompleted = true;
      this.celebrateTimer = 2.0;
      this.clearCoach();
      sim.timeScale = 1.35;
      return;
    }

    sim.timeScale = 0.2;

    // Guard against accidental hold locks on emergencies
    const heldEmergency =
      (medevac && medevac.assignedHoldFix !== null ? medevac : null) ??
      (mayday && mayday.assignedHoldFix !== null ? mayday : null);
    if (heldEmergency) {
      if (this.holdGuardTimer === 0) {
        this.setCoach(
          `${heldEmergency.callsign} is an EMERGENCY — drag it straight onto an open landing zone!`,
          'amber',
          4.4
        );
      }
      this.holdGuardTimer += dt;
      if (this.holdGuardTimer >= 4.5) {
        if (heldEmergency.id === this.d7MedevacId) {
          resetCraftToPose(heldEmergency, D7_MEDEVAC_POS, D7_MEDEVAC_HDG, 95);
        } else {
          resetCraftToPose(heldEmergency, D7_MAYDAY_POS, D7_MAYDAY_HDG, 28);
          heldEmergency.fuelSec = 28;
          heldEmergency.fuelStatus = 'BINGO';
        }
        this.holdGuardTimer = 0;
      }
      return;
    }
    this.holdGuardTimer = 0;

    // Calm off-course recovery if either drifts near edges unlocked
    if (
      medevac &&
      !this.d7MedevacDone &&
      (Math.abs(medevac.x) > 12.2 || Math.abs(medevac.y) > 10.5)
    ) {
      resetCraftToPose(medevac, D7_MEDEVAC_POS, D7_MEDEVAC_HDG, 95);
      this.setCoach('Resetting DUSTOFF-1 — drag onto PAD α or RWY 27 (any angle)!', 'cyan', 3.8);
    }
    if (
      mayday &&
      !this.d7MaydayDone &&
      (Math.abs(mayday.x) > 12.2 || Math.abs(mayday.y) > 11.2)
    ) {
      resetCraftToPose(mayday, D7_MAYDAY_POS, D7_MAYDAY_HDG, 28);
      mayday.fuelSec = 28;
      mayday.fuelStatus = 'BINGO';
      this.setCoach('Resetting MAYDAY-1 — drag onto CRADLE, RWY 27, or PAD α!', 'cyan', 3.8);
    }
  }

  // ===========================================================================
  // DRILL 8/8 · CROSSWIND RWY 36/18 & LIVE ATIS WIND FLIP (27 → 09)
  // ===========================================================================
  private updateDrill8(sim: ApproachSimulation, dt: number): void {
    topUpNominalFuel(sim);

    if (this.stepCompleted) {
      sim.timeScale = 1.25;
      this.celebrateTimer -= dt;
      if (this.celebrateTimer <= 0) {
        // Transition to separate Graduation Overlay (stepIndex === TOTAL_DRILL_STEPS = 8)!
        this.enterStep(sim, TOTAL_DRILL_STEPS);
      }
      return;
    }

    // Keep the 5-second ATIS Wind Flip counting down crisply in real time (~5s) even while sim is 0.28×!
    if (sim.pendingPrimaryRunway !== null && sim.runwayFlipCountdownSec > 0.05) {
      const realTimeBoost = dt * Math.max(0, 1 - sim.timeScale);
      sim.runwayFlipCountdownSec = Math.max(0.02, sim.runwayFlipCountdownSec - realTimeBoost);
    }

    let atlas =
      (this.d8AtlasId !== null ? sim.getAircraftById(this.d8AtlasId) : undefined) ??
      sim.aircraft.find((c) => c.kind === 'HEAVY');

    if (atlas && (atlas.lockedTarget === 'RWY_09' || atlas.lockedTarget === 'RWY_36')) {
      this.stepCompleted = true;
      this.celebrateTimer = 1.9;
      this.clearCoach();
      sim.timeScale = 1.25;
      return;
    }

    if (!atlas) {
      atlas = sim.spawnScenarioCraft('HEAVY', { ...D8_ATLAS_POS }, D8_ATLAS_HDG, {
        callsign: 'ATLAS-9',
        fuelSec: 180,
      });
      this.d8AtlasId = atlas.id;
      sim.timeScale = 0.28;
      return;
    }

    if (atlas.state === 'GO_AROUND') {
      sim.timeScale = 1.05;
      if (this.goAroundRecoverTimer === 0) {
        this.setCoach(
          'GO-AROUND! Intercept RWY 09 or Crosswind RWY 36 OUTSIDE the 5 NM FAF at <=45°.',
          'amber',
          4.2
        );
      }
      this.goAroundRecoverTimer += dt;
      if (this.goAroundRecoverTimer >= 1.4) {
        resetCraftToPose(atlas, D8_ATLAS_POS, D8_ATLAS_HDG);
        this.goAroundRecoverTimer = 0;
        sim.timeScale = 0.28;
      }
      return;
    }
    this.goAroundRecoverTimer = 0;
    sim.timeScale = 0.28;

    // Smart Hold is a valid tactic during a Wind Flip! Coach gently once flip completes.
    if (atlas.assignedHoldFix !== null) {
      if (sim.pendingPrimaryRunway !== null) {
        if (this.d8HoldAfterFlipTimer === 0) {
          this.setCoach(
            'Smart Hold active while wind flips! Once RWY 09 opens, drag ATLAS-9 onto RWY 09 or 36.',
            'cyan',
            4.5
          );
        }
      } else {
        this.d8HoldAfterFlipTimer += dt;
        if (this.d8HoldAfterFlipTimer >= 5.5) {
          resetCraftToPose(atlas, D8_ATLAS_POS, D8_ATLAS_HDG);
          this.d8HoldAfterFlipTimer = 0;
          this.setCoach(
            'RWY 09 & RWY 36 are open — drag ATLAS-9 outside 5 NM FAF onto either beam!',
            'cyan',
            4.2
          );
        }
      }
      return;
    }
    this.d8HoldAfterFlipTimer = 0;

    // Fast off-course recovery if ATLAS-9 drifts past both outer beams
    const driftedFar =
      atlas.x > 2.5 ||
      atlas.x < -12.5 ||
      atlas.y > 8.5 ||
      atlas.y < -10.5;
    if (atlas.waypoints.length > 0 && atlas.lockedTarget === null && sim.pendingPrimaryRunway === null) {
      this.offCourseTimer += dt;
    } else {
      this.offCourseTimer = 0;
    }
    if (driftedFar || this.offCourseTimer >= 8.0) {
      resetCraftToPose(atlas, D8_ATLAS_POS, D8_ATLAS_HDG);
      this.offCourseTimer = 0;
      this.setCoach(
        'Resetting ATLAS-9 — drag shallow (<=45°) onto RWY 09 (West) or RWY 36 (South) outer beam!',
        'cyan',
        4.2
      );
    }
  }

  public getOverlayState(sim: ApproachSimulation): ApproachTutorialOverlayState | null {
    if (!this.active) return null;

    // Separate Graduation Overlay (NOT numbered as a drill!)
    if (this.stepIndex >= TOTAL_DRILL_STEPS) {
      return {
        active: true,
        stepIndex: TOTAL_DRILL_STEPS,
        stepNumber: TOTAL_DRILL_STEPS,
        totalSteps: TOTAL_DRILL_STEPS,
        stepTag: 'CERTIFICATION COMPLETE',
        headline: 'QUALIFIED // READY FOR LIVE SHIFT',
        instruction:
          'All 8 RAPCON drills certified. Clean Mult climbs 1–5× (+0.25×/op); every 20 Clean Ops restores +1 ICC Seal.',
        subHint:
          'Press [P] Pause, [H] Controls, or arm 1979 CRT (1.5× Ranked Score) on the Briefing Screen.',
        guideArrows: [],
        highlightRings: [],
        graduated: true,
        graduationLockoutSec: this.getGraduationLockoutSec(),
        graduationManualOpen: this.graduationManualOpen,
      };
    }

    const baseHeader = {
      active: true,
      stepIndex: this.stepIndex,
      stepNumber: this.stepIndex + 1,
      totalSteps: TOTAL_DRILL_STEPS,
      canGoPrev: this.stepIndex > 0,
      canReset: true,
      confirmExitLivePending: this.confirmExitLivePending,
      coachBanner: this.coachBanner,
      coachTone: this.coachTone,
    };

    // DRILL 1/8 · BASIC VECTORING & VTOL PAD α
    if (this.stepIndex === 0) {
      const viper =
        (this.d1ViperId !== null ? sim.getAircraftById(this.d1ViperId) : undefined) ??
        sim.aircraft.find((c) => c.kind === 'DROPSHIP');
      const padPos = AIRFIELD_GEOMETRY.padAlpha.pos;

      if (this.stepCompleted) {
        return {
          ...baseHeader,
          stepTag: 'DRILL 1/8 · VECTORING & PAD α',
          headline: 'TOUCHDOWN! +350 & 1.25× CLEAN MULTIPLIER!',
          instruction:
            'VIPER-1 clear of the active! Clean landings build Clean Multiplier & Streak bonuses.',
          subHint:
            'Next: Heavy Ore Haulers require a shallow ILS localizer intercept outside 5 NM FAF.',
          guideArrows: [],
          highlightRings: [
            { posNm: { ...padPos }, radiusNm: 1.45, color: '#44ff88', label: '+350 · 1.25×' },
          ],
        };
      }

      const locked = Boolean(viper && (viper.lockedTarget === 'PAD_ALPHA' || viper.state === 'LANDING'));
      const viperPos: Vec2 = viper ? { x: viper.x, y: viper.y } : { ...D1_VIPER_POS };
      return {
        ...baseHeader,
        stepTag: 'DRILL 1/8 · VECTORING & PAD α',
        headline: locked
          ? 'PAD α LOCKED — WATCH VIPER-1 TOUCH DOWN!'
          : 'DRAG VIPER-1 ONTO VTOL PAD α',
        instruction: locked
          ? 'Locked green! VIPER-1 is descending onto PAD α for +350 and +0.25× Clean Multiplier.'
          : 'Hold LMB on VIPER-1 (or click its Flight Strip to locate) and drag onto green 360° PAD α.',
        subHint: locked
          ? 'Clean landings step your Clean Multiplier up (+0.25× per op, max 5.00×).'
          : 'UD-4 Dropships land on PAD α from any angle (+350 base · builds Clean Mult 1–5×).',
        highlightStripCraftId: !locked && viper ? viper.id : null,
        guideArrows: locked
          ? []
          : [
              {
                fromNm: viperPos,
                toNm: { ...padPos },
                color: '#44ff88',
                label: 'DRAG TO PAD α',
              },
            ],
        highlightRings: locked
          ? [{ posNm: { ...padPos }, radiusNm: 1.5, color: '#44ff88', label: 'PAD α LOCK' }]
          : [
              { posNm: viperPos, radiusNm: 1.35, color: '#44ff88', label: 'VIPER-1' },
              { posNm: { ...padPos }, radiusNm: 1.55, color: '#44ff88', label: '360° PAD α' },
            ],
      };
    }

    // DRILL 2/8 · HEAVY ILS LOCALIZER & GO-AROUND
    if (this.stepIndex === 1) {
      const atlas =
        (this.d2AtlasId !== null ? sim.getAircraftById(this.d2AtlasId) : undefined) ??
        sim.aircraft.find((c) => c.kind === 'HEAVY');

      if (this.stepCompleted) {
        return {
          ...baseHeader,
          stepTag: 'DRILL 2/8 · HEAVY ILS & GO-AROUND',
          headline: atlas?.textbookIlsAwarded
            ? 'TEXTBOOK 30° ILS LOCK (+250)!'
            : 'LOCKED GREEN! ESTABLISHED ON RWY 27!',
          instruction:
            'ATLAS-1 locked onto RWY 27 outside the 5 NM FAF and is tracking the glidepath down.',
          subHint:
            'Heavies turn slowly (26°/s) — paths auto-curve to each craft’s real minimum turn radius.',
          guideArrows: [],
          highlightRings: atlas
            ? [{ posNm: { x: atlas.x, y: atlas.y }, radiusNm: 1.45, color: '#44ff88', label: 'ILS LOCK' }]
            : [],
        };
      }

      const atlasPos: Vec2 = atlas ? { x: atlas.x, y: atlas.y } : { ...D2_ATLAS_POS };
      return {
        ...baseHeader,
        stepTag: 'DRILL 2/8 · HEAVY ILS & GO-AROUND',
        headline: 'INTERCEPT RWY 27 ILS OUTSIDE 5 NM FAF',
        instruction:
          'Drag ATLAS-1 into the green RWY 27 beam OUTSIDE the 5 NM FAF cross at <=45° until it snaps.',
        subHint:
          '12°–36° outside FAF earns +250 TEXTBOOK 30° ILS. >45° or inside FAF auto-waves off.',
        guideArrows: [
          {
            fromNm: atlasPos,
            toNm: { ...D2_TARGET_ILS },
            color: '#44ff88',
            label: '<=45° OUTSIDE FAF',
          },
        ],
        highlightRings: [
          { posNm: atlasPos, radiusNm: 1.35, color: '#ffbb44', label: 'ATLAS-1' },
          { posNm: { ...D2_TARGET_ILS }, radiusNm: 1.5, color: '#44ff88', label: 'OUTER ILS' },
        ],
      };
    }

    // DRILL 3/8 · SALVAGE CRADLE & SPEED CONTROL
    if (this.stepIndex === 2) {
      const tug =
        (this.d3TugId !== null ? sim.getAircraftById(this.d3TugId) : undefined) ??
        sim.aircraft.find((c) => c.kind === 'TUG');
      const cradlePos = AIRFIELD_GEOMETRY.salvageCradle.pos;
      const tugPos: Vec2 = tug ? { x: tug.x, y: tug.y } : { ...D3_TUG_POS };

      if (this.stepCompleted) {
        return {
          ...baseHeader,
          stepTag: 'DRILL 3/8 · CRADLE & SPEED CONTROL',
          headline: 'CRADLE LOCKED & SEQUENCED CLEANLY!',
          instruction:
            'RIG-4 is docked on the 240° SW gantry. Speed pills work anytime except flare or Ion Static.',
          subHint:
            'Next: 1-Click Vertical Stacked Holds (RMB / [W]) and Protected Safe Exits.',
          guideArrows: [],
          highlightRings: [
            { posNm: tugPos, radiusNm: 1.45, color: '#55eeff', label: 'CRADLE LOCK' },
          ],
        };
      }

      const headline = !this.d3SpeedDone && !this.d3CradleDone
        ? 'ADJUST SPEED & DOCK RIG-4 ON CRADLE'
        : !this.d3CradleDone
          ? 'SPEED SET! NOW DOCK RIG-4 ON CRADLE'
          : 'CRADLE LOCKED! NOW TEST SPEED CONTROL';
      const instruction = !this.d3SpeedDone && !this.d3CradleDone
        ? 'Change RIG-4 or ATLAS-2 speed (Scroll, [S]/[F], or Strip Pill), then drag RIG-4 to CRADLE.'
        : !this.d3CradleDone
          ? 'Drag RIG-4 from the NE into the cyan 240° SW CRADLE chute clear of ATLAS-2 on RWY 27.'
          : 'Hover RIG-4 or ATLAS-2 and press [S]/[F], scroll wheel, or click the Strip Speed Pill.';
      const subHint = !this.d3SpeedDone
        ? 'CRADLE (240° SW) never flips with wind — its chute crosses RWY 27 at (3.6, 0)!'
        : 'SLOW = 0.76× spd (0.85× fuel) · FAST = 1.22× spd (1.22× fuel).';

      return {
        ...baseHeader,
        stepTag: 'DRILL 3/8 · CRADLE & SPEED CONTROL',
        headline,
        instruction,
        subHint,
        highlightStripCraftId: !this.d3SpeedDone && tug ? tug.id : null,
        highlightSpeedCraftId: !this.d3SpeedDone && tug ? tug.id : null,
        guideArrows: !this.d3CradleDone
          ? [
              {
                fromNm: tugPos,
                toNm: { ...D3_CRADLE_CROSSING },
                color: '#55eeff',
                label: 'ENTER 240° CHUTE',
              },
            ]
          : [],
        highlightRings: [
          { posNm: tugPos, radiusNm: 1.35, color: '#55eeff', label: 'RIG-4 (TUG)' },
          ...(!this.d3CradleDone
            ? [{ posNm: { ...cradlePos }, radiusNm: 1.45, color: '#44ddbb', label: 'CRADLE 240°' }]
            : []),
        ],
      };
    }

    // DRILL 4/8 · STACKED HOLDS (RMB / [W]) & SAFE EXIT
    if (this.stepIndex === 3) {
      const mule = this.d4MuleId !== null ? sim.getAircraftById(this.d4MuleId) : undefined;
      const hawk = this.d4HawkId !== null ? sim.getAircraftById(this.d4HawkId) : undefined;
      const borea = getHoldingFixById('BOREA');
      const boreaOcc = sim.getFixStackOccupancy('BOREA');

      if (this.stepCompleted) {
        const exitedPos = mule ? { x: mule.x, y: mule.y } : { ...D4_EXIT_TARGET };
        return {
          ...baseHeader,
          stepTag: 'DRILL 4/8 · STACKED HOLDS & EXIT',
          headline: 'SAFE STACK EXIT! FL35·CLR UNDER FL45!',
          instruction:
            'MULE-2 kept FL35 vertical separation clear of BOREA while HAWK-2 orbited safely at FL45.',
          subHint: 'Next: Red Lethal R-118 & Bogeys vs Non-Lethal Violet ION STATIC.',
          guideArrows: [],
          highlightRings: [
            { posNm: exitedPos, radiusNm: 1.45, color: '#7ef0d0', label: 'FL35·CLR EXIT' },
          ],
        };
      }

      if (!this.d4HoldEntered) {
        const hawkEnroute = Boolean(hawk && hawk.assignedHoldFix === 'BOREA');
        const hawkPos: Vec2 = hawk ? { x: hawk.x, y: hawk.y } : { ...D4_HAWK_POS };
        return {
          ...baseHeader,
          stepTag: 'DRILL 4/8 · STACKED HOLDS & EXIT',
          headline: hawkEnroute
            ? 'HAWK-2 CLIMBING TO FL45 — JOINING BOREA...'
            : 'SMART HOLD HAWK-2 INTO BOREA (RMB / [W])',
          instruction: hawkEnroute
            ? 'Watch HAWK-2 enter BOREA at FL45 right above MULE-2 (FL35) with zero Conflict Alert!'
            : 'Right-click HAWK-2 (blip or Flight Strip) or hover & press [W] to stack at FL45.',
          subHint:
            'Fixes stack 3 ships at 3.5K/4.5K/5.5K ft (0 CA · 0.35× fuel once holding).',
          highlightStripCraftId: !hawkEnroute && hawk ? hawk.id : null,
          guideArrows: hawkEnroute
            ? []
            : [
                {
                  fromNm: hawkPos,
                  toNm: { ...borea.pos },
                  color: '#44eeff',
                  label: 'RMB / [W] → BOREA',
                },
              ],
          highlightRings: [
            ...(!hawkEnroute
              ? [{ posNm: hawkPos, radiusNm: 1.3, color: '#44eeff', label: 'HAWK-2' }]
              : []),
            {
              posNm: { ...borea.pos },
              radiusNm: 1.75,
              color: '#44eeff',
              label: `BOREA ${boreaOcc.count}/3`,
            },
          ],
        };
      }

      // Stage B: Drag MULE-2 safely out of BOREA
      const mulePos: Vec2 = mule ? { x: mule.x, y: mule.y } : { ...borea.pos };
      return {
        ...baseHeader,
        stepTag: 'DRILL 4/8 · STACKED HOLDS & EXIT',
        headline: 'STACK 2/3! DRAG MULE-2 OUT OF BOREA',
        instruction:
          'Drag off BOREA (>2 NM out) to pull lowest-fuel MULE-2 (FL35) onto a vector under HAWK-2.',
        subHint:
          'Exiting craft hold their altitude shelf (FL35·CLR) until clear — zero exit collision!',
        highlightStripCraftId: mule ? mule.id : null,
        guideArrows: [
          {
            fromNm: mulePos,
            toNm: { ...D4_EXIT_TARGET },
            color: '#7ef0d0',
            label: 'DRAG MULE-2 OUT',
          },
        ],
        highlightRings: [
          { posNm: mulePos, radiusNm: 1.45, color: '#7ef0d0', label: 'DRAG OFF (FL35)' },
          { posNm: { ...D4_EXIT_TARGET }, radiusNm: 1.4, color: '#44ff88', label: 'EXIT VECTOR' },
        ],
      };
    }

    // DRILL 5/8 · HAZARDS: RED R-118, VIOLET ION STATIC & PRIM-01 BOGEY
    if (this.stepIndex === 4) {
      const viper3 = this.d5ViperId !== null ? sim.getAircraftById(this.d5ViperId) : undefined;
      const bogey =
        (this.d5BogeyId !== null ? sim.bogeys.find((b) => b.id === this.d5BogeyId) : sim.bogeys[0]) ??
        null;
      const storm = sim.storms[0];
      const padPos = AIRFIELD_GEOMETRY.padAlpha.pos;

      if (this.stepCompleted) {
        return {
          ...baseHeader,
          stepTag: 'DRILL 5/8 · HAZARDS & BOGEYS',
          headline: 'CLEAN HAZARD AVOIDANCE! PAD α REACHED!',
          instruction:
            'VIPER-3 dodged R-118 & PRIM-01 while ATLAS-4 glided undamaged through violet ION STATIC!',
          subHint:
            'Pre-locked paths fly straight through violet Ion Static — only new commands are jammed.',
          guideArrows: [],
          highlightRings: [
            { posNm: { ...padPos }, radiusNm: 1.45, color: '#44ff88', label: 'CLEAR!' },
          ],
        };
      }

      const viperPos: Vec2 = viper3 ? { x: viper3.x, y: viper3.y } : { ...D5_VIPER_POS };
      const locked = Boolean(viper3 && viper3.lockedTarget === 'PAD_ALPHA');
      const rings: ApproachTutorialOverlayState['highlightRings'] = [
        {
          posNm: { ...AIRFIELD_GEOMETRY.restrictedZone.center },
          radiusNm: 2.8,
          color: '#ff4444',
          label: 'RED = LETHAL',
        },
        {
          posNm: storm ? { x: storm.x, y: storm.y } : { ...D5_STORM_POS },
          radiusNm: 2.4,
          color: '#b184ff',
          label: 'VIOLET = 0 DMG',
        },
      ];
      if (!locked) {
        rings.push(
          { posNm: viperPos, radiusNm: 1.3, color: '#44ff88', label: 'VIPER-3' },
          { posNm: { ...padPos }, radiusNm: 1.45, color: '#44ff88', label: 'PAD α' }
        );
      }
      if (bogey) {
        rings.push({
          posNm: { x: bogey.x, y: bogey.y },
          radiusNm: 1.6,
          color: '#ffbb44',
          label: 'PRIM-01 (3 NM SEP)',
        });
      }

      return {
        ...baseHeader,
        stepTag: 'DRILL 5/8 · HAZARDS & BOGEYS',
        headline: locked
          ? 'TRACKING TO PAD α — WATCH 3 NM SEPARATION!'
          : 'DODGE RED R-118 & PRIM-01 BOGEY TO PAD α',
        instruction:
          'Drag VIPER-3 clear of red R-118 & >=3 NM from PRIM-01 onto PAD α. Violet STATIC does 0 dmg!',
        subHint:
          'RED = LETHAL (R-118 -0.5×/2.8s Seal · <0.85 NM crash). VIOLET = comms jam only.',
        highlightRestrictedZone: true,
        guideArrows: [],
        highlightRings: rings,
      };
    }

    // DRILL 6/8 · DEPARTURES [D] & +300 GAP LAUNCH
    if (this.stepIndex === 5) {
      const holdPos = getRunwayHoldShortNm('27');
      const rwyStatus = sim.getDepartureRunwayStatus('27');
      const atlas8 = this.d6AtlasId !== null ? sim.getAircraftById(this.d6AtlasId) : undefined;
      const launched =
        (this.d6LaunchedCraftId !== null
          ? sim.getAircraftById(this.d6LaunchedCraftId)
          : undefined) ?? sim.aircraft.find((c) => c.isDeparture);
      const highlightInstrument: ApproachTutorialInstrumentSpotlight = 'DEP_QUEUE';

      if (this.stepCompleted) {
        return {
          ...baseHeader,
          stepTag: 'DRILL 6/8 · DEPARTURES & GAP LAUNCH',
          headline: this.d6LaunchedWithGap
            ? 'GAP LAUNCH (+300)! VIPER-9 AIRBORNE!'
            : 'CLEAN LAUNCH! VIPER-9 AIRBORNE!',
          instruction:
            'VIPER-9 is climbing out RWY 27! Remember: you can drag airborne departures to dodge traffic.',
          subHint: 'Next: Priority MEDEVAC Express (+800×) and MAYDAY BINGO Emergencies!',
          highlightDepartureButton: false,
          highlightInstrument: null,
          guideArrows: [],
          highlightRings: launched
            ? [
                {
                  posNm: { x: launched.x, y: launched.y },
                  radiusNm: 1.35,
                  color: '#55ffee',
                  label: this.d6LaunchedWithGap ? '+300 GAP!' : 'AIRBORNE',
                },
              ]
            : [],
        };
      }

      const busy = !rwyStatus.clear;
      return {
        ...baseHeader,
        stepTag: 'DRILL 6/8 · DEPARTURES & GAP LAUNCH',
        headline: busy
          ? 'HOLD! WAIT FOR ATLAS-8 TO CLEAR RWY 27'
          : rwyStatus.gapWindowActive
            ? 'GAP WINDOW (+300)! LAUNCH VIPER-9 [D]!'
            : 'FINAL CLEAR! LAUNCH VIPER-9 [D]!',
        instruction: busy
          ? 'Final is BUSY (amber). Wait ~4s for ATLAS-8 to land, then press [D] or click [CLEAR DEP]!'
          : 'Runway clear! Press [D], click [CLEAR DEP] (top-right), or click the RWY 27 DEP chevron.',
        subHint: busy
          ? 'Wait >38s docks -0.25× mult. Airborne departures can be dragged to dodge traffic!'
          : 'Clean dep = +450 (× mult), plus +300 GAP LAUNCH within 6s of touchdown!',
        highlightDepartureButton: !busy,
        highlightInstrument,
        guideArrows: [],
        highlightRings: [
          {
            posNm: holdPos,
            radiusNm: 1.35,
            color: busy ? '#ffbb44' : '#44ff88',
            label: busy ? 'HOLD SHORT (WAIT)' : 'CLICK / [D] LAUNCH',
          },
          ...(atlas8
            ? [
                {
                  posNm: { x: atlas8.x, y: atlas8.y },
                  radiusNm: 1.25,
                  color: '#ffbb44',
                  label: 'SHORT FINAL',
                },
              ]
            : []),
        ],
      };
    }

    // DRILL 7/8 · EMERGENCIES: MEDEVAC EXPRESS & MAYDAY BINGO
    if (this.stepIndex === 6) {
      const medevac = this.d7MedevacId !== null ? sim.getAircraftById(this.d7MedevacId) : undefined;
      const mayday = this.d7MaydayId !== null ? sim.getAircraftById(this.d7MaydayId) : undefined;
      const highlightInstrument: ApproachTutorialInstrumentSpotlight = 'SEALS';

      if (this.stepCompleted) {
        return {
          ...baseHeader,
          stepTag: 'DRILL 7/8 · MEDEVAC & MAYDAY BINGO',
          headline: 'BOTH EMERGENCIES CLEARED FOR LANDING!',
          instruction:
            'MEDEVAC (+800×) & MAYDAY (3× pts) inbound! Every 20 Clean Ops restores +1 ICC Safety Seal.',
          subHint: 'Next: Final Drill — Crosswind RWY 36/18 & Live ATIS Wind Reversal!',
          highlightInstrument,
          guideArrows: [],
          highlightRings: [],
        };
      }

      const guideArrows: ApproachTutorialOverlayState['guideArrows'] = [];
      const highlightRings: ApproachTutorialOverlayState['highlightRings'] = [];

      if (!this.d7MedevacDone && medevac) {
        guideArrows.push({
          fromNm: { x: medevac.x, y: medevac.y },
          toNm: { ...getRunwayThresholdNm('27') },
          color: '#55eeff',
          label: 'PAD α / ANY RWY',
        });
        highlightRings.push({
          posNm: { x: medevac.x, y: medevac.y },
          radiusNm: 1.35,
          color: '#55eeff',
          label: 'MEDEVAC (+800×)',
        });
      }
      if (!this.d7MaydayDone && mayday) {
        guideArrows.push({
          fromNm: { x: mayday.x, y: mayday.y },
          toNm: { ...AIRFIELD_GEOMETRY.salvageCradle.pos },
          color: '#ff5555',
          label: 'ANY OPEN ZONE',
        });
        highlightRings.push({
          posNm: { x: mayday.x, y: mayday.y },
          radiusNm: 1.4,
          color: '#ff5555',
          label: 'MAYDAY BINGO (3×)',
        });
      }

      const headline = !this.d7MedevacDone && !this.d7MaydayDone
        ? 'ROUTE MEDEVAC & MAYDAY BINGO TO OPEN ZONES'
        : !this.d7MaydayDone
          ? 'MEDEVAC LOCKED! NOW ROUTE MAYDAY-1!'
          : 'MAYDAY LOCKED! NOW ROUTE DUSTOFF-1!';
      const instruction = !this.d7MedevacDone && !this.d7MaydayDone
        ? 'Drag DUSTOFF-1 (MEDEVAC) to PAD α or RWY 27 (any angle), and MAYDAY-1 to ANY open zone!'
        : !this.d7MaydayDone
          ? 'Drag flashing red MAYDAY-1 (260 KT · 3× pts) onto CRADLE, RWY 27, or PAD α (any angle)!'
          : 'Drag DUSTOFF-1 (+800× in 25s, 0 penalty after) onto PAD α or RWY 27 (not Cradle)!';
      const subHint = !this.d7MedevacDone && !this.d7MaydayDone
        ? 'JOKER→BINGO→Flameout cracks 1 Seal (left). 20 Clean Ops restores +1 Seal!'
        : 'BINGO/MAYDAY landing with <=5s fuel earns +750 FUMES SAVE. Seal loss resets streak.';

      return {
        ...baseHeader,
        stepTag: 'DRILL 7/8 · MEDEVAC & MAYDAY BINGO',
        headline,
        instruction,
        subHint,
        highlightInstrument,
        highlightStripCraftId:
          !this.d7MaydayDone && mayday
            ? mayday.id
            : !this.d7MedevacDone && medevac
              ? medevac.id
              : null,
        guideArrows,
        highlightRings,
      };
    }

    // DRILL 8/8 · CROSSWIND RWY 36/18 & LIVE ATIS WIND FLIP
    const atlas9 =
      (this.d8AtlasId !== null ? sim.getAircraftById(this.d8AtlasId) : undefined) ??
      sim.aircraft.find((c) => c.kind === 'HEAVY');
    const flipping = sim.pendingPrimaryRunway !== null;
    const highlightInstrument: ApproachTutorialInstrumentSpotlight = 'WIND_ATIS';

    if (this.stepCompleted) {
      return {
        ...baseHeader,
        stepTag: 'DRILL 8/8 · CROSSWIND & WIND FLIP',
        headline: 'DUAL-RUNWAY OPS MASTERED — CERTIFIED!',
        instruction:
          'ATLAS-9 established on dual-runway ops! All 8 RAPCON qualification drills complete.',
        subHint: 'Opening Qualification Summary — ready for your Live Ranked Shift!',
        highlightInstrument,
        guideArrows: [],
        highlightRings: atlas9
          ? [{ posNm: { x: atlas9.x, y: atlas9.y }, radiusNm: 1.4, color: '#44ff88', label: 'CERTIFIED!' }]
          : [],
      };
    }

    const atlasPos: Vec2 = atlas9 ? { x: atlas9.x, y: atlas9.y } : { ...D8_ATLAS_POS };
    return {
      ...baseHeader,
      stepTag: 'DRILL 8/8 · CROSSWIND & WIND FLIP',
      headline: flipping
        ? `CROSSWIND RWY 36 OPEN — FLIP TO 09 (${Math.max(1, Math.ceil(sim.runwayFlipCountdownSec))}S)`
        : 'ATIS FLIP COMPLETE — SNAP TO RWY 09 OR 36!',
      instruction: flipping
        ? 'Watch the Wind Rose & ATIS flip RWY 27 → 09! Snap ATLAS-9 to RWY 36 now, or RWY 09 next.'
        : 'Wind shifted to 055°! Drag ATLAS-9 outside 5 NM FAF onto newly active RWY 09 or RWY 36.',
      subHint: flipping
        ? 'Closing RWY: <=2.5 NM DH lands; outer craft wave off. DELTA adds 2-Ship pairs (3.6 NM).'
        : 'DELTA+ also spawns paired 2-SHIP Dropships (3.6 NM apart) — split with speed or holds!',
      highlightInstrument,
      guideArrows: flipping
        ? []
        : [
            {
              fromNm: atlasPos,
              toNm: { ...D8_RWY09_ILS_TARGET },
              color: '#44ff88',
              label: 'RWY 09 ILS (<=45°)',
            },
          ],
      highlightRings: [
        { posNm: atlasPos, radiusNm: 1.35, color: '#ffbb44', label: 'ATLAS-9' },
        {
          posNm: { ...D8_RWY09_ILS_TARGET },
          radiusNm: 1.45,
          color: flipping ? '#ffbb44' : '#44ff88',
          label: flipping ? 'RWY 09 OPENING' : 'RWY 09 OUTER ILS',
        },
        {
          posNm: { ...D8_RWY36_ILS_TARGET },
          radiusNm: 1.45,
          color: '#55eeff',
          label: 'RWY 36 CROSSWIND',
        },
      ],
    };
  }
}
