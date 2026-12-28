export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Pose6DoF {
  position: Vec3;
  rotation: Quat;
  trackingState: 'TRACKING' | 'PAUSED' | 'STOPPED' | 'SIMULATED';
  groundY: number;
  /** Column-major 4x4 camera view matrix (16 floats), optional in simulated mode */
  viewMatrix?: number[];
  /** Column-major 4x4 camera projection matrix (16 floats), optional in simulated mode */
  projectionMatrix?: number[];
}

export type BeaconModelId =
  | 'barryvox'
  | 'barryvox_s2'
  | 'tracker4'
  | 'reconx'
  | 'pieps_pro_ips'
  | 'diract'
  | 'ortovox_3plus'
  | 'arva_neo'
  | 'analog_f1';

export type BeaconBrandId =
  | 'mammut'
  | 'bca'
  | 'bd_pieps'
  | 'ortovox'
  | 'arva'
  | 'analog';

export type SpacePresetId = 'fine' | 'coarse_fine' | 'full' | 'custom';

export interface SpaceConfig {
  presetId: SpacePresetId;
  label: string;
  fidelity: string;
  widthM: number;
  lengthM: number;
  minSpawnDistanceM: number;
  /** Effective max signal acquisition range in meters for this practice space */
  signalRangeM: number;
  burialDepthMinM: number;
  burialDepthMaxM: number;
}

export interface BeaconModelSpec {
  id: BeaconModelId;
  brandId: BeaconBrandId;
  name: string;
  brand: string;
  tagline: string;
  realRangeM: number;
  fineSearchThresholdM: number;
  beepFreqHz: number;
  hasVoiceCues: boolean;
  isAnalog?: boolean;
}

export interface SpawnedTransmitter {
  /** World-space position of the buried transmitter */
  position: Vec3;
  /** World-space position on the ground directly above the transmitter */
  surfacePosition: Vec3;
  /** Unit dipole orientation vector */
  dipoleAxis: Vec3;
  /** Depth below groundY in meters */
  burialDepthM: number;
  /** Initial horizontal distance from user start */
  initialHorizontalDistanceM: number;
}

export interface BeaconReading {
  /** Whether the beacon currently detects the 457 kHz signal */
  hasSignal: boolean;
  /** Displayed distance in meters (null if no signal) */
  displayDistanceM: number | null;
  /** True 3D slant distance to buried transmitter */
  trueSlantDistanceM: number;
  /** True horizontal distance on ground plane */
  trueHorizontalDistanceM: number;
  /** Relative bearing along local magnetic flux line in radians (-PI..PI, 0 = straight, + = right, - = left) */
  fluxBearingRad: number;
  /** True if user is facing away from the transmitter along the flux line (|bearing| > 135 deg) */
  isUTurn: boolean;
  /** True when within model's fine-search threshold (arrows hide, bracket for lowest reading) */
  isFineSearch: boolean;
  /** Normalized signal strength 0..1 */
  signalStrength: number;
  /** Recommended beep interval in ms (null if no signal) */
  beepIntervalMs: number | null;
}

export type ProbeGrade = 'strike' | 'close' | 'miss';

export interface DiscoveredFieldSample {
  position: Vec3;
  /** Unit horizontal tangent pointing toward decreasing distance along the flux line */
  tangent: Vec3;
  /** Normalized signal strength 0..1 */
  strength: number;
  /** Short local curved flux-line segment passing through position */
  segment: Vec3[];
}

export interface ProbeResult {
  probePosition: Vec3;
  transmitter: SpawnedTransmitter;
  horizontalErrorM: number;
  slantErrorM: number;
  grade: ProbeGrade;
  elapsedSec: number;
  pathLengthM: number;
  signalAcquiredSec: number | null;
  lowestReadingM: number | null;
  breadcrumbs: Vec3[];
  discoveredFieldSamples: DiscoveredFieldSample[];
}
