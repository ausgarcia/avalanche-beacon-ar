import './styles.css';
import { TrackerController, type TrackerMode } from './ar/bridge';
import { AROverlayRenderer } from './ar/overlay';
import { BeaconAudioEngine } from './audio/beeper';
import { evaluateBeaconReading, traceLocalFluxSegment } from './sim/dipole';
import {
  BEACON_BRANDS,
  BEACON_MODELS,
  SPACE_PRESETS,
  SPACE_PRESET_LIST,
  getModelsForBrand,
} from './sim/models';
import { SearchSession, getMaxValidMinSpawnDistance } from './sim/session';
import {
  clearOfficialDrills,
  computeStatsSummary,
  getLocalDateKey,
  loadOfficialDrills,
  recordDrillIfOfficial,
  saveOfficialDrills,
  type OfficialDrillRecord,
} from './sim/stats';
import type {
  BeaconBrandId,
  BeaconModelId,
  BeaconReading,
  BurialCount,
  Pose6DoF,
  ProbeResult,
  ScenarioConfig,
  SearcherCount,
  SpaceConfig,
  SpacePresetId,
} from './sim/types';
import { renderBeaconFace } from './ui/beacons';
import { renderDebriefRadarSVG } from './ui/radar';

type Screen = 'setup' | 'searching' | 'result';
type SetupView = 'home' | 'space' | 'scenario' | 'beacon' | 'stats';
type SlideDir = 'none' | 'forward' | 'back';

interface AppState {
  screen: Screen;
  setupView: SetupView;
  setupSlideDir: SlideDir;
  selectedPreset: SpacePresetId;
  customConfig: SpaceConfig;
  scenario: ScenarioConfig;
  selectedBrand: BeaconBrandId;
  selectedModel: BeaconModelId;
  preferredMode: TrackerMode;
  activeMode: TrackerMode;
  showBoundary: boolean;
  cameraPassthrough: boolean;
  easyMode: boolean;
  showEndField: boolean;
  resultCollapsed: boolean;
}

const PREFS_KEY = 'beaconar_prefs_v1';

let officialDrills: OfficialDrillRecord[] = loadOfficialDrills();
let usedEasyModeInDrill = false;
let lastProbeCounted = true;
let confirmingStatsReset = false;
let subscreenHistoryDepth = 0;

function openSetupSubscreen(view: Exclude<SetupView, 'home'>): void {
  if (state.setupView === 'home' && typeof window !== 'undefined' && window.history?.pushState) {
    window.history.pushState({ beaconarSubscreen: view }, '');
    subscreenHistoryDepth += 1;
  }
  state.setupView = view;
  state.setupSlideDir = 'forward';
  render();
}

function closeSetupSubscreen(): void {
  confirmingStatsReset = false;
  if (subscreenHistoryDepth > 0 && typeof window !== 'undefined' && window.history?.back) {
    window.history.back();
    return;
  }
  state.setupView = 'home';
  state.setupSlideDir = 'back';
  render();
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (subscreenHistoryDepth > 0) {
      subscreenHistoryDepth -= 1;
    }
    if (state.screen === 'setup' && state.setupView !== 'home') {
      confirmingStatsReset = false;
      state.setupView = 'home';
      state.setupSlideDir = 'back';
      render();
    }
  });
}

const state: AppState = {
  screen: 'setup',
  setupView: 'home',
  setupSlideDir: 'none',
  selectedPreset: 'coarse_fine',
  customConfig: {
    presetId: 'custom',
    label: 'Custom Space',
    fidelity: 'Custom Size & Signal Range',
    widthM: 12,
    lengthM: 12,
    minSpawnDistanceM: 5,
    signalRangeM: 12,
    burialDepthMinM: 0.5,
    burialDepthMaxM: 1.1,
  },
  scenario: {
    burialCount: 1,
    searcherCount: 1,
  },
  selectedBrand: 'mammut',
  selectedModel: 'barryvox',
  preferredMode: 'arcore',
  activeMode: 'simulated',
  showBoundary: true,
  cameraPassthrough: true,
  easyMode: false,
  showEndField: true,
  resultCollapsed: false,
};

function loadSavedPrefs(): void {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof p.selectedPreset === 'string' &&
      (p.selectedPreset === 'custom' || p.selectedPreset in SPACE_PRESETS)
    ) {
      state.selectedPreset = p.selectedPreset as SpacePresetId;
    }
    if (typeof p.selectedModel === 'string' && p.selectedModel in BEACON_MODELS) {
      state.selectedModel = p.selectedModel as BeaconModelId;
      state.selectedBrand = BEACON_MODELS[state.selectedModel].brandId;
    }
    if (typeof p.cameraPassthrough === 'boolean') state.cameraPassthrough = p.cameraPassthrough;
    if (typeof p.easyMode === 'boolean') state.easyMode = p.easyMode;
    if (p.preferredMode === 'arcore' || p.preferredMode === 'simulated') {
      state.preferredMode = p.preferredMode;
    }
    if (p.customConfig && typeof p.customConfig === 'object') {
      const c = p.customConfig as Partial<SpaceConfig>;
      if (typeof c.widthM === 'number') state.customConfig.widthM = Math.max(3, Math.min(200, c.widthM));
      if (typeof c.lengthM === 'number') state.customConfig.lengthM = Math.max(3, Math.min(200, c.lengthM));
      if (typeof c.signalRangeM === 'number') state.customConfig.signalRangeM = Math.max(4, Math.min(70, c.signalRangeM));
      const maxMin = getMaxValidMinSpawnDistance(state.customConfig.widthM, state.customConfig.lengthM);
      if (typeof c.minSpawnDistanceM === 'number') {
        state.customConfig.minSpawnDistanceM = Math.max(1.5, Math.min(maxMin, c.minSpawnDistanceM));
      }
    }
    if (p.scenario && typeof p.scenario === 'object') {
      const sc = p.scenario as Partial<ScenarioConfig>;
      if (sc.burialCount === 1 || sc.burialCount === 2 || sc.burialCount === 3) {
        state.scenario.burialCount = sc.burialCount;
      }
      if (sc.searcherCount === 1 || sc.searcherCount === 2 || sc.searcherCount === 3) {
        state.scenario.searcherCount = sc.searcherCount;
      }
    }
  } catch {
    // Ignore malformed prefs
  }
}

function savePrefs(): void {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        selectedPreset: state.selectedPreset,
        selectedModel: state.selectedModel,
        cameraPassthrough: state.cameraPassthrough,
        easyMode: state.easyMode,
        preferredMode: state.preferredMode,
        customConfig: state.customConfig,
        scenario: state.scenario,
      })
    );
  } catch {
    // Ignore storage access errors
  }
}

loadSavedPrefs();

const appEl = document.getElementById('app')!;
const canvasEl = document.getElementById('ar-canvas') as HTMLCanvasElement;
const overlay = new AROverlayRenderer(canvasEl);
const tracker = new TrackerController();
const audio = new BeaconAudioEngine();

let session: SearchSession | null = null;
let latestPose: Pose6DoF | null = null;
let latestReading: BeaconReading | null = null;
let probeResult: ProbeResult | null = null;
let lowestReadingM: number | null = null;
let hudLastRenderMs = 0;
let lastPoseWallMs = 0;
let markBannerText: string | null = null;
let markBannerUntilMs = 0;

function getActiveSpaceConfig(): SpaceConfig {
  if (state.selectedPreset === 'custom') return state.customConfig;
  return SPACE_PRESETS[state.selectedPreset];
}

function getSpaceRecommendedMode(cfg: SpaceConfig): 'arcore' | 'joystick' | 'either' {
  if (cfg.recommendedMode) return cfg.recommendedMode;
  const maxDim = Math.max(cfg.widthM, cfg.lengthM);
  if (maxDim >= 50) return 'joystick';
  if (maxDim >= 30) return 'either';
  return 'arcore';
}

function getStripWalkSpeed(cfg: SpaceConfig): number {
  const maxDim = Math.max(cfg.widthM, cfg.lengthM);
  if (maxDim >= 160) return 5.5;
  if (maxDim >= 90) return 4.2;
  if (maxDim >= 45) return 3.2;
  return 2.2;
}

function setCameraBodyClass(liveAR: boolean): void {
  document.documentElement.classList.toggle('ar-camera-live', liveAR);
  document.body.classList.toggle('ar-camera-live', liveAR);
}

async function startPractice(): Promise<void> {
  audio.unlock();
  probeResult = null;
  session = null;
  latestPose = null;
  latestReading = null;
  lowestReadingM = null;
  lastPoseWallMs = 0;
  markBannerText = null;
  markBannerUntilMs = 0;
  usedEasyModeInDrill = state.easyMode;
  lastProbeCounted = true;
  confirmingStatsReset = false;
  state.setupView = 'home';
  state.setupSlideDir = 'none';
  state.resultCollapsed = false;

  const cfg = getActiveSpaceConfig();
  tracker.setSimBracketMode(false);
  tracker.setSimBaseWalkSpeed(getStripWalkSpeed(cfg));

  const mode = await tracker.start(state.preferredMode, handlePoseUpdate);
  state.activeMode = mode;
  state.screen = 'searching';
  setCameraBodyClass(mode === 'arcore');
  window.scrollTo(0, 0);
  render();
}

