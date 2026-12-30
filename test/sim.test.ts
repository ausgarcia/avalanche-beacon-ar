import { describe, expect, it } from 'vitest';
import {
  computeDipoleField,
  evaluateBeaconReading,
  generateDipoleFieldLoops,
  getHorizontalBasis,
  getHorizontalFluxTangent,
  traceLocalFluxSegment,
} from '../src/sim/dipole';
import {
  BEACON_BRANDS,
  BEACON_MODELS,
  BEACON_MODEL_LIST,
  SPACE_PRESETS,
  getModelsForBrand,
} from '../src/sim/models';
import { renderBeaconFace } from '../src/ui/beacons';
import {
  SearchSession,
  createSearchArea,
  getMaxValidMinSpawnDistance,
  gradeProbeError,
  spawnTransmitter,
} from '../src/sim/session';
import { computeStatsSummary, recordDrillIfOfficial, type OfficialDrillRecord } from '../src/sim/stats';
import type { Pose6DoF } from '../src/sim/types';

function makePose(x: number, y: number, z: number, yawRad = 0, groundY = 0): Pose6DoF {
  // Yaw around Y axis: q = (0, sin(yaw/2), 0, cos(yaw/2))
  return {
    position: { x, y, z },
    rotation: { x: 0, y: Math.sin(yawRad / 2), z: 0, w: Math.cos(yawRad / 2) },
    trackingState: 'SIMULATED',
    groundY,
  };
}

