import {
  computeDipoleField,
  getHorizontalBasis,
  getHorizontalFluxTangent,
  length,
  normalize,
  sub,
  traceLocalFluxSegment,
} from './dipole';
import type {
  BeaconReading,
  BurialProbeRecord,
  CompanionSearcher,
  DiscoveredFieldSample,
  Pose6DoF,
  ProbeGrade,
  ProbeResult,
  ScenarioConfig,
  SpaceConfig,
  SpawnedTransmitter,
  Vec3,
} from './types';

export interface SearchAreaBounds {
  /** World-space origin where the user started */
  origin: Vec3;
  /** Ground plane Y coordinate */
  groundY: number;
  /** Horizontal forward unit vector of the area */
  forward: Vec3;
  /** Horizontal right unit vector of the area */
  right: Vec3;
  widthM: number;
  lengthM: number;
  /** 4 corners of the search area on the ground plane (BL, BR, TR, TL) */
  corners: [Vec3, Vec3, Vec3, Vec3];
}

export function createSearchArea(startPose: Pose6DoF, config: SpaceConfig): SearchAreaBounds {
  const { forward, right } = getHorizontalBasis(startPose.rotation);
  const origin: Vec3 = {
    x: startPose.position.x,
    y: startPose.groundY,
    z: startPose.position.z,
  };

  const halfW = config.widthM / 2;
  const len = config.lengthM;

  const pt = (rOff: number, fOff: number): Vec3 => ({
    x: origin.x + right.x * rOff + forward.x * fOff,
    y: startPose.groundY,
    z: origin.z + right.z * rOff + forward.z * fOff,
  });

  // Area extends forward from the user's starting edge (with 0.5m behind so user stands inside edge)
  const corners: [Vec3, Vec3, Vec3, Vec3] = [
    pt(-halfW, 0),
    pt(halfW, 0),
    pt(halfW, len),
    pt(-halfW, len),
  ];

  return {
    origin,
    groundY: startPose.groundY,
    forward,
    right,
    widthM: config.widthM,
    lengthM: config.lengthM,
    corners,
  };
}

/**
 * Returns the largest 0.5m-step minimum spawn distance that fits reliably inside
 * the usable interior of a widthM x lengthM open space.
 */
export function getMaxValidMinSpawnDistance(widthM: number, lengthM: number): number {
  const edgeMargin = Math.min(0.4, widthM * 0.08, lengthM * 0.08);
  const usableHalfW = Math.max(0.25, widthM / 2 - edgeMargin);
  const usableLen = Math.max(0.5, lengthM - edgeMargin);
  const maxPossibleDist = Math.hypot(usableHalfW, usableLen);
  return Math.max(0.5, Math.floor(maxPossibleDist * 0.92 * 2) / 2);
}

/**
 * Randomly spawn a buried beacon inside the open space at >= minSpawnDistanceM
 * from the user's starting position.
 */
