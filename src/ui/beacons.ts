import { getDiractVoicePhrase } from '../audio/beeper';
import type { BeaconModelId, BeaconReading } from '../sim/types';

function formatDist(dist: number | null): string {
  if (dist === null) return '--';
  return dist < 10 ? dist.toFixed(1) : Math.round(dist).toString();
}

/**
 * Maps flux bearing (-PI..PI) into 5 discrete directional buckets (-2..+2)
 * used by BCA Tracker 4 and Black Diamond Recon X / Pieps.
 */
function getFiveSegmentIndex(bearingRad: number): number {
  const deg = (bearingRad * 180) / Math.PI;
  if (deg < -45) return -2;
  if (deg < -15) return -1;
  if (deg <= 15) return 0;
  if (deg <= 45) return 1;
  return 2;
}

export function renderBeaconFace(
  modelId: BeaconModelId,
  reading: BeaconReading,
  lowestReadingM: number | null
): string {
  switch (modelId) {
    case 'barryvox':
      return renderBarryvox(reading, lowestReadingM);
    case 'tracker4':
      return renderTracker4(reading, lowestReadingM);
    case 'reconx':
      return renderReconX(reading, lowestReadingM);
    case 'diract':
      return renderDiract(reading, lowestReadingM);
  }
}

function renderBarryvox(reading: BeaconReading, lowestReadingM: number | null): string {
  const deg = Math.round((reading.fluxBearingRad * 180) / Math.PI);
  const distStr = formatDist(reading.displayDistanceM);
  const bars = reading.hasSignal ? Math.max(1, Math.ceil(reading.signalStrength * 4)) : 0;

  let centerGraphic = '';
  if (!reading.hasSignal) {
    centerGraphic = `
      <div class="bv-nosig">
        <div class="bv-sweep"></div>
        <div class="bv-nosig-text">SEARCHING 457 kHz</div>
        <div class="bv-nosig-sub">Walk search strip</div>
      </div>`;
  } else if (reading.isFineSearch) {
    centerGraphic = `
      <div class="bv-fine">
        <svg viewBox="0 0 100 100" class="bv-cross-svg" aria-hidden="true">
          <line x1="50" y1="10" x2="50" y2="90" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
          <line x1="10" y1="50" x2="90" y2="50" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
          <polygon points="50,4 43,16 57,16" fill="currentColor"/>
          <polygon points="50,96 43,84 57,84" fill="currentColor"/>
          <polygon points="4,50 16,43 16,57" fill="currentColor"/>
          <polygon points="96,50 84,43 84,57" fill="currentColor"/>
        </svg>
        <div class="bv-fine-label">FINE SEARCH • BRACKET LOW</div>
      </div>`;
  } else if (reading.isUTurn) {
    centerGraphic = `
      <div class="bv-uturn">
        <svg viewBox="0 0 100 100" class="bv-arrow-svg" aria-hidden="true">
          <path d="M35 78 V40 A20 20 0 0 1 75 40 V65" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round"/>
          <polygon points="75,84 58,60 92,60" fill="currentColor"/>
        </svg>
        <div class="bv-uturn-label">TURN 180°</div>
      </div>`;
  } else {
    centerGraphic = `
      <div class="bv-arrow-wrap">
        <svg viewBox="0 0 100 100" class="bv-arrow-svg" style="transform: rotate(${deg}deg)" aria-hidden="true">
          <polygon points="50,8 82,52 63,52 63,90 37,90 37,52 18,52" fill="currentColor"/>
        </svg>
      </div>`;
  }

  return `
    <div class="beacon-housing housing-barryvox">
      <div class="bv-brand-row">
        <span class="bv-brand">MAMMUT</span>
        <span class="bv-model">BARRYVOX</span>
      </div>
      <div class="bv-lcd">
        <div class="bv-lcd-top">
          <span class="bv-mode-pill">${reading.isFineSearch ? 'FINE' : 'SEARCH'}</span>
          <span class="bv-bars">
            ${[1, 2, 3, 4].map((b) => `<i class="${b <= bars ? 'on' : ''}"></i>`).join('')}
          </span>
        </div>
        <div class="bv-center">${centerGraphic}</div>
        <div class="bv-dist-row">
          <span class="bv-dist">${distStr}</span>
          <span class="bv-unit">m</span>
        </div>
        <div class="bv-footer">
          <span>${lowestReadingM !== null ? `MIN ${lowestReadingM.toFixed(1)}m` : '457 kHz'}</span>
          <span>1 TARGET</span>
        </div>
      </div>
      <div class="bv-orange-bar"></div>
    </div>`;
}