function isPoseTracked(pose: Pose6DoF | null): pose is Pose6DoF {
  return pose !== null && (pose.trackingState === 'TRACKING' || pose.trackingState === 'SIMULATED');
}

function handlePoseUpdate(pose: Pose6DoF): void {
  latestPose = pose;
  const nowWallMs = Date.now();
  const dtSec = lastPoseWallMs > 0 ? Math.min(0.15, (nowWallMs - lastPoseWallMs) / 1000) : 0.016;
  lastPoseWallMs = nowWallMs;

  const config = getActiveSpaceConfig();
  const model = BEACON_MODELS[state.selectedModel];
  const tracked = isPoseTracked(pose);

  // Wait until tracking is active (or simulated) before spawning the beacon(s) at user's origin
  if (!session && tracked) {
    session = new SearchSession(pose, config, Math.random, nowWallMs, state.scenario);
  }

  if (session && tracked) {
    session.updateGroundY(pose.groundY);
    if (probeResult) {
      probeResult.probePosition.y = session.area.groundY;
    }
  }

  let activeTx = session?.transmitter ?? null;
  if (session && tracked && state.screen === 'searching') {
    session.stepCompanions(dtSec, nowWallMs);
    activeTx = session.getActiveTransmitter(pose).transmitter;
    const rawReading = evaluateBeaconReading(pose, activeTx, model, config.signalRangeM);
    // Regular mode: readings only refresh with active flux change (moving/sweeping). Training (RF On) keeps them on screen.
    const reading = state.easyMode ? rawReading : session.applyMotionGate(pose, rawReading, nowWallMs);
    latestReading = reading;
    session.recordStep(pose, reading.displayDistanceM, nowWallMs, reading.signalStrength);
    if (reading.displayDistanceM !== null) {
      if (lowestReadingM === null || reading.displayDistanceM < lowestReadingM) {
        lowestReadingM = reading.displayDistanceM;
      }
    }
    audio.update(reading, model);
  }

  let liveFluxSegment: { points: { x: number; y: number; z: number }[]; tangent: { x: number; y: number; z: number }; center: { x: number; y: number; z: number } } | null = null;
  if (
    state.easyMode &&
    state.screen === 'searching' &&
    session &&
    activeTx &&
    tracked &&
    latestReading?.hasSignal
  ) {
    const center = { x: pose.position.x, y: session.area.groundY, z: pose.position.z };
    const traced = traceLocalFluxSegment(center, activeTx, 4.5, 0.3);
    liveFluxSegment = { points: traced.points, tangent: traced.tangent, center };
  }

  // Always render 3D AR canvas at full frame rate
  overlay.render({
    pose: latestPose,
    area: session?.area ?? null,
    breadcrumbs: session?.getBreadcrumbs() ?? [],
    probeResult,
    isSimulated: state.activeMode === 'simulated',
    showBoundary: state.showBoundary,
    easyMode: state.easyMode,
    discoveredFieldSamples: session?.getDiscoveredFieldSamples() ?? [],
    liveFluxSegment,
    showEndField: state.showEndField,
    solidBackdrop: !state.cameraPassthrough,
    companions: session?.getCompanions() ?? [],
    markedProbes: session?.getBurialProbes() ?? [],
  });

  // Update DOM HUD at ~15 Hz during active search to keep layout fast
  const now = performance.now();
  if (state.screen === 'searching' && now - hudLastRenderMs > 65) {
    hudLastRenderMs = now;
    updateSearchHudInPlace();
  }
}

function triggerProbe(): void {
  if (!session || !isPoseTracked(latestPose)) return;
  const outcome = session.probeOrMark(latestPose);

  if (!outcome.finished) {
    const rec = outcome.record;
    markBannerText = `Marked Burial #${rec.transmitterIndex + 1} (${rec.horizontalErrorM.toFixed(2)} m off) — ${outcome.remaining} ${outcome.remaining === 1 ? 'burial' : 'burials'} left`;
    markBannerUntilMs = Date.now() + 4500;
    lowestReadingM = null;
    tracker.setSimBracketMode(false);
    audio.playProbeTone(rec.grade === 'strike');
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(rec.grade === 'strike' ? [40, 40, 80] : 60);
    }
    render();
    return;
  }

  probeResult = outcome.result;
  tracker.setSimBracketMode(false);
  const spaceCfg = getActiveSpaceConfig();
  const record: OfficialDrillRecord = {
    timestampMs: Date.now(),
    dateKey: getLocalDateKey(),
    modelId: state.selectedModel,
    spaceLabel: `${spaceCfg.widthM}×${spaceCfg.lengthM}m`,
    horizontalErrorM: probeResult.horizontalErrorM,
    elapsedSec: probeResult.elapsedSec,
    grade: probeResult.grade,
  };
  officialDrills = loadOfficialDrills();
  const updated = recordDrillIfOfficial(officialDrills, record, usedEasyModeInDrill);
  officialDrills = updated.history;
  lastProbeCounted = updated.counted;
  if (updated.counted) {
    saveOfficialDrills(officialDrills);
  }
  state.screen = 'result';
  state.resultCollapsed = false;
  audio.playProbeTone(probeResult.grade === 'strike');
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(probeResult.grade === 'strike' ? [40, 40, 80] : 60);
  }
  render();
}

async function returnToSetup(): Promise<void> {
  await tracker.stop();
  session = null;
  probeResult = null;
  latestPose = null;
  latestReading = null;
  state.setupView = 'home';
  state.setupSlideDir = 'none';
  state.screen = 'setup';
  setCameraBodyClass(false);
  overlay.render({
    pose: null,
    area: null,
    breadcrumbs: [],
    probeResult: null,
    isSimulated: false,
    showBoundary: false,
  });
  render();
}

