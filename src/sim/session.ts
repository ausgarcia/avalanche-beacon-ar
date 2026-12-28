import { getHorizontalBasis, normalize, traceLocalFluxSegment } from './dipole';
import type {
  DiscoveredFieldSample,
  Pose6DoF,
  ProbeGrade,
  ProbeResult,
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

export function gradeProbeError(horizontalErrorM: number): ProbeGrade {
  if (horizontalErrorM <= 0.5) return 'strike';
  if (horizontalErrorM <= 1.0) return 'close';
  return 'miss';
}

export class SearchSession {
  readonly area: SearchAreaBounds;
  readonly transmitter: SpawnedTransmitter;
  readonly config: SpaceConfig;
  readonly startedAtMs: number;

  private breadcrumbs: Vec3[] = [];
  private discoveredFieldSamples: DiscoveredFieldSample[] = [];
  private pathLengthM = 0;
  private signalAcquiredSec: number | null = null;
  private lowestReadingM: number | null = null;

  constructor(startPose: Pose6DoF, config: SpaceConfig, rng: () => number = Math.random, nowMs = Date.now()) {
    this.config = config;
    this.area = createSearchArea(startPose, config);
    this.transmitter = spawnTransmitter(this.area, config, rng);
    this.startedAtMs = nowMs;
    this.breadcrumbs.push({
      x: startPose.position.x,
      y: startPose.groundY,
      z: startPose.position.z,
    });
  }

  updateGroundY(groundY: number): void {
    if (Math.abs(groundY - this.area.groundY) < 0.02) return;
    this.area.groundY = groundY;
    this.area.origin.y = groundY;
    for (const corner of this.area.corners) {
      corner.y = groundY;
    }
    this.transmitter.surfacePosition.y = groundY;
    this.transmitter.position.y = groundY - this.transmitter.burialDepthM;
    for (const crumb of this.breadcrumbs) {
      crumb.y = groundY;
    }
    for (const sample of this.discoveredFieldSamples) {
      sample.position.y = groundY;
      for (const pt of sample.segment) {
        pt.y = groundY;
      }
    }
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
        const traced = traceLocalFluxSegment(groundPt, this.transmitter, 0.7, 0.22);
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

  probe(pose: Pose6DoF, nowMs = Date.now()): ProbeResult {
    const probePosition: Vec3 = {
      x: pose.position.x,
      y: this.area.groundY,
      z: pose.position.z,
    };

    const horizontalErrorM = Math.hypot(
      probePosition.x - this.transmitter.surfacePosition.x,
      probePosition.z - this.transmitter.surfacePosition.z
    );
    const slantErrorM = Math.hypot(
      probePosition.x - this.transmitter.position.x,
      probePosition.y - this.transmitter.position.y,
      probePosition.z - this.transmitter.position.z
    );

    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    const finalStep = Math.hypot(probePosition.x - last.x, probePosition.z - last.z);
    const totalPath = this.pathLengthM + finalStep;

    return {
      probePosition,
      transmitter: this.transmitter,
      horizontalErrorM,
      slantErrorM,
      grade: gradeProbeError(horizontalErrorM),
      elapsedSec: this.getElapsedSec(nowMs),
      pathLengthM: totalPath,
      signalAcquiredSec: this.signalAcquiredSec,
      lowestReadingM: this.lowestReadingM,
      breadcrumbs: [...this.breadcrumbs, probePosition],
      discoveredFieldSamples: [...this.discoveredFieldSamples],
    };
  }
}