export function spawnTransmitter(
  area: SearchAreaBounds,
  config: SpaceConfig,
  rng: () => number = Math.random
): SpawnedTransmitter {
  const edgeMargin = Math.min(0.4, area.widthM * 0.08, area.lengthM * 0.08);
  const usableHalfW = Math.max(0.25, area.widthM / 2 - edgeMargin);
  const usableLen = Math.max(0.5, area.lengthM - edgeMargin);

  // Max possible horizontal distance inside usable rectangle from (0, 0)
  const maxPossibleDist = Math.hypot(usableHalfW, usableLen);
  const effectiveMinDist = Math.min(config.minSpawnDistanceM, maxPossibleDist);

  let chosenR = 0;
  let chosenF = usableLen;
  let found = false;

  for (let attempt = 0; attempt < 200; attempt++) {
    const rOff = (rng() * 2 - 1) * usableHalfW;
    const fOff = edgeMargin + rng() * (usableLen - edgeMargin);
    const dist = Math.hypot(rOff, fOff);
    if (dist >= effectiveMinDist) {
      chosenR = rOff;
      chosenF = fOff;
      found = true;
      break;
    }
  }

  if (!found) {
    // Deterministic fallback along the far edge guaranteeing distance >= effectiveMinDist
    const side = rng() < 0.5 ? -1 : 1;
    chosenF = usableLen;
    const requiredR = Math.sqrt(Math.max(0, effectiveMinDist * effectiveMinDist - chosenF * chosenF));
    chosenR = side * Math.min(usableHalfW, requiredR + (usableHalfW - requiredR) * rng());
  }

  const burialDepthM =
    config.burialDepthMinM +
    rng() * Math.max(0, config.burialDepthMaxM - config.burialDepthMinM);

  const surfaceX = area.origin.x + area.right.x * chosenR + area.forward.x * chosenF;
  const surfaceZ = area.origin.z + area.right.z * chosenR + area.forward.z * chosenF;

  const surfacePosition: Vec3 = {
    x: surfaceX,
    y: area.groundY,
    z: surfaceZ,
  };
  const position: Vec3 = {
    x: surfaceX,
    y: area.groundY - burialDepthM,
    z: surfaceZ,
  };

  // Random 3D dipole axis (mostly horizontal, +/- 35 deg tilt)
  const azim = rng() * Math.PI * 2;
  const elev = (rng() * 2 - 1) * ((35 * Math.PI) / 180);
  const dipoleAxis = normalize({
    x: Math.cos(elev) * Math.cos(azim),
    y: Math.sin(elev),
    z: Math.cos(elev) * Math.sin(azim),
  });

  return {
    position,
    surfacePosition,
    dipoleAxis,
    burialDepthM,
    initialHorizontalDistanceM: Math.hypot(chosenR, chosenF),
  };
}

/**
 * Spawn 1..3 buried transmitters inside the open space, keeping them well separated
 * from each other and at >= minSpawnDistanceM from the user's starting position.
 */
export function spawnTransmitters(
  area: SearchAreaBounds,
  config: SpaceConfig,
  count: number,
  rng: () => number = Math.random
): SpawnedTransmitter[] {
  const safeCount = Math.max(1, Math.min(3, Math.round(count)));
  const minSeparationM = Math.min(4.5, Math.max(1.5, Math.min(area.widthM, area.lengthM) * 0.28));
  const result: SpawnedTransmitter[] = [];

  for (let i = 0; i < safeCount; i++) {
    let best: SpawnedTransmitter | null = null;
    let bestMinDist = -1;
    for (let attempt = 0; attempt < 60; attempt++) {
      const candidate = spawnTransmitter(area, config, rng);
      if (result.length === 0) {
        best = candidate;
        break;
      }
      const nearest = result.reduce((minD, other) => {
        const d = Math.hypot(
          candidate.surfacePosition.x - other.surfacePosition.x,
          candidate.surfacePosition.z - other.surfacePosition.z
        );
        return Math.min(minD, d);
      }, Infinity);
      if (nearest >= minSeparationM) {
        best = candidate;
        break;
      }
      if (nearest > bestMinDist) {
        bestMinDist = nearest;
        best = candidate;
      }
    }
    if (best) result.push(best);
  }
  return result;
}

export function gradeProbeError(horizontalErrorM: number): ProbeGrade {
  if (horizontalErrorM <= 0.5) return 'strike';
  if (horizontalErrorM <= 1.0) return 'close';
  return 'miss';
}

export class SearchSession {
  readonly area: SearchAreaBounds;
  /** Primary (first) transmitter, preserved for single-burial callers */
  readonly transmitter: SpawnedTransmitter;
  /** All spawned buried transmitters (1..3) */
  readonly transmitters: SpawnedTransmitter[];
  readonly config: SpaceConfig;
  readonly scenario: ScenarioConfig;
  readonly startedAtMs: number;

  private markedIndices = new Set<number>();
  private burialProbes: BurialProbeRecord[] = [];
  private companions: CompanionSearcher[] = [];
  private companionForwardProgress: number[] = [];
  private companionDirSign: number[] = [];
  private latestCallout: { text: string; atMs: number } | null = null;

  private breadcrumbs: Vec3[] = [];
  private discoveredFieldSamples: DiscoveredFieldSample[] = [];
  private pathLengthM = 0;
  private signalAcquiredSec: number | null = null;
  private lowestReadingM: number | null = null;
  private lastMotionPos: Vec3;
  private lastMotionForward: Vec3;
  private lastMotionMs = 0;