function updateSearchHudInPlace(): void {
  const faceHost = document.getElementById('beacon-face-host');
  const timerEl = document.getElementById('hud-timer');
  const trackEl = document.getElementById('hud-track-label');
  const trackDot = document.getElementById('hud-track-dot');
  const probeBtn = document.getElementById('btn-probe') as HTMLButtonElement | null;
  const companionBanner = document.getElementById('hud-companion-banner');
  const markBanner = document.getElementById('hud-mark-banner');
  const bracketLowEl = document.getElementById('bracket-low-val');
  const bracketBtn = document.getElementById('search-sim-bracket');

  if (timerEl && session) {
    timerEl.textContent = formatTime(session.getElapsedSec());
  }
  if (trackEl && trackDot && latestPose) {
    const isOk = latestPose.trackingState === 'TRACKING' || latestPose.trackingState === 'SIMULATED';
    trackDot.className = `hud-dot ${isOk ? '' : 'warn'}`;
    trackEl.textContent =
      state.activeMode === 'arcore'
        ? isOk
          ? 'ARCore 6DoF'
          : 'Scanning floor…'
        : tracker.isSimBracketMode()
          ? 'Bracket Search'
          : 'Joystick';
  }
  if (probeBtn) {
    const canProbe = Boolean(session && isPoseTracked(latestPose));
    probeBtn.disabled = !canProbe;
    if (!canProbe) {
      probeBtn.textContent = 'WAITING FOR TRACKING…';
    } else if (session && session.transmitters.length > 1) {
      const info = session.getMultiInfo();
      probeBtn.textContent =
        info.unmarked > 1
          ? `PROBE & MARK (#${info.marked + 1} OF ${info.total})`
          : `PROBE FINAL (#${info.total} OF ${info.total})`;
    } else {
      probeBtn.textContent = 'START PROBING (GUESS HERE)';
    }
  }
  if (companionBanner && session) {
    const callout = session.getLatestCompanionCallout(Date.now());
    if (callout) {
      companionBanner.textContent = callout;
      companionBanner.classList.remove('hidden');
    } else {
      companionBanner.classList.add('hidden');
    }
  }
  if (markBanner) {
    if (markBannerText && Date.now() < markBannerUntilMs) {
      markBanner.textContent = markBannerText;
      markBanner.classList.remove('hidden');
    } else {
      markBanner.classList.add('hidden');
    }
  }
  if (bracketLowEl) {
    bracketLowEl.textContent = lowestReadingM !== null ? `${lowestReadingM.toFixed(1)}m` : '--.-m';
  }
  if (bracketBtn && latestReading) {
    bracketBtn.classList.toggle('pulse-hint', latestReading.isFineSearch && !tracker.isSimBracketMode());
  }
  if (faceHost && latestReading) {
    faceHost.innerHTML = renderBeaconFace(
      state.selectedModel,
      latestReading,
      lowestReadingM,
      session?.getMultiInfo()
    );
  }
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function render(): void {
  if (state.screen === 'setup') {
    renderSetup();
  } else if (state.screen === 'searching') {
    renderSearching();
  } else {
    renderResult();
  }
}

const HERO_PREVIEW_READING: BeaconReading = {
  hasSignal: true,
  displayDistanceM: 6.2,
  trueSlantDistanceM: 6.2,
  trueHorizontalDistanceM: 6.1,
  fluxBearingRad: 0,
  isUTurn: false,
  isFineSearch: false,
  signalStrength: 0.62,
  beepIntervalMs: 520,
};

function formatGradeLabel(grade: ProbeResult['grade'] | null): string {
  if (grade === 'strike') return 'Strike!';
  if (grade === 'close') return 'Spiral Hit';
  if (grade === 'miss') return 'Miss';
  return '';
}

function renderModeRecBadge(rec: 'arcore' | 'joystick' | 'either'): string {
  const label = rec === 'arcore' ? 'Best: ARCore walk' : rec === 'joystick' ? 'Best: Joystick' : 'ARCore or Joystick';
  return `<div class="mode-rec-badge mode-rec-${rec}">${label}</div>`;
}

function renderSpaceDiagramSVG(presetId: SpacePresetId, active: boolean): string {
  const stroke = active ? '#c2410c' : '#0284c7';
  const fill = active ? 'rgba(234,88,12,0.12)' : 'rgba(2,132,199,0.1)';
  if (presetId === 'fine') {
    return `
      <svg class="space-diagram-svg" viewBox="0 0 112 76" aria-hidden="true">
        <rect x="31" y="13" width="50" height="50" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-dasharray="4 3" />
        <line x1="64" y1="22" x2="64" y2="38" stroke="#ea580c" stroke-width="1.4" opacity="0.65" />
        <line x1="56" y1="30" x2="72" y2="30" stroke="#ea580c" stroke-width="1.4" opacity="0.65" />
        <circle cx="64" cy="30" r="5" fill="#ea580c" stroke="#0f172a" stroke-width="1.4" />
        <circle cx="44" cy="51" r="4" fill="#0f172a" />
      </svg>`;
  }
  if (presetId === 'coarse_fine') {
    return `
      <svg class="space-diagram-svg" viewBox="0 0 112 76" aria-hidden="true">
        <rect x="18" y="8" width="76" height="60" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-dasharray="5 3" />
        <path d="M34 57 Q44 30 78 21" fill="none" stroke="#7e22ce" stroke-width="2.2" stroke-dasharray="4 3" />
        <circle cx="78" cy="21" r="5" fill="#ea580c" stroke="#0f172a" stroke-width="1.4" />
        <circle cx="34" cy="57" r="4" fill="#0f172a" />
      </svg>`;
  }
  if (presetId === 'full') {
    return `
      <svg class="space-diagram-svg" viewBox="0 0 112 76" aria-hidden="true">
        <rect x="8" y="6" width="96" height="64" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-dasharray="5 3" />
        <path d="M22 60 L22 18 L48 18 L48 54 L76 22" fill="none" stroke="#0369a1" stroke-width="1.9" stroke-linejoin="round" />
        <path d="M76 22 Q86 20 90 18" fill="none" stroke="#7e22ce" stroke-width="2" stroke-dasharray="3 2" />
        <circle cx="90" cy="18" r="5" fill="#ea580c" stroke="#0f172a" stroke-width="1.4" />
        <circle cx="22" cy="60" r="4" fill="#0f172a" />
      </svg>`;
  }
  if (presetId === 'strip_50' || presetId === 'strip_100' || presetId === 'strip_200') {
    const label = presetId === 'strip_50' ? '50m' : presetId === 'strip_100' ? '100m' : '200m';
    return `
      <svg class="space-diagram-svg" viewBox="0 0 112 76" aria-hidden="true">
        <rect x="6" y="6" width="100" height="64" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-dasharray="5 3" />
        <path d="M18 62 L18 14 L42 14 L42 62 L66 14 L66 62 L90 18" fill="none" stroke="#0369a1" stroke-width="1.8" stroke-linejoin="round" />
        <circle cx="90" cy="18" r="4.8" fill="#ea580c" stroke="#0f172a" stroke-width="1.4" />
        <circle cx="18" cy="62" r="3.8" fill="#0f172a" />
        <rect x="74" y="50" width="28" height="15" rx="4" fill="#0f172a" opacity="0.82" />
        <text x="88" y="61" text-anchor="middle" font-size="8.5" font-weight="800" fill="#ffffff" font-family="sans-serif">${label}</text>
      </svg>`;
  }
  return `
    <svg class="space-diagram-svg" viewBox="0 0 112 76" aria-hidden="true">
      <line x1="20" y1="24" x2="92" y2="24" stroke="#94a3b8" stroke-width="3.2" stroke-linecap="round" />
      <circle cx="62" cy="24" r="6.5" fill="#0f172a" />
      <line x1="20" y1="42" x2="92" y2="42" stroke="#94a3b8" stroke-width="3.2" stroke-linecap="round" />
      <circle cx="44" cy="42" r="6.5" fill="#ea580c" />
      <line x1="20" y1="60" x2="92" y2="60" stroke="#94a3b8" stroke-width="3.2" stroke-linecap="round" />
      <circle cx="74" cy="60" r="6.5" fill="#0284c7" />
    </svg>`;
}

function renderSetup(): void {
  const nativeOk = tracker.isNativeSupported();
  const cfg = state.customConfig;
  const activeSpace = getActiveSpaceConfig();
  const activeModel = BEACON_MODELS[state.selectedModel];
  const totalModels = Object.keys(BEACON_MODELS).length;
  const spaceTitle =
    state.selectedPreset === 'custom'
      ? `Custom (${cfg.widthM} × ${cfg.lengthM} m)`
      : activeSpace.label;
  const spaceCompact = `${activeSpace.widthM} × ${activeSpace.lengthM} m • Min ${activeSpace.minSpawnDistanceM}m`;
  const effectiveMode: TrackerMode = nativeOk ? state.preferredMode : 'simulated';

  const statsSummary = computeStatsSummary(officialDrills);
  const statsBarLeft =
    statsSummary.totalDrills > 0 && statsSummary.bestProbeM !== null && statsSummary.avgProbeM !== null
      ? `Best ${statsSummary.bestProbeM.toFixed(2)}m • Avg ${statsSummary.avgProbeM.toFixed(2)}m • ${statsSummary.strikeRatePct}% strikes`
      : 'Stats — No official drills yet';
  const statsBarRight =
    statsSummary.totalDrills > 0
      ? `${statsSummary.totalDrills} ${statsSummary.totalDrills === 1 ? 'run' : 'runs'} ›`
      : 'View ›';

  const slideClass =
    state.setupSlideDir === 'forward'
      ? 'slide-in-right'
      : state.setupSlideDir === 'back'
        ? 'slide-in-left'
        : '';
  state.setupSlideDir = 'none';

  const bindBackToHome = () => {
    document.getElementById('btn-nav-back')?.addEventListener('click', closeSetupSubscreen);
    document.getElementById('btn-nav-done')?.addEventListener('click', closeSetupSubscreen);
  };

  if (state.setupView === 'stats') {
    const recent = [...officialDrills].reverse().slice(0, 8);
    appEl.innerHTML = `
      <div class="setup-screen subscreen ${slideClass}">
        <div class="subscreen-inner">
          <div class="subscreen-nav">
            <button class="nav-back-btn" id="btn-nav-back">‹ Back</button>
            <div class="subscreen-nav-title">Official Stats</div>
            <button class="nav-done-btn" id="btn-nav-done">Done</button>
          </div>

          <div class="stats-rule-banner">
            Official drills only — <strong>Easy Mode (AR RF Field)</strong> runs are excluded.
          </div>

          <div class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-label">Best Probe</div>
              <div class="kpi-val">${statsSummary.bestProbeM !== null ? `${statsSummary.bestProbeM.toFixed(2)} m` : '—'}</div>
              <div class="kpi-sub">Closest horizontal hit</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Average Probe</div>
              <div class="kpi-val">${statsSummary.avgProbeM !== null ? `${statsSummary.avgProbeM.toFixed(2)} m` : '—'}</div>
              <div class="kpi-sub">${statsSummary.totalDrills} official ${statsSummary.totalDrills === 1 ? 'drill' : 'drills'}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Strike Rate (≤0.5m)</div>
              <div class="kpi-val">${statsSummary.strikeRatePct !== null ? `${statsSummary.strikeRatePct}%` : '—'}</div>
              <div class="kpi-sub">${statsSummary.strikeCount} strikes • ${statsSummary.closeCount} spiral • ${statsSummary.missCount} miss</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Avg Search Time</div>
              <div class="kpi-val">${statsSummary.avgTimeSec !== null ? formatTime(statsSummary.avgTimeSec) : '—'}</div>
              <div class="kpi-sub">${
                statsSummary.bestStrikeTimeSec !== null
                  ? `Fastest strike ${formatTime(statsSummary.bestStrikeTimeSec)} • Total ${formatTime(statsSummary.totalTimeSec)}`
                  : statsSummary.bestTimeSec !== null
                    ? `Best ${formatTime(statsSummary.bestTimeSec)} • Total ${formatTime(statsSummary.totalTimeSec)}`
                    : 'No timed runs yet'
              }</div>
            </div>
          </div>

          <div class="streak-strip">
            <div><span>Today</span><strong>${statsSummary.drillsToday}</strong></div>
            <div><span>Hit Rate (≤1m)</span><strong>${statsSummary.hitRatePct !== null ? `${statsSummary.hitRatePct}%` : '—'}</strong></div>
            <div><span>Streak</span><strong>${statsSummary.currentStrikeStreak}</strong></div>
            <div><span>Best Streak</span><strong>${statsSummary.bestStrikeStreak}</strong></div>
          </div>

          <div class="cockpit-section-label">Recent Official Drills</div>
          ${
            recent.length === 0
              ? `<div class="stats-empty">Complete a practice drill with <strong>RF Field: Off</strong> to record your first official score.</div>`
              : `<div class="recent-list">
                  ${recent
                    .map((r) => {
                      const mName = BEACON_MODELS[r.modelId]?.name ?? r.modelId;
                      const gClass =
                        r.grade === 'strike'
                          ? 'verdict-strike'
                          : r.grade === 'close'
                            ? 'verdict-close'
                            : 'verdict-miss';
                      return `
                        <div class="recent-row">
                          <div class="recent-left">
                            <div class="recent-title">${mName} • ${r.spaceLabel}</div>
                            <div class="recent-sub">${r.dateKey} • ${formatTime(r.elapsedSec)}</div>
                          </div>
                          <div class="recent-right">
                            <span class="recent-err">${r.horizontalErrorM.toFixed(2)} m</span>
                            <span class="recent-grade ${gClass}">${formatGradeLabel(r.grade)}</span>
                          </div>
                        </div>`;
                    })
                    .join('')}
                </div>`
          }

          ${
            statsSummary.totalDrills > 0
              ? `<div class="subscreen-footer">
                  ${
                    confirmingStatsReset
                      ? `<div class="reset-confirm-row">
                          <button class="secondary-btn" id="btn-reset-cancel">Cancel</button>
                          <button class="danger-btn" id="btn-reset-confirm">Confirm Clear All</button>
                        </div>`
                      : `<button class="secondary-btn" id="btn-reset-stats" style="width:100%">Reset Official Stats</button>`
                  }
                </div>`
              : ''
          }
        </div>
      </div>
    `;

    bindBackToHome();
    document.getElementById('btn-reset-stats')?.addEventListener('click', () => {
      confirmingStatsReset = true;
      render();
    });
    document.getElementById('btn-reset-cancel')?.addEventListener('click', () => {
      confirmingStatsReset = false;
      render();
    });
    document.getElementById('btn-reset-confirm')?.addEventListener('click', () => {
      officialDrills = clearOfficialDrills();
      confirmingStatsReset = false;
      render();
    });
    return;
  }

  if (state.setupView === 'space') {
    appEl.innerHTML = `
      <div class="setup-screen subscreen ${slideClass}">
        <div class="subscreen-inner">
          <div class="subscreen-nav">
            <button class="nav-back-btn" id="btn-nav-back">‹ Back</button>
            <div class="subscreen-nav-title">Open Space</div>
            <button class="nav-done-btn" id="btn-nav-done">Done</button>
          </div>
          <div class="subscreen-lead">
            <div class="subscreen-heading">How big is your practice area?</div>
            <div class="subscreen-sub">Scales beacon spawn distance &amp; 457 kHz signal range to fit.</div>
          </div>

          <div class="space-visual-grid">
            ${SPACE_PRESET_LIST.map((p) => {
              const selected = state.selectedPreset === p.presetId;
              return `
                <button class="space-visual-tile ${selected ? 'selected' : ''}" data-preset="${p.presetId}">
                  <div class="space-diagram-box ${selected ? 'selected' : ''}">
                    ${renderSpaceDiagramSVG(p.presetId, selected)}
                  </div>
                  <div class="space-tile-title">${p.widthM} × ${p.lengthM} m</div>
                  <div class="space-tile-fidelity">${p.fidelity}</div>
                  <div class="space-tile-meta">Min ${p.minSpawnDistanceM}m • Range ${p.signalRangeM}m</div>
                  ${renderModeRecBadge(getSpaceRecommendedMode(p))}
                </button>`;
            }).join('')}
            <button class="space-visual-tile ${state.selectedPreset === 'custom' ? 'selected' : ''}" data-preset="custom">
              <div class="space-diagram-box ${state.selectedPreset === 'custom' ? 'selected' : ''}">
                ${renderSpaceDiagramSVG('custom', state.selectedPreset === 'custom')}
              </div>
              <div class="space-tile-title" id="custom-card-title">Custom (${cfg.widthM} × ${cfg.lengthM} m)</div>
              <div class="space-tile-fidelity">Dial in exact dimensions</div>
              <div class="space-tile-meta" id="custom-card-meta">Min ${cfg.minSpawnDistanceM}m • Range ${cfg.signalRangeM}m</div>
              ${renderModeRecBadge(getSpaceRecommendedMode(cfg))}
            </button>
          </div>

          ${
            state.selectedPreset === 'custom'
              ? `
            <div class="custom-panel subscreen-custom">
              <div class="slider-row">
                <div class="slider-head"><span>Width</span><strong id="val-width">${cfg.widthM} m</strong></div>
                <input type="range" id="sl-width" min="3" max="200" step="1" value="${cfg.widthM}" />
              </div>
              <div class="slider-row">
                <div class="slider-head"><span>Length (forward)</span><strong id="val-length">${cfg.lengthM} m</strong></div>
                <input type="range" id="sl-length" min="3" max="200" step="1" value="${cfg.lengthM}" />
              </div>
              <div class="slider-row">
                <div class="slider-head"><span>Min Spawn Distance</span><strong id="val-min">${cfg.minSpawnDistanceM} m</strong></div>
                <input type="range" id="sl-min" min="1.5" max="${getMaxValidMinSpawnDistance(cfg.widthM, cfg.lengthM)}" step="0.5" value="${Math.min(cfg.minSpawnDistanceM, getMaxValidMinSpawnDistance(cfg.widthM, cfg.lengthM))}" />
              </div>
              <div class="slider-row">
                <div class="slider-head"><span>Signal Acquisition Range</span><strong id="val-range">${cfg.signalRangeM} m</strong></div>
                <input type="range" id="sl-range" min="4" max="70" step="1" value="${cfg.signalRangeM}" />
              </div>
            </div>`
              : ''
          }

          <div class="subscreen-footer">
            <button class="primary-btn cockpit-cta" id="btn-space-confirm">USE ${activeSpace.widthM} × ${activeSpace.lengthM} M SPACE</button>
          </div>
        </div>
      </div>
    `;

    bindBackToHome();
    document.getElementById('btn-space-confirm')?.addEventListener('click', closeSetupSubscreen);
    appEl.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedPreset = btn.dataset.preset as SpacePresetId;
        state.setupSlideDir = 'none';
        savePrefs();
        render();
      });
    });

    const syncCustomDom = () => {
      const c = state.customConfig;
      const maxMin = getMaxValidMinSpawnDistance(c.widthM, c.lengthM);
      if (c.minSpawnDistanceM > maxMin) {
        c.minSpawnDistanceM = maxMin;
      }
      const minSlider = document.getElementById('sl-min') as HTMLInputElement | null;
      if (minSlider) {
        minSlider.max = String(maxMin);
        minSlider.value = String(c.minSpawnDistanceM);
      }
      const setText = (id: string, text: string) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
      };
      setText('val-width', `${c.widthM} m`);
      setText('val-length', `${c.lengthM} m`);
      setText('val-min', `${c.minSpawnDistanceM} m`);
      setText('val-range', `${c.signalRangeM} m`);
      setText('custom-card-title', `Custom (${c.widthM} × ${c.lengthM} m)`);
      setText('custom-card-meta', `Min ${c.minSpawnDistanceM}m • Range ${c.signalRangeM}m`);
      setText('btn-space-confirm', `USE ${c.widthM} × ${c.lengthM} M SPACE`);
      savePrefs();
    };

    const bindSlider = (id: string, onChange: (v: number) => void) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      el?.addEventListener('input', () => {
        onChange(parseFloat(el.value));
        syncCustomDom();
      });
    };
    bindSlider('sl-width', (v) => (state.customConfig.widthM = v));
    bindSlider('sl-length', (v) => (state.customConfig.lengthM = v));
    bindSlider('sl-min', (v) => (state.customConfig.minSpawnDistanceM = v));
    bindSlider('sl-range', (v) => (state.customConfig.signalRangeM = v));
    return;
  }

  if (state.setupView === 'beacon') {
    const brandModels = getModelsForBrand(state.selectedBrand);
    appEl.innerHTML = `
      <div class="setup-screen subscreen ${slideClass}">
        <div class="subscreen-inner">
          <div class="subscreen-nav">
            <button class="nav-back-btn" id="btn-nav-back">‹ Back</button>
            <div class="subscreen-nav-title">Avalanche Beacon</div>
            <button class="nav-done-btn" id="btn-nav-done">Done</button>
          </div>
          <div class="subscreen-lead">
            <div class="subscreen-heading">Select brand &amp; transceiver</div>
            <div class="subscreen-sub">Each model replicates its real LCD, arrow behavior, and audio cadence.</div>
          </div>

          <div class="brand-pills" role="tablist" aria-label="Beacon brand">
            ${BEACON_BRANDS.map(
              (b) => `
              <button class="brand-pill ${state.selectedBrand === b.id ? 'active' : ''}" data-brand="${b.id}" role="tab" aria-selected="${state.selectedBrand === b.id}">
                ${b.label}
              </button>`
            ).join('')}
          </div>

          <div class="beacon-visual-grid ${brandModels.length === 1 ? 'single-col' : ''}">
            ${brandModels
              .map(
                (m) => `
              <button class="beacon-visual-card ${state.selectedModel === m.id ? 'selected' : ''}" data-model="${m.id}">
                <div class="beacon-card-preview" aria-hidden="true">
                  <div class="beacon-card-scale">
                    ${renderBeaconFace(m.id, HERO_PREVIEW_READING, null)}
                  </div>
                </div>
                <div class="beacon-card-name">${m.name}</div>
                <div class="beacon-card-meta">${m.brand} • ${m.realRangeM}m spec</div>
                <div class="beacon-card-tagline">${m.tagline}</div>
              </button>`
              )
              .join('')}
          </div>

          <div class="subscreen-footer">
            <button class="primary-btn cockpit-cta" id="btn-beacon-confirm">USE ${activeModel.name.toUpperCase()}</button>
          </div>
        </div>
      </div>
    `;

    bindBackToHome();
    document.getElementById('btn-beacon-confirm')?.addEventListener('click', closeSetupSubscreen);
    appEl.querySelectorAll<HTMLButtonElement>('[data-brand]').forEach((btn, idx, list) => {
      const selectBrand = (brand: BeaconBrandId, focusTab: boolean) => {
        state.selectedBrand = brand;
        const models = getModelsForBrand(brand);
        if (models.length > 0 && !models.some((m) => m.id === state.selectedModel)) {
          state.selectedModel = models[0].id;
        }
        state.setupSlideDir = 'none';
        savePrefs();
        render();
        if (focusTab) {
          appEl.querySelector<HTMLButtonElement>(`[data-brand="${brand}"]`)?.focus();
        }
      };
      btn.addEventListener('click', () => {
        selectBrand(btn.dataset.brand as BeaconBrandId, true);
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length;
          selectBrand(list[nextIdx].dataset.brand as BeaconBrandId, true);
        }
      });
    });

    appEl.querySelectorAll<HTMLButtonElement>('[data-model]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedModel = btn.dataset.model as BeaconModelId;
        state.selectedBrand = BEACON_MODELS[state.selectedModel].brandId;
        state.setupSlideDir = 'none';
        savePrefs();
        render();
      });
    });
    return;
  }

  if (state.setupView === 'scenario') {
    const bCount = state.scenario.burialCount;
    const sCount = state.scenario.searcherCount;
    appEl.innerHTML = `
      <div class="setup-screen subscreen ${slideClass}">
        <div class="subscreen-inner">
          <div class="subscreen-nav">
            <button class="nav-back-btn" id="btn-nav-back">‹ Back</button>
            <div class="subscreen-nav-title">Search Scenario</div>
            <button class="nav-done-btn" id="btn-nav-done">Done</button>
          </div>
          <div class="subscreen-lead">
            <div class="subscreen-heading">Burials &amp; Rescue Team</div>
            <div class="subscreen-sub">Practice single or multi-burial marking alongside companion searchers running parallel strip lanes.</div>
          </div>

          <div class="cockpit-section-label">Buried Transmitters</div>
          <div class="scenario-pill-grid">
            ${([1, 2, 3] as BurialCount[])
              .map(
                (n) => `
              <button class="scenario-choice-card ${bCount === n ? 'selected' : ''}" data-burials="${n}">
                <div class="scenario-choice-num">${n}</div>
                <div class="scenario-choice-label">${n === 1 ? 'Single Burial' : `${n} Burials`}</div>
                <div class="scenario-choice-sub">${n === 1 ? 'Classic 1-victim search' : 'Probe & Mark each victim'}</div>
              </button>`
              )
              .join('')}
          </div>

          <div class="cockpit-section-label">Searchers on Debris</div>
          <div class="scenario-pill-grid">
            ${([1, 2, 3] as SearcherCount[])
              .map(
                (n) => `
              <button class="scenario-choice-card ${sCount === n ? 'selected' : ''}" data-searchers="${n}">
                <div class="scenario-choice-num">${n}</div>
                <div class="scenario-choice-label">${n === 1 ? 'Solo' : `${n} Searchers`}</div>
                <div class="scenario-choice-sub">${n === 1 ? 'Just you on the slope' : `You + ${n - 1} AI lane ${n - 1 === 1 ? 'partner' : 'partners'}`}</div>
              </button>`
              )
              .join('')}
          </div>

          <div class="scenario-tip-box">
            <strong>Tip:</strong> In multi-burial drills, probing marks the closest victim and switches your beacon to the next unmarked transmitter. Companion searchers run parallel strip lanes and call out signal hits.
          </div>

          <div class="subscreen-footer">
            <button class="primary-btn cockpit-cta" id="btn-scenario-confirm">USE ${bCount} ${bCount === 1 ? 'BURIAL' : 'BURIALS'} • ${sCount === 1 ? 'SOLO' : `${sCount} SEARCHERS`}</button>
          </div>
        </div>
      </div>
    `;

    bindBackToHome();
    document.getElementById('btn-scenario-confirm')?.addEventListener('click', closeSetupSubscreen);
    appEl.querySelectorAll<HTMLButtonElement>('[data-burials]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scenario.burialCount = Number(btn.dataset.burials) as BurialCount;
        state.setupSlideDir = 'none';
        savePrefs();
        render();
      });
    });
    appEl.querySelectorAll<HTMLButtonElement>('[data-searchers]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scenario.searcherCount = Number(btn.dataset.searchers) as SearcherCount;
        state.setupSlideDir = 'none';
        savePrefs();
        render();
      });
    });
    return;
  }

  const scenarioSummary = `${state.scenario.burialCount} ${state.scenario.burialCount === 1 ? 'Burial' : 'Burials'} • ${state.scenario.searcherCount === 1 ? 'Solo' : `${state.scenario.searcherCount} Searchers`}`;
  const recMode = getSpaceRecommendedMode(activeSpace);
  const showModeRecCallout =
    (recMode === 'joystick' && effectiveMode === 'arcore') ||
    (recMode === 'arcore' && effectiveMode === 'simulated' && nativeOk);

  appEl.innerHTML = `
    <div class="setup-screen cockpit-screen ${slideClass}">
      <div class="cockpit-inner">
        <div class="app-header cockpit-header">
          <div class="brand-lockup">
            <img src="./favicon.svg" alt="BeaconAR" class="app-logo" />
            <h1 class="app-title">Beacon<span>AR</span></h1>
          </div>
          <span class="tracking-badge ${nativeOk ? 'ready' : 'sim'}">
            ${nativeOk ? 'ARCore Ready' : 'Joystick Mode'}
          </span>
        </div>

        <div class="hero-kit-card">
          <div class="hero-kit-top">
            <div class="hero-beacon-slot" aria-hidden="true">
              <div class="hero-beacon-scale">
                ${renderBeaconFace(state.selectedModel, HERO_PREVIEW_READING, null)}
              </div>
            </div>
            <div class="hero-kit-info">
              <div class="hero-eyebrow">Active Drill Kit</div>
              <div class="hero-model-name">${activeModel.name}</div>
              <div class="hero-space-line">${spaceCompact}</div>
              <div class="hero-badges">
                <span class="kit-badge">${scenarioSummary}</span>
                <span class="kit-badge ${state.easyMode ? 'kit-badge-orange' : ''}">
                  ${state.easyMode ? 'Training RF On' : 'Regular Mode'}
                </span>
              </div>
            </div>
          </div>
          <button class="primary-btn cockpit-cta" id="btn-start">START PRACTICE DRILL</button>
        </div>

        <div class="cockpit-section-label">Customize Drill</div>
        <div class="cockpit-rows">
          <button class="cockpit-row-btn" id="btn-open-space">
            <div class="cockpit-row-text">
              <div class="cockpit-row-title">Open Space — ${spaceTitle}</div>
              <div class="cockpit-row-sub">${activeSpace.fidelity} • ${recMode === 'joystick' ? 'Best: Joystick' : recMode === 'arcore' ? 'Best: ARCore' : 'ARCore or Joystick'}</div>
            </div>
            <span class="cockpit-row-chev" aria-hidden="true">›</span>
          </button>

          <button class="cockpit-row-btn" id="btn-open-scenario">
            <div class="cockpit-row-text">
              <div class="cockpit-row-title">Scenario — ${scenarioSummary}</div>
              <div class="cockpit-row-sub">${state.scenario.burialCount > 1 ? 'Multi-burial probe & mark' : 'Single burial'} • ${state.scenario.searcherCount > 1 ? `${state.scenario.searcherCount - 1} AI strip ${state.scenario.searcherCount - 1 === 1 ? 'partner' : 'partners'}` : 'Solo search'}</div>
            </div>
            <span class="cockpit-row-chev" aria-hidden="true">›</span>
          </button>

          <button class="cockpit-row-btn" id="btn-open-beacon">
            <div class="cockpit-row-text">
              <div class="cockpit-row-title">Beacon — ${activeModel.name}</div>
              <div class="cockpit-row-sub">${activeModel.brand} • ${BEACON_BRANDS.length} brands • ${totalModels} models</div>
            </div>
            <span class="cockpit-row-chev" aria-hidden="true">›</span>
          </button>
        </div>

        <div class="cockpit-section-label">Quick Toggles</div>
        <div class="quick-toggle-row">
          <button class="quick-chip ${state.cameraPassthrough ? 'chip-dark' : ''}" id="btn-toggle-cam">
            Cam: ${state.cameraPassthrough ? 'On' : 'Off'}
          </button>
          <button class="quick-chip ${state.easyMode ? 'chip-orange' : ''}" id="btn-toggle-rf">
            RF Field: ${state.easyMode ? 'On' : 'Off'}
          </button>
          <button class="quick-chip ${effectiveMode === 'arcore' ? 'chip-blue' : ''}" id="btn-toggle-mode" ${nativeOk ? '' : 'title="Practice anywhere with the on-screen joystick (ARCore unavailable here)"'}>
            Mode: ${effectiveMode === 'arcore' ? 'ARCore' : 'Joystick'}
          </button>
        </div>
        ${
          showModeRecCallout
            ? `<div class="mode-rec-banner">
                <span>${
                  recMode === 'joystick'
                    ? `<strong>Joystick recommended</strong> for ${activeSpace.widthM}×${activeSpace.lengthM}m strips — much easier to cover large debris fields.`
                    : `<strong>ARCore walk recommended</strong> for compact ${activeSpace.widthM}×${activeSpace.lengthM}m spaces.`
                }</span>
                <button class="mode-rec-switch-btn" id="btn-apply-rec-mode">Use ${recMode === 'joystick' ? 'Joystick' : 'ARCore'}</button>
              </div>`
            : `<div class="mode-hint-line">
                ${
                  recMode === 'joystick'
                    ? '<strong>Joystick recommended:</strong> ideal for large 50m–200m strip searches without needing an open avalanche slope.'
                    : effectiveMode === 'arcore'
                      ? '<strong>ARCore:</strong> walk outdoors with camera tracking. Tap Mode to switch to Joystick when you have no room to walk.'
                      : '<strong>Joystick:</strong> practice anywhere with the on-screen thumbstick + precision Bracket Search pad.'
                }
              </div>`
        }

        <button class="cockpit-stats-bar" id="btn-open-stats">
          <span class="stats-last">${statsBarLeft}</span>
          <span class="stats-count">${statsBarRight}</span>
        </button>
      </div>
    </div>
  `;

  document.getElementById('btn-start')?.addEventListener('click', () => {
    void startPractice();
  });

  document.getElementById('btn-open-space')?.addEventListener('click', () => {
    openSetupSubscreen('space');
  });

  document.getElementById('btn-open-scenario')?.addEventListener('click', () => {
    openSetupSubscreen('scenario');
  });

  document.getElementById('btn-open-beacon')?.addEventListener('click', () => {
    openSetupSubscreen('beacon');
  });

  document.getElementById('btn-apply-rec-mode')?.addEventListener('click', () => {
    if (!nativeOk) return;
    state.preferredMode = recMode === 'joystick' ? 'simulated' : 'arcore';
    savePrefs();
    render();
  });

  document.getElementById('btn-open-stats')?.addEventListener('click', () => {
    officialDrills = loadOfficialDrills();
    confirmingStatsReset = false;
    openSetupSubscreen('stats');
  });

  document.getElementById('btn-toggle-cam')?.addEventListener('click', () => {
    state.cameraPassthrough = !state.cameraPassthrough;
    savePrefs();
    render();
  });

  document.getElementById('btn-toggle-rf')?.addEventListener('click', () => {
    if (!state.easyMode) {
      showRfConfirmModal(false, () => {
        state.easyMode = true;
        savePrefs();
        render();
      });
      return;
    }
    state.easyMode = false;
    savePrefs();
    render();
  });

  document.getElementById('btn-toggle-mode')?.addEventListener('click', () => {
    if (!nativeOk) return;
    state.preferredMode = state.preferredMode === 'arcore' ? 'simulated' : 'arcore';
    savePrefs();
    render();
  });
}