describe('dipole physics', () => {
  it('computes 1/r^3 decay along dipole axis', () => {
    const b1 = computeDipoleField({ x: 0, y: 0, z: -2 }, { x: 0, y: 0, z: 1 });
    const b2 = computeDipoleField({ x: 0, y: 0, z: -4 }, { x: 0, y: 0, z: 1 });
    const mag1 = Math.hypot(b1.x, b1.y, b1.z);
    const mag2 = Math.hypot(b2.x, b2.y, b2.z);
    expect(mag1 / mag2).toBeCloseTo(8, 3);
  });

  it('points straight ahead when facing directly toward a collinear transmitter', () => {
    const pose = makePose(0, 1.2, 0, 0, 0);
    const tx = {
      position: { x: 0, y: -0.8, z: -6 },
      surfacePosition: { x: 0, y: 0, z: -6 },
      dipoleAxis: { x: 0, y: 0, z: 1 },
      burialDepthM: 0.8,
      initialHorizontalDistanceM: 6,
    };
    const reading = evaluateBeaconReading(pose, tx, BEACON_MODELS.barryvox, 20);
    expect(reading.hasSignal).toBe(true);
    expect(Math.abs(reading.fluxBearingRad)).toBeLessThan(0.15);
    expect(reading.isUTurn).toBe(false);
  });

  it('triggers U-turn when facing away from transmitter', () => {
    const pose = makePose(0, 1.2, 0, Math.PI, 0);
    const tx = {
      position: { x: 0, y: -0.8, z: -6 },
      surfacePosition: { x: 0, y: 0, z: -6 },
      dipoleAxis: { x: 0, y: 0, z: 1 },
      burialDepthM: 0.8,
      initialHorizontalDistanceM: 6,
    };
    const reading = evaluateBeaconReading(pose, tx, BEACON_MODELS.barryvox, 20);
    expect(reading.hasSignal).toBe(true);
    expect(reading.isUTurn).toBe(true);
  });

  it('reports no signal outside effective signalRangeM', () => {
    const pose = makePose(0, 1.2, 0, 0, 0);
    const tx = {
      position: { x: 0, y: -1, z: -30 },
      surfacePosition: { x: 0, y: 0, z: -30 },
      dipoleAxis: { x: 1, y: 0, z: 0 },
      burialDepthM: 1,
      initialHorizontalDistanceM: 30,
    };
    const reading = evaluateBeaconReading(pose, tx, BEACON_MODELS.barryvox, 14);
    expect(reading.hasSignal).toBe(false);
    expect(reading.displayDistanceM).toBeNull();
  });

  it('switches to fine search below model threshold', () => {
    const pose = makePose(0, 0.3, -5.2, 0, 0);
    const tx = {
      position: { x: 0, y: -0.8, z: -6 },
      surfacePosition: { x: 0, y: 0, z: -6 },
      dipoleAxis: { x: 1, y: 0, z: 0 },
      burialDepthM: 0.8,
      initialHorizontalDistanceM: 6,
    };
    const reading = evaluateBeaconReading(pose, tx, BEACON_MODELS.tracker4, 15);
    expect(reading.hasSignal).toBe(true);
    expect(reading.isFineSearch).toBe(true);
  });

  it('extracts right-handed horizontal basis for identity pose', () => {
    const { forward, right } = getHorizontalBasis({ x: 0, y: 0, z: 0, w: 1 });
    expect(forward.z).toBeCloseTo(-1, 5);
    expect(right.x).toBeCloseTo(1, 5);
  });

  it('traces curved local flux segments and generates symmetric dipole field loops', () => {
    const tx = {
      position: { x: 0, y: -0.8, z: -6 },
      surfacePosition: { x: 0, y: 0, z: -6 },
      dipoleAxis: { x: 1, y: 0, z: 0 },
      burialDepthM: 0.8,
      initialHorizontalDistanceM: 6,
    };
    const seg = traceLocalFluxSegment({ x: 2, y: 0, z: -3 }, tx, 1.2, 0.3);
    expect(seg.points.length).toBeGreaterThanOrEqual(5);
    expect(Math.hypot(seg.tangent.x, seg.tangent.z)).toBeCloseTo(1, 4);

    const loops = generateDipoleFieldLoops(tx, 6);
    expect(loops.length).toBe(6); // 3 shells x 2 sides
    for (const loop of loops) {
      expect(loop.length).toBeGreaterThan(20);
      expect(loop[0].y).toBe(0);
    }
  });

  it('orients horizontal flux tangents toward the surface burial even for tilted buried dipoles', () => {
    const tx = {
      position: { x: 0, y: -1.4, z: -4 },
      surfacePosition: { x: 0, y: 0, z: -4 },
      dipoleAxis: { x: 0.927, y: 0.375, z: 0 }, // ~22 deg tilt
      burialDepthM: 1.4,
      initialHorizontalDistanceM: 4,
    };
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
      for (const radius of [0.4, 0.8, 1.5, 3.0]) {
        const p = {
          x: tx.surfacePosition.x + Math.cos(angle) * radius,
          y: 0,
          z: tx.surfacePosition.z + Math.sin(angle) * radius,
        };
        const tan = getHorizontalFluxTangent(p, tx);
        const dx = tx.surfacePosition.x - p.x;
        const dz = tx.surfacePosition.z - p.z;
        expect(tan.x * dx + tan.z * dz).toBeGreaterThanOrEqual(-1e-6);
      }
    }

    // Debrief field loops must follow the same buried, tilted dipole field as Easy Mode
    const loops = generateDipoleFieldLoops(tx, 6);
    expect(loops.length).toBe(6);
    for (const loop of loops) {
      expect(loop.length).toBeGreaterThan(10);
      const midIdx = Math.floor(loop.length / 2);
      const p0 = loop[midIdx - 1];
      const p1 = loop[midIdx + 1];
      const chordLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const cx = (p1.x - p0.x) / chordLen;
      const cz = (p1.z - p0.z) / chordLen;
      const tan = getHorizontalFluxTangent(loop[midIdx], tx);
      expect(Math.abs(cx * tan.x + cz * tan.z)).toBeGreaterThan(0.98);
    }
  });
});