  constructor(
    startPose: Pose6DoF,
    config: SpaceConfig,
    rng: () => number = Math.random,
    nowMs = Date.now(),
    scenario: ScenarioConfig = { burialCount: 1, searcherCount: 1 }
  ) {
    this.config = config;
    this.scenario = {
      burialCount: scenario.burialCount,
      searcherCount: scenario.searcherCount,
    };
    this.area = createSearchArea(startPose, config);
    this.transmitters = spawnTransmitters(this.area, config, this.scenario.burialCount, rng);
    this.transmitter = this.transmitters[0];
    this.startedAtMs = nowMs;
    this.lastMotionPos = { ...startPose.position };
    this.lastMotionForward = getHorizontalBasis(startPose.rotation).forward;
    this.breadcrumbs.push({
      x: startPose.position.x,
      y: startPose.groundY,
      z: startPose.position.z,
    });

    this.initCompanions();
  }

  /**
   * Real avalanche beacons only refresh distance & direction when there is active flux change
   * (moving or sweeping the transceiver). In Regular mode, if stationary past the 1.4s pulse hold
   * window, blank the reading until the user moves or sweeps again.
   */
  applyMotionGate(pose: Pose6DoF, reading: BeaconReading, nowMs = Date.now(), holdWindowMs = 1400): BeaconReading {
    const moveDist = Math.hypot(
      pose.position.x - this.lastMotionPos.x,
      pose.position.y - this.lastMotionPos.y,
      pose.position.z - this.lastMotionPos.z
    );
    const curFwd = getHorizontalBasis(pose.rotation).forward;
    const fwdDot = Math.max(
      -1,
      Math.min(
        1,
        curFwd.x * this.lastMotionForward.x +
          curFwd.y * this.lastMotionForward.y +
          curFwd.z * this.lastMotionForward.z
      )
    );
    const rotRad = Math.acos(fwdDot);

    if (moveDist >= 0.035 || rotRad >= 0.045) {
      this.lastMotionPos = { ...pose.position };
      this.lastMotionForward = curFwd;
      this.lastMotionMs = nowMs;
    }

    const hasFluxChange = this.lastMotionMs > 0 && nowMs - this.lastMotionMs <= holdWindowMs;
    if (hasFluxChange) {
      return reading;
    }
    return {
      ...reading,
      hasSignal: false,
      displayDistanceM: null,
      isUTurn: false,
      isFineSearch: false,
      signalStrength: 0,
      beepIntervalMs: null,
      isStationary: true,
    };
  }

  private initCompanions(): void {
    const count = this.scenario.searcherCount;
    if (count <= 1) return;

    const laneOffsets =
      count === 2
        ? [this.area.widthM * 0.28]
        : [-this.area.widthM * 0.3, this.area.widthM * 0.3];

    laneOffsets.forEach((laneOffset, idx) => {
      const startPos: Vec3 = {
        x: this.area.origin.x + this.area.right.x * laneOffset,
        y: this.area.groundY,
        z: this.area.origin.z + this.area.right.z * laneOffset,
      };
      this.companions.push({
        id: idx + 2,
        label: `Searcher ${idx + 2}`,
        laneXOffsetM: laneOffset,
        position: { ...startPos },
        headingRad: 0,
        phase: 'strip',
        targetIndex: null,
        lastCallout: `Running ${laneOffset < 0 ? 'left' : 'right'} strip lane`,
        breadcrumbs: [{ ...startPos }],
      });
      this.companionForwardProgress.push(0);
      this.companionDirSign.push(1);
    });
  }

  updateGroundY(groundY: number): void {
    if (Math.abs(groundY - this.area.groundY) < 0.02) return;
    this.area.groundY = groundY;
    this.area.origin.y = groundY;
    for (const corner of this.area.corners) {
      corner.y = groundY;
    }
    for (const tx of this.transmitters) {
      tx.surfacePosition.y = groundY;
      tx.position.y = groundY - tx.burialDepthM;
    }
    for (const crumb of this.breadcrumbs) {
      crumb.y = groundY;
    }
    for (const sample of this.discoveredFieldSamples) {
      sample.position.y = groundY;
      for (const pt of sample.segment) {
        pt.y = groundY;
      }
    }
    for (const c of this.companions) {
      c.position.y = groundY;
      for (const pt of c.breadcrumbs) {
        pt.y = groundY;
      }
    }
  }