function showRfConfirmModal(inDrill: boolean, onConfirm: () => void): void {
  document.getElementById('rf-confirm-overlay')?.remove();
  const overlayEl = document.createElement('div');
  overlayEl.id = 'rf-confirm-overlay';
  overlayEl.className = 'rf-modal-backdrop';
  overlayEl.setAttribute('role', 'dialog');
  overlayEl.setAttribute('aria-modal', 'true');
  overlayEl.setAttribute('aria-labelledby', 'rf-modal-title');
  overlayEl.innerHTML = `
    <div class="rf-modal-card">
      <div class="rf-modal-badge">EASY MODE • UNRANKED</div>
      <h2 class="rf-modal-title" id="rf-modal-title">${
        inDrill ? 'Turn on RF Field mid-drill?' : 'Turn on Easy Mode (RF Field)?'
      }</h2>
      <p class="rf-modal-body">${
        inDrill
          ? 'Showing live 457 kHz flux lines helps you learn how beacons follow curved fields, but <strong>this drill will no longer count toward your Official Stats</strong>.'
          : 'Live 457 kHz flux lines help you learn how beacons follow curved fields, but <strong>drills with RF Field enabled will not count toward your Official Stats</strong>.'
      }</p>
      <div class="rf-modal-actions">
        <button class="secondary-btn rf-modal-btn" id="rf-modal-cancel">${
          inDrill ? 'Keep Ranked' : 'Cancel'
        }</button>
        <button class="primary-btn rf-modal-btn" id="rf-modal-confirm">${
          inDrill ? 'Turn RF On' : 'Enable RF Field'
        }</button>
      </div>
    </div>
  `;

  const close = () => {
    appEl.inert = false;
    window.removeEventListener('keydown', onKeyDown);
    overlayEl.remove();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  overlayEl.addEventListener('click', (e) => {
    if (e.target === overlayEl) close();
  });
  appEl.inert = true;
  document.body.appendChild(overlayEl);
  window.addEventListener('keydown', onKeyDown);

  const cancelBtn = document.getElementById('rf-modal-cancel');
  cancelBtn?.addEventListener('click', close);
  cancelBtn?.focus();
  document.getElementById('rf-modal-confirm')?.addEventListener('click', () => {
    close();
    onConfirm();
  });
}

function renderJoystickHTML(prefix: string): string {
  const isBracket = tracker.isSimBracketMode();
  if (isBracket) {
    const lowStr = lowestReadingM !== null ? `${lowestReadingM.toFixed(1)}m` : '--.-m';
    return `
      <div class="bracket-dock" id="${prefix}-bracket-dock" aria-label="Precision bracket search controls">
        <div class="bracket-head">
          <span class="bracket-badge">BRACKET SEARCH • HEADING LOCKED</span>
          <div class="bracket-low-group">
            <span class="bracket-low-pill">LOW <strong id="bracket-low-val">${lowStr}</strong></span>
            <button class="bracket-mini-btn" id="${prefix}-bracket-reset-low">Reset</button>
            <button class="bracket-exit-btn" id="${prefix}-sim-bracket">Exit</button>
          </div>
        </div>
        <div class="bracket-grid" role="group" aria-label="Precision bracket search grid">
          <button class="bracket-step-btn bracket-up" data-bstep="0,1" aria-label="Step forward 15cm">▲<span>+15cm</span></button>
          <button class="bracket-step-btn bracket-left" data-bstep="-1,0" aria-label="Step left 15cm">◀<span>15cm</span></button>
          <div class="bracket-center">
            <span>TAP STEP</span>
            <small>HOLD GLIDE</small>
          </div>
          <button class="bracket-step-btn bracket-right" data-bstep="1,0" aria-label="Step right 15cm">▶<span>15cm</span></button>
          <button class="bracket-step-btn bracket-down" data-bstep="0,-1" aria-label="Step back 15cm">▼<span>-15cm</span></button>
        </div>
      </div>`;
  }

  return `
    <div class="joystick-dock" aria-label="On-screen movement and camera controls">
      <div class="joy-pad" id="${prefix}-joy-pad" role="slider" aria-label="Walk and strafe joystick">
        <span class="joy-dir joy-up" aria-hidden="true">▲</span>
        <span class="joy-dir joy-down" aria-hidden="true">▼</span>
        <span class="joy-dir joy-left" aria-hidden="true">◀</span>
        <span class="joy-dir joy-right" aria-hidden="true">▶</span>
        <div class="joy-knob" id="${prefix}-joy-knob"></div>
      </div>
      <div class="joy-side">
        <div class="look-pad" id="${prefix}-look-pad" role="slider" aria-label="Turn camera left or right">
          <span class="look-dir look-left" aria-hidden="true">↺</span>
          <span class="look-label">CAMERA</span>
          <span class="look-dir look-right" aria-hidden="true">↻</span>
          <div class="look-knob" id="${prefix}-look-knob"></div>
        </div>
        <button class="joy-height-btn" id="${prefix}-sim-bracket">
          Bracket Search
        </button>
      </div>
    </div>`;
}

function bindJoystick(prefix: string): void {
  tracker.setSimInput(0, 0, 0);

  const bracketBtn = document.getElementById(`${prefix}-sim-bracket`);
  bracketBtn?.addEventListener('click', () => {
    tracker.toggleSimBracketMode();
    render();
  });

  const resetLowBtn = document.getElementById(`${prefix}-bracket-reset-low`);
  resetLowBtn?.addEventListener('click', () => {
    lowestReadingM = null;
    session?.resetLowestReading();
    updateSearchHudInPlace();
  });

  const bracketDock = document.getElementById(`${prefix}-bracket-dock`);
  if (bracketDock) {
    bracketDock.querySelectorAll<HTMLButtonElement>('[data-bstep]').forEach((btn) => {
      const [rightSign, fwdSign] = (btn.dataset.bstep || '0,0').split(',').map(Number);
      let holdTimer: number | null = null;
      let isHolding = false;

      const endPress = (applyTapStep: boolean) => {
        if (holdTimer !== null) {
          window.clearTimeout(holdTimer);
          holdTimer = null;
        }
        btn.classList.remove('active');
        if (isHolding) {
          isHolding = false;
          tracker.setSimMove(0, 0);
        } else if (applyTapStep) {
          // Crisp 0.15 m micro-step along locked heading axis
          tracker.bracketStep(fwdSign * 0.15, rightSign * 0.15);
        }
      };

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        btn.classList.add('active');
        isHolding = false;
        holdTimer = window.setTimeout(() => {
          isHolding = true;
          tracker.setSimMove(fwdSign, rightSign);
        }, 170);
      });

      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        endPress(true);
      });
      btn.addEventListener('pointercancel', () => endPress(false));
      btn.addEventListener('lostpointercapture', () => endPress(false));
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (e.repeat) return;
          tracker.bracketStep(fwdSign * 0.15, rightSign * 0.15);
        }
      });
    });
    return;
  }

  const pad = document.getElementById(`${prefix}-joy-pad`);
  const knob = document.getElementById(`${prefix}-joy-knob`);
  const lookPad = document.getElementById(`${prefix}-look-pad`);
  const lookKnob = document.getElementById(`${prefix}-look-knob`);
  if (!pad || !knob) return;

  const deadzone = 0.12;
  const shape = (v: number): number => {
    const a = Math.abs(v);
    if (a < deadzone) return 0;
    return Math.sign(v) * ((a - deadzone) / (1 - deadzone));
  };

  let movePointerId: number | null = null;

  const updateMoveFromClient = (clientX: number, clientY: number) => {
    const rect = pad.getBoundingClientRect();
    const maxRadius = Math.max(20, rect.width / 2 - 16);
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;

    const normX = dx / maxRadius;
    const normY = dy / maxRadius;
    // Up (-Y) = walk forward (+1), Right (+X) = strafe right (+1)
    tracker.setSimMove(shape(-normY), shape(normX));
  };

  const resetMoveStick = () => {
    movePointerId = null;
    pad.classList.remove('dragging');
    knob.style.transform = 'translate(0px, 0px)';
    tracker.setSimMove(0, 0);
  };

  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    movePointerId = e.pointerId;
    pad.setPointerCapture(e.pointerId);
    pad.classList.add('dragging');
    updateMoveFromClient(e.clientX, e.clientY);
  });

  pad.addEventListener('pointermove', (e) => {
    if (movePointerId !== e.pointerId) return;
    e.preventDefault();
    updateMoveFromClient(e.clientX, e.clientY);
  });

  pad.addEventListener('pointerup', (e) => {
    if (movePointerId !== e.pointerId) return;
    resetMoveStick();
  });

  pad.addEventListener('pointercancel', (e) => {
    if (movePointerId !== e.pointerId) return;
    resetMoveStick();
  });

  pad.addEventListener('lostpointercapture', (e) => {
    if (movePointerId !== e.pointerId) return;
    resetMoveStick();
  });

  if (lookPad && lookKnob) {
    let lookPointerId: number | null = null;

    const updateLookFromClient = (clientX: number) => {
      const rect = lookPad.getBoundingClientRect();
      const maxX = Math.max(18, rect.width / 2 - 20);
      const cx = rect.left + rect.width / 2;
      const dx = Math.max(-maxX, Math.min(maxX, clientX - cx));
      lookKnob.style.transform = `translateX(${dx}px)`;
      const normX = dx / maxX;
      // Dragging left (-X) turns camera left (+turnRate); dragging right (+X) turns right (-turnRate)
      tracker.setSimTurn(shape(-normX));
    };

    const resetLook = () => {
      lookPointerId = null;
      lookPad.classList.remove('dragging');
      lookKnob.style.transform = 'translateX(0px)';
      tracker.setSimTurn(0);
    };

    lookPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lookPointerId = e.pointerId;
      lookPad.setPointerCapture(e.pointerId);
      lookPad.classList.add('dragging');
      updateLookFromClient(e.clientX);
    });

    lookPad.addEventListener('pointermove', (e) => {
      if (lookPointerId !== e.pointerId) return;
      e.preventDefault();
      updateLookFromClient(e.clientX);
    });

    lookPad.addEventListener('pointerup', (e) => {
      if (lookPointerId !== e.pointerId) return;
      resetLook();
    });

    lookPad.addEventListener('pointercancel', (e) => {
      if (lookPointerId !== e.pointerId) return;
      resetLook();
    });

    lookPad.addEventListener('lostpointercapture', (e) => {
      if (lookPointerId !== e.pointerId) return;
      resetLook();
    });
  }
}