function renderTracker4(reading: BeaconReading, lowestReadingM: number | null): string {
  const seg = reading.hasSignal && !reading.isFineSearch && !reading.isUTurn
    ? getFiveSegmentIndex(reading.fluxBearingRad)
    : null;
  const distStr = reading.hasSignal ? formatDist(reading.displayDistanceM) : 'SP';

  const ledArrow = (idx: number, symbol: string, cls: string) => {
    const active = seg === idx || (reading.isUTurn && (idx === -2 || idx === 2));
    return `<span class="t4-led ${cls} ${active ? 'on' : ''}">${symbol}</span>`;
  };

  return `
    <div class="beacon-housing housing-tracker4">
      <div class="t4-header">
        <span class="t4-brand">BCA</span>
        <span class="t4-model">TRACKER 4</span>
      </div>
      <div class="t4-screen">
        <div class="t4-led-arc">
          ${ledArrow(-2, '◀◀', 'far-l')}
          ${ledArrow(-1, '◀', 'mid-l')}
          ${ledArrow(0, '▲', 'center')}
          ${ledArrow(1, '▶', 'mid-r')}
          ${ledArrow(2, '▶▶', 'far-r')}
        </div>
        <div class="t4-seven-seg ${reading.hasSignal ? 'active' : 'searching'}">${distStr}</div>
        <div class="t4-sub-row">
          <span class="t4-status">
            ${
              !reading.hasSignal
                ? 'SIGNAL SEARCH'
                : reading.isFineSearch
                ? 'FINE SEARCH — BRACKET'
                : reading.isUTurn
                ? 'TURN AROUND'
                : 'FOLLOW FLUX LINE'
            }
          </span>
          ${lowestReadingM !== null ? `<span class="t4-min">LOW ${lowestReadingM.toFixed(1)}</span>` : ''}
        </div>
      </div>
      <div class="t4-bottom-strip">
        <span class="t4-badge-dot"></span>
        <span>457 kHz DIGITAL</span>
      </div>
    </div>`;
}

function renderReconX(reading: BeaconReading, lowestReadingM: number | null): string {
  const seg = reading.hasSignal && !reading.isFineSearch && !reading.isUTurn
    ? getFiveSegmentIndex(reading.fluxBearingRad)
    : null;
  const distStr = reading.hasSignal ? formatDist(reading.displayDistanceM) : '---';

  const arcItem = (idx: number, label: string) =>
    `<span class="rx-seg ${seg === idx ? 'on' : ''}">${label}</span>`;

  return `
    <div class="beacon-housing housing-reconx">
      <div class="rx-top-brand">
        <span>BLACK DIAMOND</span>
        <span class="rx-model">RECON X</span>
      </div>
      <div class="rx-lcd">
        <div class="rx-status-row">
          <span>SEARCH</span>
          <span>${reading.hasSignal ? 'LOCK' : 'SCAN'}</span>
        </div>
        <div class="rx-arc">
          ${arcItem(-2, '↖')}
          ${arcItem(-1, '↑')}
          ${arcItem(0, '▲')}
          ${arcItem(1, '↑')}
          ${arcItem(2, '↗')}
        </div>
        ${
          reading.isUTurn && reading.hasSignal && !reading.isFineSearch
            ? `<div class="rx-uturn">↻ TURN 180°</div>`
            : reading.isFineSearch
            ? `<div class="rx-fine-banner">✚ PINPOINT LOWEST</div>`
            : `<div class="rx-fine-banner muted">${reading.hasSignal ? 'COARSE SEARCH' : 'NO SIGNAL'}</div>`
        }
        <div class="rx-dist-wrap">
          <span class="rx-dist">${distStr}</span>
          <span class="rx-unit">m</span>
        </div>
        <div class="rx-foot">
          <span>${lowestReadingM !== null ? `LOW ${lowestReadingM.toFixed(1)}m` : '457 kHz'}</span>
          <span>PIEPS DSP</span>
        </div>
      </div>
    </div>`;
}

function renderDiract(reading: BeaconReading, lowestReadingM: number | null): string {
  const deg = Math.round((reading.fluxBearingRad * 180) / Math.PI);
  const distStr = formatDist(reading.displayDistanceM);
  const voiceCue = getDiractVoicePhrase(reading).toUpperCase();

  return `
    <div class="beacon-housing housing-diract">
      <div class="dr-brand-row">
        <span class="dr-brand">ORTOVOX</span>
        <span class="dr-model">DIRACT VOICE</span>
      </div>
      <div class="dr-screen">
        <div class="dr-cue-pill">${voiceCue}</div>
        <div class="dr-ring-wrap">
          <div class="dr-ring">
            ${
              reading.hasSignal && !reading.isFineSearch
                ? `<div class="dr-pointer-rot" style="transform: rotate(${deg}deg)">
                     <div class="dr-pointer-tip"></div>
                   </div>`
                : ''
            }
            <div class="dr-center-readout">
              <span class="dr-dist">${distStr}</span>
              <span class="dr-unit">${reading.hasSignal ? 'm' : ''}</span>
            </div>
          </div>
        </div>
        <div class="dr-footer">
          <span>${reading.isFineSearch ? 'BRACKET TO SURFACE' : '360° SMART ANTENNA'}</span>
          <span>${lowestReadingM !== null ? `MIN ${lowestReadingM.toFixed(1)}m` : ''}</span>
        </div>
      </div>
    </div>`;
}
