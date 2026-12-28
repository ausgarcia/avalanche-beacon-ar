import type {
  BeaconBrandId,
  BeaconModelId,
  BeaconModelSpec,
  SpaceConfig,
  SpacePresetId,
} from './types';

export interface BeaconBrandInfo {
  id: BeaconBrandId;
  label: string;
}

export const BEACON_BRANDS: BeaconBrandInfo[] = [
  { id: 'mammut', label: 'Mammut' },
  { id: 'bca', label: 'BCA' },
  { id: 'bd_pieps', label: 'BD / Pieps' },
  { id: 'ortovox', label: 'Ortovox' },
  { id: 'arva', label: 'Arva' },
  { id: 'analog', label: 'Analog' },
];

export const BEACON_MODELS: Record<BeaconModelId, BeaconModelSpec> = {
  barryvox: {
    id: 'barryvox',
    brandId: 'mammut',
    name: 'Barryvox',
    brand: 'Mammut',
    tagline: 'High-contrast LCD • 360° arrow • 3.0m fine search',
    realRangeM: 70,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2200,
    hasVoiceCues: false,
  },
  barryvox_s2: {
    id: 'barryvox_s2',
    brandId: 'mammut',
    name: 'Barryvox S2',
    brand: 'Mammut',
    tagline: 'Backlit MIP LCD • 360° compass ring & burial list • 3.0m fine',
    realRangeM: 70,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2250,
    hasVoiceCues: false,
  },
  tracker4: {
    id: 'tracker4',
    brandId: 'bca',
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
    brandId: 'bd_pieps',
    name: 'Recon X',
    brand: 'Black Diamond / Pieps',
    tagline: '5-segment arrow arc • vertical LCD • 3.0m fine search',
    realRangeM: 60,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2600,
    hasVoiceCues: false,
  },
  pieps_pro_ips: {
    id: 'pieps_pro_ips',
    brandId: 'bd_pieps',
    name: 'Pieps Pro IPS / Guide BT',
    brand: 'Black Diamond / Pieps',
    tagline: 'Inverted dark OLED-style • IPS scan header • 2.0m fine search',
    realRangeM: 80,
    fineSearchThresholdM: 2.0,
    beepFreqHz: 2750,
    hasVoiceCues: false,
  },
  diract: {
    id: 'diract',
    brandId: 'ortovox',
    name: 'Diract Voice',
    brand: 'Ortovox',
    tagline: 'Circular compass ring • voice & text cues • 3.0m fine search',
    realRangeM: 50,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2400,
    hasVoiceCues: true,
  },
  ortovox_3plus: {
    id: 'ortovox_3plus',
    brandId: 'ortovox',
    name: '3+',
    brand: 'Ortovox',
    tagline: 'Warm amber LCD • 360° circular pie-segment arrow • 2.0m fine',
    realRangeM: 40,
    fineSearchThresholdM: 2.0,
    beepFreqHz: 2350,
    hasVoiceCues: false,
  },
  arva_neo: {
    id: 'arva_neo',
    brandId: 'arva',
    name: 'Neo BT Pro',
    brand: 'Arva',
    tagline: 'Wide cyan LCD • 5-arrow fan & signal bar • 3.0m fine search',
    realRangeM: 80,
    fineSearchThresholdM: 3.0,
    beepFreqHz: 2500,
    hasVoiceCues: false,
  },
  analog_f1: {
    id: 'analog_f1',
    brandId: 'analog',
    name: 'Classic Analog (F1)',
    brand: 'Classic Analog',
    tagline: 'Audio loudness + 5-LED strength bar • no direction arrow',
    realRangeM: 60,
    fineSearchThresholdM: 2.5,
    beepFreqHz: 1150,
    hasVoiceCues: false,
    isAnalog: true,
  },
};

export const BEACON_MODEL_LIST: BeaconModelSpec[] = [
  BEACON_MODELS.barryvox,
  BEACON_MODELS.barryvox_s2,
  BEACON_MODELS.tracker4,
  BEACON_MODELS.reconx,
  BEACON_MODELS.pieps_pro_ips,
  BEACON_MODELS.diract,
  BEACON_MODELS.ortovox_3plus,
  BEACON_MODELS.arva_neo,
  BEACON_MODELS.analog_f1,
];

export function getModelsForBrand(brandId: BeaconBrandId): BeaconModelSpec[] {
  return BEACON_MODEL_LIST.filter((m) => m.brandId === brandId);
}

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