function renderSearching(): void {
  const initialReading: BeaconReading = latestReading ?? {
    hasSignal: false,
    displayDistanceM: null,
    trueSlantDistanceM: 99,
    trueHorizontalDistanceM: 99,
    fluxBearingRad: 0,
    isUTurn: false,
    isFineSearch: false,
    signalStrength: 0,
    beepIntervalMs: null,
  };

  appEl.innerHTML = `
    <div class="search-screen">
      <div class="hud-top">
        <div class="hud-pill">
          <span id="hud-track-dot" class="hud-dot"></span>
          <span id="hud-track-label">${state.activeMode === 'arcore' ? 'ARCore 6DoF' : 'Joystick'}</span>
          <span style="opacity:0.4">•</span>
          <span id="hud-timer">0:00</span>
        </div>
        <div class="hud-actions">
          <button class="icon-btn" id="btn-rf">${state.easyMode ? 'RF On' : 'RF Off'}</button>
          <button class="icon-btn" id="btn-mute">${audio.isMuted() ? 'Muted' : 'Sound'}</button>
          <button class="icon-btn" id="btn-bg">${state.cameraPassthrough ? 'Cam On' : 'Cam Off'}</button>
          <button class="icon-btn" id="btn-abort">Exit</button>
        </div>
      </div>

      <div class="hud-banners">
        <div id="hud-companion-banner" class="hud-banner companion-banner hidden"></div>
        <div id="hud-mark-banner" class="hud-banner mark-banner hidden"></div>
      </div>

      <div class="beacon-stage ${state.cameraPassthrough && state.activeMode === 'arcore' ? 'translucent' : ''} ${state.easyMode ? 'easy-docked' : ''}">
        <div id="beacon-face-host">
          ${renderBeaconFace(state.selectedModel, initialReading, lowestReadingM, session?.getMultiInfo())}
        </div>
      </div>

      <div class="hud-bottom">
        ${state.activeMode === 'simulated' ? renderJoystickHTML('search') : ''}
        <button class="probe-btn" id="btn-probe">START PROBING (GUESS HERE)</button>
      </div>
    </div>
  `;

  document.getElementById('btn-rf')?.addEventListener('click', () => {
    if (!state.easyMode && !usedEasyModeInDrill) {
      showRfConfirmModal(true, () => {
        state.easyMode = true;
        usedEasyModeInDrill = true;
        savePrefs();
        render();
      });
      return;
    }
    state.easyMode = !state.easyMode;
    if (state.easyMode) {
      usedEasyModeInDrill = true;
    }
    savePrefs();
    render();
  });
  document.getElementById('btn-mute')?.addEventListener('click', () => {
    audio.setMuted(!audio.isMuted());
    render();
  });
  document.getElementById('btn-bg')?.addEventListener('click', () => {
    state.cameraPassthrough = !state.cameraPassthrough;
    savePrefs();
    render();
  });
  document.getElementById('btn-abort')?.addEventListener('click', () => {
    void returnToSetup();
  });
  document.getElementById('btn-probe')?.addEventListener('click', () => {
    triggerProbe();
  });

  bindJoystick('search');
}

