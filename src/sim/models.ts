import type { BeaconModelId, BeaconModelSpec, SpaceConfig, SpacePresetId } from './types';

export const BEACON_MODELS: Record<BeaconModelId, BeaconModelSpec> = {
  barryvox: {
    id: 'barryvox',
    name: 'Barryvox',
    brand: 'Mammut',
    tagline: 'High-contrast LCD • 360° arrow • 3.0m fine search',
    realRangeM: 70,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2200,
    hasVoiceCues: false,
  },
  tracker4: {
    id: 'tracker4',
    name: 'Tracker 4',
    brand: 'BCA',
    tagline: 'Red 7-segment LED • 5 directional LEDs • 2.0m fine search',
    realRangeM: 55,
    fineSearchThresholdM: 2.0,
    beepFreqHz: 3000,
    hasVoiceCues: false,
  },
  reconx: {
    id: 'reconx',
    name: 'Recon X',
    brand: 'Black Diamond / Pieps',
    tagline: '5-segment arrow arc • vertical LCD • 3.0m fine search',
    realRangeM: 60,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2600,
    hasVoiceCues: false,
  },
  diract: {
    id: 'diract',
    name: 'Diract Voice',
    brand: 'Ortovox',
    tagline: 'Circular compass ring • voice & text cues • 3.0m fine search',
    realRangeM: 50,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2400,
    hasVoiceCues: true,
  },
};

export const BEACON_MODEL_LIST: BeaconModelSpec[] = [
  BEACON_MODELS.barryvox,
  BEACON_MODELS.tracker4,
  BEACON_MODELS.reconx,
  BEACON_MODELS.diract,
];

export const SPACE_PRESETS: Record<Exclude<SpacePresetId, 'custom'>, SpaceConfig> = {
  fine: {
    presetId: 'fine',
    label: 'Small Space (5 × 5 m)',
    fidelity: 'Fine Search & Bracketing',
    widthM: 5,
    lengthM: 5,
    minSpawnDistanceM: 2.2,
    signalRangeM: 12,
    burialDepthMinM: 0.4,
    burialDepthMaxM: 0.9,
  },
  coarse_fine: {
    presetId: 'coarse_fine',
    label: 'Medium Space (15 × 15 m)',
    fidelity: 'Coarse Flux-Line → Fine Search',
    widthM: 15,
    lengthM: 15,
    minSpawnDistanceM: 6.0,
    signalRangeM: 14,
    burialDepthMinM: 0.6,
    burialDepthMaxM: 1.2,
  },
  full: {
    presetId: 'full',
    label: 'Large Field (40 × 40 m)',
    fidelity: 'Signal Strip → Coarse → Fine',
    widthM: 40,
    lengthM: 40,
    minSpawnDistanceM: 16.0,
    signalRangeM: 25,
    burialDepthMinM: 0.8,
    burialDepthMaxM: 1.5,
  },
};

export const SPACE_PRESET_LIST: SpaceConfig[] = [
  SPACE_PRESETS.fine,
  SPACE_PRESETS.coarse_fine,
  SPACE_PRESETS.full,
];
