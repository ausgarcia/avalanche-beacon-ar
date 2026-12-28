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
import type {
  BeaconBrandId,
  BeaconModelId,
  BeaconReading,
  Pose6DoF,
  ProbeResult,
  SpaceConfig,
  SpacePresetId,
} from './sim/types';
import { renderBeaconFace } from './ui/beacons';
import { renderDebriefRadarSVG } from './ui/radar';

type Screen = 'setup' | 'searching' | 'result';

interface AppState {
  screen: Screen;
  selectedPreset: SpacePresetId;
  customConfig: SpaceConfig;
  selectedBrand: BeaconBrandId;
  selectedModel: BeaconModelId;
  preferredMode: TrackerMode;
  activeMode: TrackerMode;
  showBoundary: boolean;
  solidBackdrop: boolean;
  easyMode: boolean;
  showEndField: boolean;
  theme: 'dark' | 'light';
  resultCollapsed: boolean;
}

const state: AppState = {
  screen: 'setup',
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
  selectedBrand: 'mammut',
  selectedModel: 'barryvox',
  preferredMode: 'arcore',
  activeMode: 'simulated',
  showBoundary: true,
  solidBackdrop: false,
  easyMode: false,
  showEndField: true,
  theme: 'dark',
  resultCollapsed: false,
};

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