function renderResult(): void {
  if (!probeResult || !session) return;
  const r = probeResult;

  const verdictLabel =
    r.grade === 'strike'
      ? 'PROBE STRIKE (≤ 0.5m)'
      : r.grade === 'close'
      ? 'SPIRAL HIT (≤ 1.0m)'
      : 'MISSED (> 1.0m)';

  const verdictClass =
    r.grade === 'strike' ? 'verdict-strike' : r.grade === 'close' ? 'verdict-close' : 'verdict-miss';

  appEl.innerHTML = `
    <div class="result-overlay">
      <div class="result-top-bar">
        <span class="hud-pill">AR Reveal Active</span>
        <div class="hud-actions">
          <button class="icon-btn" id="btn-end-rf">${state.showEndField ? 'RF Field On' : 'RF Field Off'}</button>
          <button class="icon-btn" id="btn-toggle-card">
            ${state.resultCollapsed ? 'Show Summary' : 'Inspect AR'}
          </button>
        </div>
      </div>

      ${
        state.activeMode === 'simulated' && state.resultCollapsed
          ? `<div style="pointer-events:auto;margin-bottom:8px">${renderJoystickHTML('res')}</div>`
          : ''
      }

      <div class="result-card ${state.resultCollapsed ? 'collapsed' : ''}">
        <div class="verdict-row">
          <span class="verdict-badge ${verdictClass}">${verdictLabel}</span>
          <span style="font-size:12px;color:var(--muted);font-weight:700">${BEACON_MODELS[state.selectedModel].name}</span>
        </div>

        <div class="error-big">${r.horizontalErrorM.toFixed(2)} m off</div>
        ${
          lastProbeCounted
            ? ''
            : `<div class="unranked-note">Easy Mode active during drill — excluded from Official Stats</div>`
        }
        <p class="error-sub">
          ${
            r.grade === 'strike'
              ? 'Direct hit — your first probe would strike the target.'
              : r.grade === 'close'
              ? 'Close enough to hit on the first spiral ring (25–50 cm spacing).'
              : 'Keep bracketing slowly along two perpendicular axes to find the lowest reading.'
          }
        </p>

        ${
          state.resultCollapsed
            ? ''
            : `
          <div class="stats-grid">
            <div class="stat-box">
              <div class="stat-val">${r.transmitter.burialDepthM.toFixed(1)}m</div>
              <div class="stat-lbl">Burial</div>
            </div>
            <div class="stat-box">
              <div class="stat-val">${formatTime(r.elapsedSec)}</div>
              <div class="stat-lbl">Time</div>
            </div>
            <div class="stat-box">
              <div class="stat-val">${r.pathLengthM.toFixed(1)}m</div>
              <div class="stat-lbl">Walked</div>
            </div>
            <div class="stat-box">
              <div class="stat-val">${r.lowestReadingM !== null ? `${r.lowestReadingM.toFixed(1)}m` : '--'}</div>
              <div class="stat-lbl">Low Read</div>
            </div>
          </div>

          <div class="radar-wrap">
            ${renderDebriefRadarSVG(session.area, r, state.showEndField)}
            <div class="radar-legend">
              <span><i class="legend-dot" style="background:#f97316"></i>Beacon</span>
              <span><i class="legend-dot" style="background:#38bdf8"></i>Probe</span>
              <span><i class="legend-dot" style="background:#60a5fa"></i>Path</span>
              <span><i class="legend-dot" style="background:#c084fc"></i>RF Flux</span>
            </div>
            <p class="rf-explain">
              Violet loops show the 457 kHz dipole field — beacons follow these curved flux lines rather than pointing straight at the burial.
            </p>
          </div>`
        }

        ${
          r.burialProbes && r.burialProbes.length > 1
            ? `<div class="multi-probe-list">
                ${r.burialProbes
                  .map(
                    (bp) => `<div class="multi-probe-row">
                      <span>Burial #${bp.transmitterIndex + 1}</span>
                      <strong>${bp.horizontalErrorM.toFixed(2)} m off</strong>
                    </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div class="result-actions">
          <button class="secondary-btn" id="btn-setup">Change Setup</button>
          <button class="primary-btn" style="padding:12px 14px;font-size:14px" id="btn-again">New Spawn</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-end-rf')?.addEventListener('click', () => {
    state.showEndField = !state.showEndField;
    render();
  });
  document.getElementById('btn-toggle-card')?.addEventListener('click', () => {
    state.resultCollapsed = !state.resultCollapsed;
    render();
  });
  document.getElementById('btn-setup')?.addEventListener('click', () => {
    void returnToSetup();
  });
  document.getElementById('btn-again')?.addEventListener('click', () => {
    void startPractice();
  });

  bindJoystick('res');
}

// Keyboard controls for desktop Virtual Walk testing (WASD / Arrow keys / Space to probe)
const keysDown = new Set<string>();
const MOVE_KEYS = new Set(['KeyW', 'ArrowUp', 'KeyS', 'ArrowDown']);
const TURN_KEYS = new Set(['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight']);
function syncKeyboardSim(changedCode: string): void {
  if (state.activeMode !== 'simulated') return;
  if (tracker.isSimBracketMode()) {
    if (MOVE_KEYS.has(changedCode) || TURN_KEYS.has(changedCode)) {
      const rawFwd =
        (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0) -
        (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
      const rawRight =
        (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) -
        (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
      const mag = Math.hypot(rawFwd, rawRight);
      const scale = mag > 1 ? 1 / mag : 1;
      tracker.setSimMove(rawFwd * scale, rawRight * scale);
    }
    return;
  }
  if (MOVE_KEYS.has(changedCode)) {
    const fwd =
      (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0) -
      (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
    tracker.setSimMove(fwd, 0);
  }
  if (TURN_KEYS.has(changedCode)) {
    const turn =
      (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0) -
      (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0);
    tracker.setSimTurn(turn);
  }
}

window.addEventListener('keydown', (e) => {
  if (document.getElementById('rf-confirm-overlay')) return;
  if (state.screen === 'setup' && state.setupView !== 'home' && e.key === 'Escape') {
    closeSetupSubscreen();
    return;
  }
  const isInteractiveTarget =
    e.target instanceof HTMLElement && Boolean(e.target.closest('button, input, select, textarea'));
  if (state.screen === 'searching' && e.code === 'Space' && !isInteractiveTarget) {
    e.preventDefault();
    if (e.repeat) return;
    triggerProbe();
    return;
  }
  if (state.screen === 'searching' && state.activeMode === 'simulated' && e.code === 'KeyC') {
    if (e.repeat) return;
    tracker.toggleSimBracketMode();
    render();
    return;
  }
  if (e.repeat) return;
  keysDown.add(e.code);
  syncKeyboardSim(e.code);
});
window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  syncKeyboardSim(e.code);
});

// Horizontal swipe anywhere above the dock pans the camera left/right in Joystick mode
let swipeLookPointerId: number | null = null;
let swipeLookLastX = 0;

appEl.addEventListener('pointerdown', (e) => {
  if (state.activeMode !== 'simulated') return;
  const inSimView =
    state.screen === 'searching' || (state.screen === 'result' && state.resultCollapsed);
  if (!inSimView) return;
  if (
    e.target instanceof Element &&
    e.target.closest('button, input, select, textarea, .joystick-dock, .result-card, .hud-top')
  ) {
    return;
  }
  swipeLookPointerId = e.pointerId;
  swipeLookLastX = e.clientX;
  appEl.setPointerCapture(e.pointerId);
});

appEl.addEventListener('pointermove', (e) => {
  if (swipeLookPointerId !== e.pointerId) return;
  const dx = e.clientX - swipeLookLastX;
  swipeLookLastX = e.clientX;
  // Horizontal pan only (up/down ignored)
  tracker.rotateSimYaw(-dx * 0.0065);
});

const clearSwipeLook = (e: PointerEvent) => {
  if (swipeLookPointerId !== e.pointerId) return;
  swipeLookPointerId = null;
};
appEl.addEventListener('pointerup', clearSwipeLook);
appEl.addEventListener('pointercancel', clearSwipeLook);
appEl.addEventListener('lostpointercapture', clearSwipeLook);

async function boot(): Promise<void> {
  const status = await tracker.checkNativeSupport();
  if (!status.supported) {
    state.preferredMode = 'simulated';
  }
  render();
}

void boot();