describe('session spawning and probing', () => {
  it('spawns transmitter inside area and >= minSpawnDistanceM across many trials', () => {
    const startPose = makePose(0, 1.2, 0, 0, 0);
    for (const preset of Object.values(SPACE_PRESETS)) {
      const area = createSearchArea(startPose, preset);
      for (let i = 0; i < 40; i++) {
        const tx = spawnTransmitter(area, preset);
        expect(tx.initialHorizontalDistanceM).toBeGreaterThanOrEqual(preset.minSpawnDistanceM - 0.05);
        expect(Math.abs(tx.surfacePosition.x)).toBeLessThanOrEqual(preset.widthM / 2 + 1e-6);
        expect(tx.surfacePosition.z).toBeLessThanOrEqual(0.01);
        expect(tx.surfacePosition.z).toBeGreaterThanOrEqual(-preset.lengthM - 1e-6);
      }
    }
  });

  it('honors max valid minSpawnDistance in a compact 3x3m custom space', () => {
    const startPose = makePose(0, 1.2, 0, 0, 0);
    const maxMin = getMaxValidMinSpawnDistance(3, 3);
    const custom = {
      presetId: 'custom' as const,
      label: 'Custom',
      fidelity: 'Custom',
      widthM: 3,
      lengthM: 3,
      minSpawnDistanceM: maxMin,
      signalRangeM: 10,
      burialDepthMinM: 0.4,
      burialDepthMaxM: 0.8,
    };
    const area = createSearchArea(startPose, custom);
    for (let i = 0; i < 40; i++) {
      const tx = spawnTransmitter(area, custom);
      expect(tx.initialHorizontalDistanceM).toBeGreaterThanOrEqual(maxMin - 1e-6);
    }
  });

  it('grades probe error accurately', () => {
    expect(gradeProbeError(0.2)).toBe('strike');
    expect(gradeProbeError(0.5)).toBe('strike');
    expect(gradeProbeError(0.85)).toBe('close');
    expect(gradeProbeError(1.5)).toBe('miss');
  });

  it('records breadcrumbs and evaluates final probe distance', () => {
    const start = makePose(0, 1.2, 0, 0, 0);
    const session = new SearchSession(start, SPACE_PRESETS.fine, () => 0.5, 1000);
    session.recordStep(makePose(0, 1.2, -1, 0, 0), 3.0, 3000);
    session.recordStep(makePose(0, 1.2, -2, 0, 0), 2.0, 5000);

    const txSurf = session.transmitter.surfacePosition;
    const result = session.probe(makePose(txSurf.x + 0.3, 1.2, txSurf.z, 0, 0), 8000);
    expect(result.horizontalErrorM).toBeCloseTo(0.3, 3);
    expect(result.grade).toBe('strike');
    expect(result.elapsedSec).toBeCloseTo(7, 3);
    expect(result.breadcrumbs.length).toBeGreaterThanOrEqual(3);
  });

  it('maps every beacon brand to valid models and renders all 9 beacon UIs', () => {
    expect(BEACON_MODEL_LIST.length).toBe(9);
    const totalFromBrands = BEACON_BRANDS.reduce(
      (sum, b) => sum + getModelsForBrand(b.id).length,
      0
    );
    expect(totalFromBrands).toBe(BEACON_MODEL_LIST.length);

    const sampleReading = {
      hasSignal: true,
      displayDistanceM: 4.2,
      trueSlantDistanceM: 4.3,
      trueHorizontalDistanceM: 4.1,
      fluxBearingRad: 0.3,
      isUTurn: false,
      isFineSearch: false,
      signalStrength: 0.65,
      beepIntervalMs: 360,
    };
    for (const model of BEACON_MODEL_LIST) {
      const html = renderBeaconFace(model.id, sampleReading, 4.2);
      expect(html).toContain('beacon-housing');
    }
  });

  it('gives Classic Analog F1 a directional sweep peak and steady 1 Hz pulse cadence', () => {
    const tx = {
      position: { x: 0, y: -0.8, z: -5 },
      surfacePosition: { x: 0, y: 0, z: -5 },
      dipoleAxis: { x: 0, y: 0, z: 1 },
      burialDepthM: 0.8,
      initialHorizontalDistanceM: 5,
    };
    const aligned = evaluateBeaconReading(makePose(0, 1.2, 0, 0, 0), tx, BEACON_MODELS.analog_f1, 15);
    const perp = evaluateBeaconReading(makePose(0, 1.2, 0, Math.PI / 2, 0), tx, BEACON_MODELS.analog_f1, 15);
    expect(aligned.signalStrength).toBeGreaterThan(perp.signalStrength * 2);
    expect(aligned.beepIntervalMs).toBe(1000);
    expect(perp.beepIntervalMs).toBe(1000);
  });

  it('tracks official drill stats and excludes Easy Mode runs', () => {
    const base: OfficialDrillRecord = {
      timestampMs: 1000,
      dateKey: '2026-12-30',
      modelId: 'barryvox',
      spaceLabel: '15×15m',
      horizontalErrorM: 0.3,
      elapsedSec: 25,
      grade: 'strike',
    };

    // Easy Mode drill must NOT be recorded
    const ignored = recordDrillIfOfficial([], base, true);
    expect(ignored.counted).toBe(false);
    expect(ignored.history).toHaveLength(0);

    // Official drills (Easy Mode off) accumulate accurately
    let hist: OfficialDrillRecord[] = [];
    hist = recordDrillIfOfficial(hist, { ...base, horizontalErrorM: 0.4, elapsedSec: 30, grade: 'strike' }, false).history;
    hist = recordDrillIfOfficial(hist, { ...base, horizontalErrorM: 0.2, elapsedSec: 20, grade: 'strike' }, false).history;
    hist = recordDrillIfOfficial(hist, { ...base, horizontalErrorM: 0.8, elapsedSec: 40, grade: 'close' }, false).history;
    hist = recordDrillIfOfficial(
      hist,
      { ...base, dateKey: '2026-12-29', horizontalErrorM: 1.4, elapsedSec: 50, grade: 'miss' },
      false
    ).history;

    const summary = computeStatsSummary(hist, '2026-12-30');
    expect(summary.totalDrills).toBe(4);
    expect(summary.drillsToday).toBe(3);
    expect(summary.bestProbeM).toBeCloseTo(0.2, 4);
    expect(summary.avgProbeM).toBeCloseTo(0.7, 4);
    expect(summary.strikeCount).toBe(2);
    expect(summary.closeCount).toBe(1);
    expect(summary.missCount).toBe(1);
    expect(summary.strikeRatePct).toBe(50);
    expect(summary.hitRatePct).toBe(75);
    expect(summary.avgTimeSec).toBeCloseTo(35, 4);
    expect(summary.bestTimeSec).toBeCloseTo(20, 4);
    expect(summary.bestStrikeTimeSec).toBeCloseTo(20, 4);
    expect(summary.totalTimeSec).toBeCloseTo(140, 4);
    expect(summary.bestStrikeStreak).toBe(2);
    expect(summary.currentStrikeStreak).toBe(0);
  });

  it('provides 50m/100m/200m strip presets with ARCore vs Joystick mode recommendations', () => {
    expect(SPACE_PRESETS.fine.recommendedMode).toBe('arcore');
    expect(SPACE_PRESETS.coarse_fine.recommendedMode).toBe('arcore');
    expect(SPACE_PRESETS.full.recommendedMode).toBe('either');
    expect(SPACE_PRESETS.strip_50.lengthM).toBeGreaterThanOrEqual(50);
    expect(SPACE_PRESETS.strip_50.recommendedMode).toBe('joystick');
    expect(SPACE_PRESETS.strip_100.lengthM).toBe(100);
    expect(SPACE_PRESETS.strip_100.recommendedMode).toBe('joystick');
    expect(SPACE_PRESETS.strip_200.lengthM).toBe(200);
    expect(SPACE_PRESETS.strip_200.recommendedMode).toBe('joystick');
  });

  it('supports multi-burial probe-and-mark flow and companion searchers', () => {
    const start = makePose(0, 1.2, 0, 0, 0);
    const session = new SearchSession(
      start,
      SPACE_PRESETS.strip_50,
      Math.random,
      1000,
      { burialCount: 2, searcherCount: 3 }
    );
    expect(session.transmitters).toHaveLength(2);
    expect(session.getCompanions()).toHaveLength(2);
    expect(session.getMultiInfo()).toEqual({ total: 2, unmarked: 2, marked: 0 });

    // Step companions forward and confirm they advance along strip lanes
    session.stepCompanions(1.0, 2000);
    const c0 = session.getCompanions()[0];
    expect(c0.breadcrumbs.length).toBeGreaterThanOrEqual(1);

    // Probe & mark first burial
    const tx0 = session.transmitters[0].surfacePosition;
    const firstOutcome = session.probeOrMark(makePose(tx0.x + 0.2, 1.2, tx0.z, 0, 0), 5000);
    expect(firstOutcome.finished).toBe(false);
    if (!firstOutcome.finished) {
      expect(firstOutcome.remaining).toBe(1);
    }
    expect(session.getMultiInfo()).toEqual({ total: 2, unmarked: 1, marked: 1 });

    // Probe final burial
    const tx1 = session.transmitters[1].surfacePosition;
    const finalOutcome = session.probeOrMark(makePose(tx1.x + 0.4, 1.2, tx1.z, 0, 0), 10000);
    expect(finalOutcome.finished).toBe(true);
    if (finalOutcome.finished) {
      expect(finalOutcome.result.burialProbes).toHaveLength(2);
      expect(finalOutcome.result.horizontalErrorM).toBeCloseTo(0.3, 2);
    }
  });

  it('blanks Regular mode readings when stationary and refreshes on active flux movement', () => {
    const start = makePose(0, 1.2, 0, 0, 0);
    const session = new SearchSession(start, SPACE_PRESETS.fine, () => 0.5, 1000);
    const sample = {
      hasSignal: true,
      displayDistanceM: 3.4,
      trueSlantDistanceM: 3.5,
      trueHorizontalDistanceM: 3.3,
      fluxBearingRad: 0.1,
      isUTurn: false,
      isFineSearch: false,
      signalStrength: 0.7,
      beepIntervalMs: 380,
    };

    // Standing still at start: no flux change -> blanked
    const still0 = session.applyMotionGate(start, sample, 1200);
    expect(still0.hasSignal).toBe(false);
    expect(still0.isStationary).toBe(true);
    expect(still0.displayDistanceM).toBeNull();

    // Active movement -> shows live reading
    const moved = makePose(0, 1.2, -0.25, 0, 0);
    const movingRes = session.applyMotionGate(moved, sample, 1500);
    expect(movingRes.hasSignal).toBe(true);
    expect(movingRes.displayDistanceM).toBe(3.4);

    // Still within 1.4s pulse hold window -> still visible
    const heldRes = session.applyMotionGate(moved, sample, 2500);
    expect(heldRes.hasSignal).toBe(true);

    // Stationary past hold window -> blanks again
    const expiredRes = session.applyMotionGate(moved, sample, 3500);
    expect(expiredRes.hasSignal).toBe(false);
    expect(expiredRes.isStationary).toBe(true);
  });

  it('keeps all BCA Tracker 4 directional LEDs off during fine/bracket search', () => {
    const fineReading = {
      hasSignal: true,
      displayDistanceM: 1.3,
      trueSlantDistanceM: 1.4,
      trueHorizontalDistanceM: 1.2,
      fluxBearingRad: 2.8,
      isUTurn: true,
      isFineSearch: true,
      signalStrength: 0.92,
      beepIntervalMs: 140,
    };
    const html = renderBeaconFace('tracker4', fineReading, 1.2);
    expect(html).not.toMatch(/t4-led[^"]* on/);
    expect(html).toContain('FINE SEARCH — BRACKET');

    // In coarse U-turn, never lights both far-l and far-r simultaneously
    const coarseUTurn = { ...fineReading, displayDistanceM: 6.5, isFineSearch: false };
    const coarseHtml = renderBeaconFace('tracker4', coarseUTurn, 6.5);
    const onCount = (coarseHtml.match(/t4-led[^"]* on/g) || []).length;
    expect(onCount).toBe(1);
  });
});