  /**
   * Returns the closest unmarked transmitter to the given pose (strongest 457 kHz signal),
   * or falls back to the first transmitter if all are marked.
   */
  /**
   * Returns the unmarked transmitter with the strongest 457 kHz dipole field
   * (lowest field-inverted effective distance, matching evaluateBeaconReading),
   * or falls back to the first transmitter if all are marked.
   */
  getActiveTransmitter(pose: Pose6DoF): { transmitter: SpawnedTransmitter; index: number } {
    let bestIdx = 0;
    let bestEffectiveDist = Infinity;
    for (let i = 0; i < this.transmitters.length; i++) {
      if (this.markedIndices.has(i)) continue;
      const tx = this.transmitters[i];
      const r = sub(pose.position, tx.position);
      const slant = length(r);
      const bMag = length(computeDipoleField(r, tx.dipoleAxis));
      const fieldDist = bMag > 1e-12 ? Math.pow(1 / bMag, 1 / 3) * 1.12 : slant;
      const blend = Math.min(1, slant / 4.0);
      const effectiveDist = slant * (1 - blend) + fieldDist * blend;
      if (effectiveDist < bestEffectiveDist) {
        bestEffectiveDist = effectiveDist;
        bestIdx = i;
      }
    }
    return { transmitter: this.transmitters[bestIdx], index: bestIdx };
  }

  getMultiInfo(): { total: number; unmarked: number; marked: number } {
    const total = this.transmitters.length;
    const marked = this.markedIndices.size;
    return { total, unmarked: Math.max(0, total - marked), marked };
  }

  getBurialProbes(): readonly BurialProbeRecord[] {
    return this.burialProbes;
  }

  isTransmitterMarked(index: number): boolean {
    return this.markedIndices.has(index);
  }

  getCompanions(): readonly CompanionSearcher[] {
    return this.companions;
  }

  getLatestCompanionCallout(nowMs = Date.now()): string | null {
    if (!this.latestCallout) return null;
    if (nowMs - this.latestCallout.atMs > 6000) return null;
    return this.latestCallout.text;
  }

  resetLowestReading(): void {
    this.lowestReadingM = null;
  }

  getLowestReadingM(): number | null {
    return this.lowestReadingM;
  }