function getActiveSpaceConfig(): SpaceConfig {
  if (state.selectedPreset === 'custom') return state.customConfig;
  return SPACE_PRESETS[state.selectedPreset];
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
  state.resultCollapsed = false;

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
  const config = getActiveSpaceConfig();
  const model = BEACON_MODELS[state.selectedModel];
  const tracked = isPoseTracked(pose);

  // Wait until tracking is active (or simulated) before spawning the beacon at user's origin
  if (!session && tracked) {
    session = new SearchSession(pose, config);
  }

  if (session && tracked) {
    session.updateGroundY(pose.groundY);
    if (probeResult) {
      probeResult.probePosition.y = session.area.groundY;
    }
  }

  if (session && tracked && state.screen === 'searching') {
    const reading = evaluateBeaconReading(pose, session.transmitter, model, config.signalRangeM);
    latestReading = reading;
    session.recordStep(pose, reading.displayDistanceM, Date.now(), reading.signalStrength);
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
    tracked &&
    latestReading?.hasSignal
  ) {
    const center = { x: pose.position.x, y: session.area.groundY, z: pose.position.z };
    const traced = traceLocalFluxSegment(center, session.transmitter, 4.5, 0.3);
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
    lightTheme: state.theme === 'light',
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
  probeResult = session.probe(latestPose);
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
        : 'Virtual Walk';
  }
  if (probeBtn) {
    const canProbe = Boolean(session && isPoseTracked(latestPose));
    probeBtn.disabled = !canProbe;
    probeBtn.textContent = canProbe ? 'START PROBING (GUESS HERE)' : 'WAITING FOR TRACKING…';
  }
  if (faceHost && latestReading) {
    faceHost.innerHTML = renderBeaconFace(state.selectedModel, latestReading, lowestReadingM);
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

function renderSetup(): void {
  const nativeOk = tracker.isNativeSupported();
  const cfg = state.customConfig;

  appEl.innerHTML = `
    <div class="setup-screen">
      <div class="app-header">
        <div>
          <h1 class="app-title">Beacon<span>AR</span></h1>
          <p class="app-subtitle">Solo avalanche search trainer • 457 kHz dipole sim</p>
        </div>
        <span class="tracking-badge ${nativeOk ? '' : 'sim'}">
          ${nativeOk ? 'ARCore Ready' : 'Sim Mode'}
        </span>
      </div>

      <div class="section-label">1. Open Space &amp; Search Fidelity</div>
      <div class="card-grid">
        ${SPACE_PRESET_LIST.map(
          (p) => `
          <button class="choice-card ${state.selectedPreset === p.presetId ? 'selected' : ''}" data-preset="${p.presetId}">
            <div class="choice-top">
              <span class="choice-title">${p.label}</span>
              <span class="choice-meta">Min ${p.minSpawnDistanceM}m • Range ${p.signalRangeM}m</span>
            </div>
            <div class="choice-sub">${p.fidelity} • Burial ${p.burialDepthMinM}–${p.burialDepthMaxM}m</div>
          </button>`
        ).join('')}
        <button class="choice-card ${state.selectedPreset === 'custom' ? 'selected' : ''}" data-preset="custom">
          <div class="choice-top">
            <span class="choice-title" id="custom-card-title">Custom Space (${cfg.widthM} × ${cfg.lengthM} m)</span>
            <span class="choice-meta" id="custom-card-meta">Min ${cfg.minSpawnDistanceM}m • Range ${cfg.signalRangeM}m</span>
          </div>
          <div class="choice-sub">Dial in exact park/yard dimensions and signal acquisition range</div>
        </button>
      </div>

      ${
        state.selectedPreset === 'custom'
          ? `
        <div class="custom-panel">
          <div class="slider-row">
            <div class="slider-head"><span>Width</span><strong id="val-width">${cfg.widthM} m</strong></div>
            <input type="range" id="sl-width" min="3" max="60" step="1" value="${cfg.widthM}" />
          </div>
          <div class="slider-row">
            <div class="slider-head"><span>Length (forward)</span><strong id="val-length">${cfg.lengthM} m</strong></div>
            <input type="range" id="sl-length" min="3" max="60" step="1" value="${cfg.lengthM}" />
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

      <div class="section-label">2. Avalanche Beacon Brand &amp; Model</div>
      <div class="brand-pills" role="tablist" aria-label="Beacon brand">
        ${BEACON_BRANDS.map(
          (b) => `
          <button class="brand-pill ${state.selectedBrand === b.id ? 'active' : ''}" data-brand="${b.id}" role="tab" aria-selected="${state.selectedBrand === b.id}">
            ${b.label}
          </button>`
        ).join('')}
      </div>
      ${(() => {
        const brandModels = getModelsForBrand(state.selectedBrand);
        return `<div class="model-grid ${brandModels.length === 1 ? 'single-col' : ''}">
          ${brandModels
            .map(
              (m) => `
            <button class="choice-card ${state.selectedModel === m.id ? 'selected' : ''}" data-model="${m.id}">
              <div class="choice-title">
                <span class="model-swatch swatch-${m.id}"></span>${m.name}
              </div>
              <div class="choice-meta" style="margin-top:2px">${m.brand} • ${m.realRangeM}m spec</div>
              <div class="choice-sub">${m.tagline}</div>
            </button>`
            )
            .join('')}
        </div>`;
      })()}

      <div class="mode-row">
        <div class="mode-row-text">
          <strong>Display Theme (Outdoor Sun)</strong>
          High-contrast Light UI is easier to read on bright snow and sunny days
        </div>
        <div class="seg-toggle">
          <button id="theme-dark" class="${state.theme === 'dark' ? 'active' : ''}">Dark</button>
          <button id="theme-light" class="${state.theme === 'light' ? 'active' : ''}">Light</button>
        </div>
      </div>

      <div class="mode-row">
        <div class="mode-row-text">
          <strong>Easy Mode (AR RF Field)</strong>
          Reveal curved 457 kHz flux lines in AR as you move to see why beacons curve toward the target
        </div>
        <div class="seg-toggle">
          <button id="easy-off" class="${!state.easyMode ? 'active' : ''}">Off</button>
          <button id="easy-on" class="${state.easyMode ? 'active' : ''}">On</button>
        </div>
      </div>

      <div class="mode-row">
        <div class="mode-row-text">
          <strong>Tracking Mode</strong>
          ${nativeOk ? 'Use ARCore camera tracking outdoors or Virtual Walk at a desk' : tracker.getNativeReason() || 'Virtual Walk simulator active'}
        </div>
        <div class="seg-toggle">
          <button id="mode-ar" class="${state.preferredMode === 'arcore' && nativeOk ? 'active' : ''}" ${nativeOk ? '' : 'disabled'}>ARCore</button>
          <button id="mode-sim" class="${state.preferredMode === 'simulated' || !nativeOk ? 'active' : ''}">Sim</button>
        </div>
      </div>
    </div>

    <div class="setup-footer">
      <button class="primary-btn" id="btn-start">SPAWN BEACON &amp; START SEARCH</button>
    </div>
  `;

  appEl.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPreset = btn.dataset.preset as SpacePresetId;
      render();
    });
  });

  appEl.querySelectorAll<HTMLButtonElement>('[data-brand]').forEach((btn, idx, list) => {
    const selectBrand = (brand: BeaconBrandId, focusTab: boolean) => {
      state.selectedBrand = brand;
      const models = getModelsForBrand(brand);
      if (models.length > 0 && !models.some((m) => m.id === state.selectedModel)) {
        state.selectedModel = models[0].id;
      }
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
    setText('custom-card-title', `Custom Space (${c.widthM} × ${c.lengthM} m)`);
    setText('custom-card-meta', `Min ${c.minSpawnDistanceM}m • Range ${c.signalRangeM}m`);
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

  document.getElementById('theme-dark')?.addEventListener('click', () => {
    state.theme = 'dark';
    document.documentElement.dataset.theme = 'dark';
    render();
  });
  document.getElementById('theme-light')?.addEventListener('click', () => {
    state.theme = 'light';
    document.documentElement.dataset.theme = 'light';
    render();
  });

  document.getElementById('easy-off')?.addEventListener('click', () => {
    state.easyMode = false;
    render();
  });
  document.getElementById('easy-on')?.addEventListener('click', () => {
    state.easyMode = true;
    render();
  });
  document.getElementById('mode-ar')?.addEventListener('click', () => {
    state.preferredMode = 'arcore';
    render();
  });
  document.getElementById('mode-sim')?.addEventListener('click', () => {
    state.preferredMode = 'simulated';
    render();
  });
  document.getElementById('btn-start')?.addEventListener('click', () => {
    void startPractice();
  });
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
    <div class="search-screen ${state.solidBackdrop ? 'solid-backdrop' : ''}">
      <div class="hud-top">
        <div class="hud-pill">
          <span id="hud-track-dot" class="hud-dot"></span>
          <span id="hud-track-label">${state.activeMode === 'arcore' ? 'ARCore 6DoF' : 'Virtual Walk'}</span>
          <span style="opacity:0.4">•</span>
          <span id="hud-timer">0:00</span>
        </div>
        <div class="hud-actions">
          <button class="icon-btn" id="btn-rf">${state.easyMode ? 'RF On' : 'RF Off'}</button>
          <button class="icon-btn" id="btn-mute">${audio.isMuted() ? 'Muted' : 'Sound'}</button>
          <button class="icon-btn" id="btn-bg">${state.solidBackdrop ? 'AR View' : 'Dark UI'}</button>
          <button class="icon-btn" id="btn-abort">Exit</button>
        </div>
      </div>

      <div class="beacon-stage ${!state.solidBackdrop && state.activeMode === 'arcore' ? 'translucent' : ''} ${state.easyMode ? 'easy-docked' : ''}">
        <div id="beacon-face-host">
          ${renderBeaconFace(state.selectedModel, initialReading, lowestReadingM)}
        </div>
      </div>

      <div class="hud-bottom">
        ${
          state.activeMode === 'simulated'
            ? `
          <div class="sim-pad" aria-label="Virtual walk controls">
            <button class="sim-btn" id="sim-left">↺ L</button>
            <button class="sim-btn" id="sim-fwd">▲ Walk</button>
            <button class="sim-btn" id="sim-back">▼ Back</button>
            <button class="sim-btn" id="sim-right">R ↻</button>
            <button class="sim-btn ${tracker.isSimLowHeight() ? 'active' : ''}" id="sim-low">${tracker.isSimLowHeight() ? 'Stand' : 'Low'}</button>
          </div>`
            : ''
        }
        <button class="probe-btn" id="btn-probe">START PROBING (GUESS HERE)</button>
      </div>
    </div>
  `;

  document.getElementById('btn-rf')?.addEventListener('click', () => {
    state.easyMode = !state.easyMode;
    render();
  });
  document.getElementById('btn-mute')?.addEventListener('click', () => {
    audio.setMuted(!audio.isMuted());
    render();
  });
  document.getElementById('btn-bg')?.addEventListener('click', () => {
    state.solidBackdrop = !state.solidBackdrop;
    render();
  });
  document.getElementById('btn-abort')?.addEventListener('click', () => {
    void returnToSetup();
  });
  document.getElementById('btn-probe')?.addEventListener('click', () => {
    triggerProbe();
  });

  bindHoldButton('sim-fwd', 1, 0, 0);
  bindHoldButton('sim-back', -1, 0, 0);
  bindHoldButton('sim-left', 0, 0, 1);
  bindHoldButton('sim-right', 0, 0, -1);
  document.getElementById('sim-low')?.addEventListener('click', () => {
    tracker.toggleSimLowHeight();
    render();
  });
}

function bindHoldButton(id: string, fwd: number, right: number, turn: number): void {
  const el = document.getElementById(id);
  if (!el) return;
  const start = (e: Event) => {
    e.preventDefault();
    tracker.setSimInput(fwd, right, turn);
  };
  const stop = () => tracker.setSimInput(0, 0, 0);
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('pointerleave', stop);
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
          ? `
        <div class="sim-pad" style="pointer-events:auto;margin-bottom:8px" aria-label="Virtual walk inspection controls">
          <button class="sim-btn" id="res-sim-left">↺ L</button>
          <button class="sim-btn" id="res-sim-fwd">▲ Walk</button>
          <button class="sim-btn" id="res-sim-back">▼ Back</button>
          <button class="sim-btn" id="res-sim-right">R ↻</button>
          <button class="sim-btn ${tracker.isSimLowHeight() ? 'active' : ''}" id="res-sim-low">${tracker.isSimLowHeight() ? 'Stand' : 'Low'}</button>
        </div>`
          : ''
      }

      <div class="result-card ${state.resultCollapsed ? 'collapsed' : ''}">
        <div class="verdict-row">
          <span class="verdict-badge ${verdictClass}">${verdictLabel}</span>
          <span style="font-size:12px;color:var(--muted);font-weight:700">${BEACON_MODELS[state.selectedModel].name}</span>
        </div>

        <div class="error-big">${r.horizontalErrorM.toFixed(2)} m off</div>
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
            ${renderDebriefRadarSVG(session.area, r, state.showEndField, state.theme === 'light')}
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

  bindHoldButton('res-sim-fwd', 1, 0, 0);
  bindHoldButton('res-sim-back', -1, 0, 0);
  bindHoldButton('res-sim-left', 0, 0, 1);
  bindHoldButton('res-sim-right', 0, 0, -1);
  document.getElementById('res-sim-low')?.addEventListener('click', () => {
    tracker.toggleSimLowHeight();
    render();
  });
}

// Keyboard controls for desktop Virtual Walk testing (WASD / Arrow keys / Space to probe)
const keysDown = new Set<string>();
function syncKeyboardSim(): void {
  if (state.activeMode !== 'simulated') return;
  const fwd = (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0) -
              (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
  const turn = (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0) -
               (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0);
  tracker.setSimInput(fwd, 0, turn);
}

window.addEventListener('keydown', (e) => {
  const isInteractiveTarget =
    e.target instanceof HTMLElement && Boolean(e.target.closest('button, input, select, textarea'));
  if (state.screen === 'searching' && e.code === 'Space' && !isInteractiveTarget) {
    e.preventDefault();
    triggerProbe();
    return;
  }
  if (state.screen === 'searching' && state.activeMode === 'simulated' && e.code === 'KeyC') {
    if (e.repeat) return;
    tracker.toggleSimLowHeight();
    render();
    return;
  }
  keysDown.add(e.code);
  syncKeyboardSim();
});
window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  syncKeyboardSim();
});

async function boot(): Promise<void> {
  const status = await tracker.checkNativeSupport();
  state.preferredMode = status.supported ? 'arcore' : 'simulated';
  render();
}

void boot();
