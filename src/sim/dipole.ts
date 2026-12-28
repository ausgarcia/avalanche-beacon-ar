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

  const signalStrength = Math.max(0, Math.min(1, 1 - rawDisplayDist / signalRangeM));

  // Beep cadence: ~1000ms at max range down to ~140ms right over the target
  const t = Math.max(0, Math.min(1, displayDistanceM / Math.max(signalRangeM, 1)));
  const beepIntervalMs = Math.round(140 + Math.pow(t, 0.65) * 860);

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