  /**
   * Advance simulated AI companion rescuers along parallel strip lanes,
   * transitioning into coarse/fine search when they acquire an unmarked signal.
   */
  stepCompanions(dt: number, nowMs = Date.now()): void {
    if (this.companions.length === 0 || dt <= 0) return;
    const speedMps = this.area.lengthM >= 100 ? 3.8 : this.area.lengthM >= 50 ? 2.8 : 1.9;
    const fineSpeedMps = 0.7;

    this.companions.forEach((comp, idx) => {
      if (comp.phase === 'marked') return;

      // Clear stale target reservation if the player marked this companion's burial
      if (comp.targetIndex !== null && this.markedIndices.has(comp.targetIndex)) {
        comp.targetIndex = null;
        comp.phase = 'strip';
      }

      // Check if companion detects any unmarked transmitter within signalRangeM
      let nearestIdx: number | null = null;
      let nearestDist = Infinity;
      for (let i = 0; i < this.transmitters.length; i++) {
        if (this.markedIndices.has(i)) continue;
        // Avoid two companions piling onto the same target if multiple burials exist
        const claimedByOther =
          this.transmitters.length > 1 &&
          this.companions.some((other) => other.id !== comp.id && other.targetIndex === i);
        if (claimedByOther) continue;

        const tx = this.transmitters[i];
        const d = Math.hypot(
          comp.position.x - tx.surfacePosition.x,
          comp.position.z - tx.surfacePosition.z
        );
        if (d <= this.config.signalRangeM && d < nearestDist) {
          nearestDist = d;
          nearestIdx = i;
        }
      }

      let moveX = 0;
      let moveZ = 0;

      if (nearestIdx !== null) {
        const tx = this.transmitters[nearestIdx];
        comp.targetIndex = nearestIdx;
        if (comp.phase === 'strip') {
          comp.phase = 'coarse';
          const msg = `${comp.label}: Signal acquired (${Math.round(nearestDist)}m) — moving in!`;
          comp.lastCallout = msg;
          this.latestCallout = { text: msg, atMs: nowMs };
        } else if (nearestDist <= 3.0 && comp.phase === 'coarse') {
          comp.phase = 'fine';
          const msg = `${comp.label}: Fine search (${nearestDist.toFixed(1)}m) on burial #${nearestIdx + 1}`;
          comp.lastCallout = msg;
          this.latestCallout = { text: msg, atMs: nowMs };
        }

        if (nearestDist <= 0.85) {
          comp.phase = 'marked';
          const msg = `${comp.label}: Pinpointed burial #${nearestIdx + 1} — probing!`;
          comp.lastCallout = msg;
          this.latestCallout = { text: msg, atMs: nowMs };
          return;
        }

        const tan = getHorizontalFluxTangent(comp.position, tx);
        const stepSpeed = comp.phase === 'fine' ? fineSpeedMps : speedMps * 0.85;
        moveX = tan.x * stepSpeed * dt;
        moveZ = tan.z * stepSpeed * dt;
      } else {
        // Walk parallel signal-strip lane back and forth across debris length
        const dir = this.companionDirSign[idx];
        const nextF = this.companionForwardProgress[idx] + dir * speedMps * dt;
        if (nextF >= this.area.lengthM - 1.5) {
          this.companionDirSign[idx] = -1;
          this.companionForwardProgress[idx] = this.area.lengthM - 1.5;
        } else if (nextF <= 1.0) {
          this.companionDirSign[idx] = 1;
          this.companionForwardProgress[idx] = 1.0;
        } else {
          this.companionForwardProgress[idx] = nextF;
        }

        const targetX =
          this.area.origin.x +
          this.area.right.x * comp.laneXOffsetM +
          this.area.forward.x * this.companionForwardProgress[idx];
        const targetZ =
          this.area.origin.z +
          this.area.right.z * comp.laneXOffsetM +
          this.area.forward.z * this.companionForwardProgress[idx];
        moveX = targetX - comp.position.x;
        moveZ = targetZ - comp.position.z;
      }

      comp.position.x += moveX;
      comp.position.z += moveZ;
      if (Math.hypot(moveX, moveZ) > 0.001) {
        comp.headingRad = Math.atan2(-moveX, -moveZ);
      }

      const lastCrumb = comp.breadcrumbs[comp.breadcrumbs.length - 1];
      if (!lastCrumb || Math.hypot(comp.position.x - lastCrumb.x, comp.position.z - lastCrumb.z) >= 0.75) {
        comp.breadcrumbs.push({ x: comp.position.x, y: this.area.groundY, z: comp.position.z });
      }
    });
  }

  recordStep(
    pose: Pose6DoF,
    displayDistanceM: number | null,
    nowMs = Date.now(),
    signalStrength = 0
  ): void {
    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    const step = Math.hypot(pose.position.x - last.x, pose.position.z - last.z);
    if (step >= 0.25) {
      this.pathLengthM += step;
      this.breadcrumbs.push({
        x: pose.position.x,
        y: this.area.groundY,
        z: pose.position.z,
      });
    }

    if (displayDistanceM !== null) {
      if (this.signalAcquiredSec === null) {
        this.signalAcquiredSec = Math.max(0, (nowMs - this.startedAtMs) / 1000);
      }
      if (this.lowestReadingM === null || displayDistanceM < this.lowestReadingM) {
        this.lowestReadingM = displayDistanceM;
      }

      // Record local RF flux sample every ~0.85m of movement while receiving signal
      const lastSample = this.discoveredFieldSamples[this.discoveredFieldSamples.length - 1];
      const distFromLastSample = lastSample
        ? Math.hypot(pose.position.x - lastSample.position.x, pose.position.z - lastSample.position.z)
        : Infinity;
      if (distFromLastSample >= 0.85) {
        const groundPt: Vec3 = { x: pose.position.x, y: this.area.groundY, z: pose.position.z };
        const { transmitter: activeTx } = this.getActiveTransmitter(pose);
        const traced = traceLocalFluxSegment(groundPt, activeTx, 0.7, 0.22);
        this.discoveredFieldSamples.push({
          position: groundPt,
          tangent: traced.tangent,
          strength: Math.max(0.15, Math.min(1, signalStrength)),
          segment: traced.points,
        });
      }
    }
  }

