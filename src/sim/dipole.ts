import type { BeaconModelSpec, BeaconReading, Pose6DoF, Quat, SpawnedTransmitter, Vec3 } from './types';

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function normalize(v: Vec3): Vec3 {
  const len = length(v);
  if (len < 1e-9) return { x: 0, y: 0, z: -1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Rotate vector v by unit quaternion q */
export function rotateByQuat(v: Vec3, q: Quat): Vec3 {
  const qx = q.x;
  const qy = q.y;
  const qz = q.z;
  const qw = q.w;

  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);

  // v' = v + qw * t + cross(q.xyz, t)
  return {
    x: v.x + qw * tx + (qy * tz - qz * ty),
    y: v.y + qw * ty + (qz * tx - qx * tz),
    z: v.z + qw * tz + (qx * ty - qy * tx),
  };
}

/** Extract horizontal forward & right unit vectors on the XZ plane from a 6DoF pose */
export function getHorizontalBasis(rotation: Quat): { forward: Vec3; right: Vec3 } {
  // Phone camera looks down -Z in ARCore/ARKit; when holding phone flat like a beacon,
  // top of phone (+Y in screen space) or camera forward (-Z) points ahead.
  // Use -Z projected to XZ; if phone is held nearly flat looking straight down, fall back to +Y projected to XZ.
  const camFwd = rotateByQuat({ x: 0, y: 0, z: -1 }, rotation);
  const camUp = rotateByQuat({ x: 0, y: 1, z: 0 }, rotation);

  const flatFwdLen = Math.hypot(camFwd.x, camFwd.z);
  let fx: number;
  let fz: number;
  if (flatFwdLen > 0.25) {
    fx = camFwd.x / flatFwdLen;
    fz = camFwd.z / flatFwdLen;
  } else {
    const flatUpLen = Math.hypot(camUp.x, camUp.z);
    if (flatUpLen > 1e-6) {
      fx = camUp.x / flatUpLen;
      fz = camUp.z / flatUpLen;
    } else {
      fx = 0;
      fz = -1;
    }
  }

  const forward: Vec3 = { x: fx, y: 0, z: fz };
  // Right-handed Y-up: right = forward x up = (-fz, 0, fx) -> wait:
  // (fx, 0, fz) x (0, 1, 0) = (-fz, 0, fx). Check: fwd=(0,0,-1) => right=(1,0,0). Correct!
  const right: Vec3 = { x: -fz, y: 0, z: fx };
  return { forward, right };
}

/**
 * Compute magnetic dipole field B(r) for a unit dipole moment m at origin,
 * evaluated at displacement r = receiver - transmitter.
 * B(r) = (3 (m . r_hat) r_hat - m) / r^3
 */
export function computeDipoleField(r: Vec3, dipoleAxis: Vec3): Vec3 {
  const dist = Math.max(length(r), 0.05);
  const rHat = scale(r, 1 / dist);
  const m = normalize(dipoleAxis);
  const mDotR = dot(m, rHat);
  const invR3 = 1 / (dist * dist * dist);

  return {
    x: (3 * mDotR * rHat.x - m.x) * invR3,
    y: (3 * mDotR * rHat.y - m.y) * invR3,
    z: (3 * mDotR * rHat.z - m.z) * invR3,
  };
}

/**
 * Evaluate a realistic 3-antenna 457 kHz digital avalanche beacon reading.
 */
export function evaluateBeaconReading(
  pose: Pose6DoF,
  transmitter: SpawnedTransmitter,
  model: BeaconModelSpec,
  signalRangeM: number
): BeaconReading {
  const r = sub(pose.position, transmitter.position);
  const trueSlantDistanceM = length(r);
  const trueHorizontalDistanceM = Math.hypot(
    pose.position.x - transmitter.position.x,
    pose.position.z - transmitter.position.z
  );

  // Magnetic dipole field at receiver
  const B = computeDipoleField(r, transmitter.dipoleAxis);
  const bMag = length(B);

  // Effective field-inverted distance: r_eff = (1 / ||B||)^(1/3) * scale.
  // Since ||B|| = sqrt(1 + 3 cos^2(theta)) / r^3, (1/||B||)^(1/3) = r / (1 + 3 cos^2)^(1/6).
  // Real beacons calibrate around the average factor (~1.12), so display distance is slightly
  // higher off-axis and slightly lower on-axis, converging smoothly to slant distance at close range.
  const fieldDist = bMag > 1e-12 ? Math.pow(1 / bMag, 1 / 3) * 1.12 : trueSlantDistanceM;
  const blend = Math.min(1, trueSlantDistanceM / 4.0);
  const rawDisplayDist = trueSlantDistanceM * (1 - blend) + fieldDist * blend;

  // Signal acquisition check (accounts for dipole field strength vs range)
  const hasSignal = rawDisplayDist <= signalRangeM;

  if (!hasSignal) {
    return {
      hasSignal: false,
      displayDistanceM: null,
      trueSlantDistanceM,
      trueHorizontalDistanceM,
      fluxBearingRad: 0,
      isUTurn: false,
      isFineSearch: false,
      signalStrength: 0,
      beepIntervalMs: null,
    };
  }

  // Choose sign along flux line that moves toward the transmitter (-r direction)
  const bHat = normalize(B);
  const towardTx = scale(r, -1);
  const sign = dot(bHat, towardTx) >= 0 ? 1 : -1;
  const fluxDir = scale(bHat, sign);

  // Project flux direction onto horizontal XZ plane; fall back to direct horizontal vector
  // if flux line is nearly vertical right over the buried beacon.
  const fluxHorizLen = Math.hypot(fluxDir.x, fluxDir.z);
  let targetX: number;
  let targetZ: number;
  if (fluxHorizLen > 0.12) {
    targetX = fluxDir.x / fluxHorizLen;
    targetZ = fluxDir.z / fluxHorizLen;
  } else if (trueHorizontalDistanceM > 1e-4) {
    targetX = (transmitter.position.x - pose.position.x) / trueHorizontalDistanceM;
    targetZ = (transmitter.position.z - pose.position.z) / trueHorizontalDistanceM;
  } else {
    targetX = 0;
    targetZ = -1;
  }

  const { forward, right } = getHorizontalBasis(pose.rotation);
  const fwdComponent = targetX * forward.x + targetZ * forward.z;
  const rightComponent = targetX * right.x + targetZ * right.z;

  // atan2(right, forward): 0 = straight ahead, +PI/2 = right, -PI/2 = left, +/-PI = behind
  const fluxBearingRad = Math.atan2(rightComponent, fwdComponent);
  const isUTurn = Math.abs(fluxBearingRad) > (135 * Math.PI) / 180;

  // Round display distance realistically (0.1m precision below 10m, 0.5m or 1m above 10m)
  const displayDistanceM =
    rawDisplayDist < 10
      ? Math.max(0.1, Math.round(rawDisplayDist * 10) / 10)
      : Math.round(rawDisplayDist * 2) / 2;

  const isFineSearch = displayDistanceM <= model.fineSearchThresholdM;

  const baseStrength = Math.max(0, Math.min(1, 1 - rawDisplayDist / signalRangeM));
  // Single-antenna analog beacons couple inductively along the receiver's forward axis (|bHat · forward|),
  // producing a clear loudness/LED peak along the 3D field without falsely peaking when B is vertical.
  const analogCoupling = Math.abs(dot(bHat, forward));
  const signalStrength = model.isAnalog
    ? baseStrength * (0.12 + 0.88 * analogCoupling)
    : baseStrength;

  // Classic analog demodulates the raw ~1 Hz transmitter pulse; digital beacons accelerate cadence near burial.
  const t = Math.max(0, Math.min(1, displayDistanceM / Math.max(signalRangeM, 1)));
  const beepIntervalMs = model.isAnalog ? 1000 : Math.round(140 + Math.pow(t, 0.65) * 860);

  return {
    hasSignal: true,
    displayDistanceM,
    trueSlantDistanceM,
    trueHorizontalDistanceM,
    fluxBearingRad,
    isUTurn,
    isFineSearch,
    signalStrength,
    beepIntervalMs,
  };
}

/**
 * Compute horizontal unit tangent along the magnetic dipole flux line at a ground point,
 * oriented toward the transmitter (decreasing distance).
 */
export function getHorizontalFluxTangent(
  groundPos: Vec3,
  transmitter: SpawnedTransmitter
): Vec3 {
  const r = sub(groundPos, transmitter.position);
  const B = computeDipoleField(r, transmitter.dipoleAxis);
  const bHat = normalize(B);
  const dx = transmitter.surfacePosition.x - groundPos.x;
  const dz = transmitter.surfacePosition.z - groundPos.z;
  const hLen = Math.hypot(bHat.x, bHat.z);
  if (hLen > 1e-4) {
    // Orient the horizontal flux projection toward decreasing horizontal distance
    // to the transmitter's surface location (avoiding 3D vertical-component sign flips).
    const sign = bHat.x * dx + bHat.z * dz >= 0 ? 1 : -1;
    return { x: (bHat.x * sign) / hLen, y: 0, z: (bHat.z * sign) / hLen };
  }
  const dLen = Math.hypot(dx, dz);
  if (dLen > 1e-4) {
    return { x: dx / dLen, y: 0, z: dz / dLen };
  }
  return { x: 0, y: 0, z: -1 };
}

/**
 * Trace a short curved local magnetic flux-line segment passing through `center`
 * on the ground plane using RK2 midpoint integration.
 */
export function traceLocalFluxSegment(
  center: Vec3,
  transmitter: SpawnedTransmitter,
  halfLengthM = 1.4,
  stepM = 0.25
): { points: Vec3[]; tangent: Vec3 } {
  const groundY = center.y;
  const tangent = getHorizontalFluxTangent(center, transmitter);
  const steps = Math.max(2, Math.round(halfLengthM / stepM));

  const integrate = (dirSign: 1 | -1): Vec3[] => {
    const out: Vec3[] = [];
    let cur: Vec3 = { x: center.x, y: groundY, z: center.z };
    let prevDir = scale(tangent, dirSign);

    for (let i = 0; i < steps; i++) {
      const distToSurf = Math.hypot(
        cur.x - transmitter.surfacePosition.x,
        cur.z - transmitter.surfacePosition.z
      );
      if (dirSign === 1 && distToSurf < 0.25) break;

      const d1 = alignDir(getHorizontalFluxTangent(cur, transmitter), prevDir);
      const mid: Vec3 = {
        x: cur.x + d1.x * (stepM * 0.5),
        y: groundY,
        z: cur.z + d1.z * (stepM * 0.5),
      };
      const d2 = alignDir(getHorizontalFluxTangent(mid, transmitter), d1);
      const next: Vec3 = {
        x: cur.x + d2.x * stepM,
        y: groundY,
        z: cur.z + d2.z * stepM,
      };
      const nextDist = Math.hypot(
        next.x - transmitter.surfacePosition.x,
        next.z - transmitter.surfacePosition.z
      );
      if (dirSign === 1 && nextDist > distToSurf + 1e-4) break;
      if (dirSign === -1 && nextDist < distToSurf - 1e-4) break;
      cur = next;
      prevDir = d2;
      out.push(cur);
    }
    return out;
  };

  const back = integrate(-1).reverse();
  const fwd = integrate(1);
  return {
    points: [...back, { x: center.x, y: groundY, z: center.z }, ...fwd],
    tangent,
  };
}

function alignDir(candidate: Vec3, reference: Vec3): Vec3 {
  return dot(candidate, reference) >= 0 ? candidate : scale(candidate, -1);
}

/**
 * Unit horizontal magnetic dipole field direction (+B projected onto XZ) at a ground point,
 * or null if the horizontal component vanishes.
 */
function getRawHorizontalFieldDir(
  groundPos: Vec3,
  transmitter: SpawnedTransmitter
): Vec3 | null {
  const r = sub(groundPos, transmitter.position);
  const B = computeDipoleField(r, transmitter.dipoleAxis);
  const bHat = normalize(B);
  const hLen = Math.hypot(bHat.x, bHat.z);
  if (hLen <= 1e-4) return null;
  return { x: bHat.x / hLen, y: 0, z: bHat.z / hLen };
}

/**
 * Trace ground-plane magnetic dipole flux loops by integrating the actual buried,
 * tilted 3D dipole field projected onto the ground plane so the end-of-search reveal
 * matches Easy Mode's live local flux segments.
 */
export function generateDipoleFieldLoops(
  transmitter: SpawnedTransmitter,
  maxLoopReachM: number,
  shellFactors: readonly number[] = [0.32, 0.62, 0.96],
  samplesPerLoop = 44
): Vec3[][] {
  const mLen = Math.hypot(transmitter.dipoleAxis.x, transmitter.dipoleAxis.z);
  const mx = mLen > 1e-4 ? transmitter.dipoleAxis.x / mLen : 1;
  const mz = mLen > 1e-4 ? transmitter.dipoleAxis.z / mLen : 0;
  // Perpendicular unit vector on XZ plane
  const px = -mz;
  const pz = mx;

  const cx = transmitter.surfacePosition.x;
  const cy = transmitter.surfacePosition.y;
  const cz = transmitter.surfacePosition.z;
  const maxStepsPerHalf = Math.max(12, Math.ceil(samplesPerLoop * 0.75));
  const maxRadius = Math.max(2.5, maxLoopReachM * 1.45);

  const traceHalf = (seed: Vec3, dirSign: 1 | -1, baseStepM: number, side: 1 | -1): Vec3[] => {
    const out: Vec3[] = [];
    let cur: Vec3 = { ...seed };
    const startDir = getRawHorizontalFieldDir(cur, transmitter);
    if (!startDir) return out;
    let prevDir = scale(startDir, dirSign);

    for (let i = 0; i < maxStepsPerHalf; i++) {
      const curDist = Math.hypot(cur.x - cx, cur.z - cz);
      // Shrink step size near the burial so RK2 integration does not overshoot across the dipole axis
      const stepM = Math.min(baseStepM, Math.max(0.08, curDist * 0.35));

      const raw1 = getRawHorizontalFieldDir(cur, transmitter);
      if (!raw1) break;
      const d1 = scale(raw1, dirSign);
      if (dot(d1, prevDir) < -0.5) break;

      const mid: Vec3 = {
        x: cur.x + d1.x * (stepM * 0.5),
        y: cy,
        z: cur.z + d1.z * (stepM * 0.5),
      };
      const raw2 = getRawHorizontalFieldDir(mid, transmitter);
      if (!raw2) break;
      const d2 = scale(raw2, dirSign);
      if (dot(d2, d1) < -0.5) break;

      const next: Vec3 = {
        x: cur.x + d2.x * stepM,
        y: cy,
        z: cur.z + d2.z * stepM,
      };
      // Prevent numerical overshoot across the projected dipole axis
      const sideCoord = (next.x - cx) * px + (next.z - cz) * pz;
      if (sideCoord * side < 0) break;

      const distToSurf = Math.hypot(next.x - cx, next.z - cz);
      if (distToSurf > maxRadius) break;

      out.push(next);
      cur = next;
      prevDir = d2;

      if (distToSurf < 0.22) break;
    }
    return out;
  };

  const loops: Vec3[][] = [];
  for (const factor of shellFactors) {
    const L = Math.max(1.0, maxLoopReachM * factor);
    const stepM = Math.max(0.14, (L * 3.0) / samplesPerLoop);
    for (const side of [-1, 1] as const) {
      const seed: Vec3 = {
        x: cx + px * side * L,
        y: cy,
        z: cz + pz * side * L,
      };
      const back = traceHalf(seed, -1, stepM, side).reverse();
      const fwd = traceHalf(seed, 1, stepM, side);
      loops.push([...back, seed, ...fwd]);
    }
  }
  return loops;
}