  getDiscoveredFieldSamples(): readonly DiscoveredFieldSample[] {
    return this.discoveredFieldSamples;
  }

  getBreadcrumbs(): readonly Vec3[] {
    return this.breadcrumbs;
  }

  getElapsedSec(nowMs = Date.now()): number {
    return Math.max(0, (nowMs - this.startedAtMs) / 1000);
  }

  /**
   * Probes & marks the closest unmarked transmitter.
   * If additional unmarked burials remain, returns `{ finished: false, record, remaining }`.
   * Otherwise returns `{ finished: true, record, result }`.
   */
  probeOrMark(
    pose: Pose6DoF,
    nowMs = Date.now()
  ):
    | { finished: false; record: BurialProbeRecord; remaining: number }
    | { finished: true; record: BurialProbeRecord; result: ProbeResult } {
    const probePosition: Vec3 = {
      x: pose.position.x,
      y: this.area.groundY,
      z: pose.position.z,
    };
    const { transmitter, index } = this.getActiveTransmitter(pose);
    const horizontalErrorM = Math.hypot(
      probePosition.x - transmitter.surfacePosition.x,
      probePosition.z - transmitter.surfacePosition.z
    );
    const slantErrorM = Math.hypot(
      probePosition.x - transmitter.position.x,
      probePosition.y - transmitter.position.y,
      probePosition.z - transmitter.position.z
    );

    const record: BurialProbeRecord = {
      transmitterIndex: index,
      probePosition,
      transmitter,
      horizontalErrorM,
      slantErrorM,
      grade: gradeProbeError(horizontalErrorM),
      markedAtSec: this.getElapsedSec(nowMs),
    };

    this.markedIndices.add(index);
    this.burialProbes.push(record);

    const remaining = this.transmitters.length - this.markedIndices.size;
    if (remaining > 0) {
      this.lowestReadingM = null;
      return { finished: false, record, remaining };
    }

    return { finished: true, record, result: this.buildFinalResult(pose, nowMs) };
  }

  private buildFinalResult(pose: Pose6DoF, nowMs: number): ProbeResult {
    const probePosition: Vec3 = {
      x: pose.position.x,
      y: this.area.groundY,
      z: pose.position.z,
    };

    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    const finalStep = Math.hypot(probePosition.x - last.x, probePosition.z - last.z);
    const totalPath = this.pathLengthM + finalStep;

    const records = this.burialProbes;
    const avgHoriz =
      records.reduce((sum, r) => sum + r.horizontalErrorM, 0) / Math.max(1, records.length);
    const avgSlant =
      records.reduce((sum, r) => sum + r.slantErrorM, 0) / Math.max(1, records.length);
    const worstHoriz =
      records.length > 0 ? Math.max(...records.map((r) => r.horizontalErrorM)) : avgHoriz;
    const primaryRec = records[records.length - 1];

    return {
      probePosition: primaryRec?.probePosition ?? probePosition,
      transmitter: primaryRec?.transmitter ?? this.transmitter,
      horizontalErrorM: avgHoriz,
      slantErrorM: avgSlant,
      grade: gradeProbeError(worstHoriz),
      elapsedSec: this.getElapsedSec(nowMs),
      pathLengthM: totalPath,
      signalAcquiredSec: this.signalAcquiredSec,
      lowestReadingM: this.lowestReadingM,
      breadcrumbs: [...this.breadcrumbs, probePosition],
      discoveredFieldSamples: [...this.discoveredFieldSamples],
      allTransmitters: this.transmitters.length > 1 ? [...this.transmitters] : undefined,
      burialProbes: records.length > 1 ? [...records] : undefined,
      companions:
        this.companions.length > 0
          ? this.companions.map((c) => ({ ...c, position: { ...c.position }, breadcrumbs: [...c.breadcrumbs] }))
          : undefined,
    };
  }

  probe(pose: Pose6DoF, nowMs = Date.now()): ProbeResult {
    // Preserve single-burial direct probe semantics while supporting multi-burial completion
    if (this.burialProbes.length === 0 || this.markedIndices.size < this.transmitters.length) {
      const outcome = this.probeOrMark(pose, nowMs);
      if (outcome.finished) return outcome.result;
    }
    return this.buildFinalResult(pose, nowMs);
  }
}
