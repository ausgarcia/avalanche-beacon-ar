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

export interface BeaconMultiInfo {
  total: number;
  unmarked: number;
  marked: number;
}

export function renderBeaconFace(
  modelId: BeaconModelId,
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  switch (modelId) {
    case 'barryvox':
      return renderBarryvox(reading, lowestReadingM, multiInfo);
    case 'barryvox_s2':
      return renderBarryvoxS2(reading, lowestReadingM, multiInfo);
    case 'tracker4':
      return renderTracker4(reading, lowestReadingM, multiInfo);
    case 'reconx':
      return renderReconX(reading, lowestReadingM, multiInfo);
    case 'pieps_pro_ips':
      return renderPiepsProIPS(reading, lowestReadingM, multiInfo);
    case 'diract':
      return renderDiract(reading, lowestReadingM, multiInfo);
    case 'ortovox_3plus':
      return renderOrtovox3Plus(reading, lowestReadingM, multiInfo);
    case 'arva_neo':
      return renderArvaNeo(reading, lowestReadingM, multiInfo);
    case 'analog_f1':
      return renderAnalogF1(reading);
  }
}

function renderBarryvox(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  const deg = Math.round((reading.fluxBearingRad * 180) / Math.PI);
  const distStr = formatDist(reading.displayDistanceM);
  const bars = reading.hasSignal ? Math.max(1, Math.ceil(reading.signalStrength * 4)) : 0;

  let centerGraphic = '';
  if (!reading.hasSignal) {
    centerGraphic = `
      <div class="bv-nosig">
        <div class="bv-sweep"></div>
        <div class="bv-nosig-text">${reading.isStationary ? 'MOVE BEACON (FLUX)' : 'SEARCHING 457 kHz'}</div>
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
          <span>${
            multiInfo && multiInfo.total > 1
              ? `${multiInfo.unmarked} LEFT${multiInfo.marked > 0 ? ` • ${multiInfo.marked}✓` : ''}`
              : '1 TARGET'
          }</span>
        </div>
      </div>
      <div class="bv-orange-bar"></div>
    </div>`;
}

function renderTracker4(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  // Real BCA Tracker 4: below 2.0m (fine/bracket search), ALL 5 directional LEDs turn OFF —
  // only the red 7-segment distance readout remains. In coarse search, only a single directional
  // LED lights (never both outer sideways arrows simultaneously).
  const seg =
    reading.hasSignal && !reading.isFineSearch
      ? getFiveSegmentIndex(reading.fluxBearingRad)
      : null;
  const distStr = reading.hasSignal ? formatDist(reading.displayDistanceM) : reading.isStationary ? '--' : 'SP';

  const ledArrow = (idx: number, symbol: string, cls: string) => {
    const active = seg === idx;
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
                ? reading.isStationary
                  ? 'MOVE BEACON (FLUX)'
                  : 'SIGNAL SEARCH'
                : reading.isFineSearch
                ? 'FINE SEARCH — BRACKET'
                : reading.isUTurn
                ? 'DISTANCE RISING — TURN'
                : 'FOLLOW FLUX LINE'
            }
          </span>
          ${lowestReadingM !== null ? `<span class="t4-min">LOW ${lowestReadingM.toFixed(1)}</span>` : ''}
        </div>
      </div>
      <div class="t4-bottom-strip">
        <span class="t4-badge-dot"></span>
        <span>${
          multiInfo && multiInfo.total > 1
            ? `MULTI • ${multiInfo.unmarked} LEFT${multiInfo.marked > 0 ? ` (${multiInfo.marked} MARKED)` : ''}`
            : '457 kHz DIGITAL'
        }</span>
      </div>
    </div>`;
}

function renderReconX(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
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
          <span>${
            multiInfo && multiInfo.total > 1
              ? `${multiInfo.unmarked}/${multiInfo.total} LOCK`
              : reading.hasSignal
              ? 'LOCK'
              : 'SCAN'
          }</span>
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
            : `<div class="rx-fine-banner muted">${reading.hasSignal ? 'COARSE SEARCH' : reading.isStationary ? 'MOVE BEACON' : 'NO SIGNAL'}</div>`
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

function renderDiract(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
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
          <span>${
            multiInfo && multiInfo.total > 1
              ? `${multiInfo.unmarked} BURIAL${multiInfo.unmarked === 1 ? '' : 'S'} LEFT`
              : reading.isFineSearch
              ? 'BRACKET TO SURFACE'
              : '360° SMART ANTENNA'
          }</span>
          <span>${lowestReadingM !== null ? `MIN ${lowestReadingM.toFixed(1)}m` : ''}</span>
        </div>
      </div>
    </div>`;
}

function renderBarryvoxS2(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  const deg = Math.round((reading.fluxBearingRad * 180) / Math.PI);
  const distStr = formatDist(reading.displayDistanceM);
  const bars = reading.hasSignal ? Math.max(1, Math.ceil(reading.signalStrength * 4)) : 0;
  const aligned =
    reading.hasSignal && !reading.isFineSearch && !reading.isUTurn && Math.abs(deg) <= 18;

  let ringCenter = '';
  if (!reading.hasSignal) {
    ringCenter = `
      <div class="s2-nosig">
        <div class="bv-sweep"></div>
        <div class="s2-nosig-txt">SEARCH STRIP</div>
      </div>`;
  } else if (reading.isFineSearch) {
    ringCenter = `
      <div class="s2-fine">
        <svg viewBox="0 0 100 100" class="s2-svg" aria-hidden="true">
          <circle cx="50" cy="50" r="36" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="6 4"/>
          <line x1="50" y1="12" x2="50" y2="88" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
          <line x1="12" y1="50" x2="88" y2="50" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
        </svg>
        <span class="s2-sub-cue">LOWER TO SNOW</span>
      </div>`;
  } else if (reading.isUTurn) {
    ringCenter = `
      <div class="s2-fine">
        <svg viewBox="0 0 100 100" class="s2-svg" aria-hidden="true">
          <path d="M34 76 V40 A18 18 0 0 1 70 40 V64" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"/>
          <polygon points="70,82 54,58 86,58" fill="currentColor"/>
        </svg>
        <span class="s2-sub-cue">TURN 180°</span>
      </div>`;
  } else {
    ringCenter = `
      <div class="s2-ring">
        <svg viewBox="0 0 100 100" class="s2-svg" aria-hidden="true">
          <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="4 5" opacity="0.45"/>
          <g style="transform: rotate(${deg}deg); transform-origin: 50px 50px">
            <polygon points="50,10 74,48 60,48 60,82 40,82 40,48 26,48" fill="currentColor"/>
          </g>
        </svg>
      </div>`;
  }

  return `
    <div class="beacon-housing housing-barryvox-s2">
      <div class="bv-brand-row">
        <span class="bv-brand">MAMMUT</span>
        <span class="bv-model">BARRYVOX S2</span>
      </div>
      <div class="s2-lcd">
        <div class="s2-top">
          <span class="bv-mode-pill">${reading.isFineSearch ? 'FINE' : 'PRO SEARCH'}</span>
          <span class="s2-acoustic ${aligned ? 'on' : ''}">${aligned ? '● ON LINE' : 'ACOUSTIC'}</span>
          <span class="bv-bars">
            ${[1, 2, 3, 4].map((b) => `<i class="${b <= bars ? 'on' : ''}"></i>`).join('')}
          </span>
        </div>
        <div class="s2-body">
          <div class="s2-list">
            ${Array.from({ length: multiInfo?.total ?? 1 }, (_, i) => {
              const isMarked = multiInfo ? i < multiInfo.marked : false;
              const isActive = !isMarked && i === (multiInfo?.marked ?? 0);
              return `
                <div class="s2-victim ${isActive && reading.hasSignal ? 'active' : isMarked ? 'muted' : ''}">
                  <span class="s2-v-icon">${isMarked ? '✓' : isActive ? '●' : '○'}</span>
                  <span>#${i + 1}</span>
                  <span class="s2-v-dist">${isMarked ? 'MK' : isActive && reading.hasSignal ? distStr : '--'}</span>
                </div>`;
            }).join('')}
          </div>
          <div class="s2-main">
            ${ringCenter}
            <div class="s2-dist-row">
              <span class="s2-dist">${distStr}</span>
              <span class="s2-unit">m</span>
            </div>
          </div>
        </div>
        <div class="s2-foot">
          <span>${lowestReadingM !== null ? `MIN ${lowestReadingM.toFixed(1)}m` : '70m RANGE'}</span>
          <span>MIP • 457 kHz</span>
        </div>
      </div>
      <div class="bv-orange-bar"></div>
    </div>`;
}

function renderArvaNeo(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  const seg =
    reading.hasSignal && !reading.isFineSearch && !reading.isUTurn
      ? getFiveSegmentIndex(reading.fluxBearingRad)
      : null;
  const distStr = reading.hasSignal ? formatDist(reading.displayDistanceM) : '--';
  const strengthSegs = reading.hasSignal ? Math.max(1, Math.round(reading.signalStrength * 8)) : 0;

  const fanItem = (idx: number, symbol: string, cls: string) =>
    `<span class="arva-arrow ${cls} ${seg === idx ? 'on' : ''}">${symbol}</span>`;

  return `
    <div class="beacon-housing housing-arva">
      <div class="arva-header">
        <span class="arva-brand">ARVA</span>
        <span class="arva-model">NEO BT PRO</span>
      </div>
      <div class="arva-lcd">
        <div class="arva-top">
          <span class="arva-tag">${reading.isFineSearch ? 'FINE CROSS' : 'SEARCH 80m'}</span>
          <span class="arva-tag">${
            reading.hasSignal
              ? multiInfo && multiInfo.total > 1
                ? `${multiInfo.unmarked}/${multiInfo.total} BURIALS`
                : '1 BURIAL'
              : reading.isStationary
              ? 'MOVE BEACON'
              : 'SCANNING'
          }</span>
        </div>
        <div class="arva-fan">
          ${fanItem(-2, '◀◀', 'fl')}
          ${fanItem(-1, '◀', 'ml')}
          ${fanItem(0, '▲', 'ct')}
          ${fanItem(1, '▶', 'mr')}
          ${fanItem(2, '▶▶', 'fr')}
        </div>
        ${
          reading.isUTurn && reading.hasSignal && !reading.isFineSearch
            ? `<div class="arva-banner warn">↺ U-TURN 180°</div>`
            : reading.isFineSearch
            ? `<div class="arva-banner">✚ BRACKET LOWEST</div>`
            : `<div class="arva-banner muted">${reading.hasSignal ? 'FOLLOW FLUX' : 'WALK SEARCH STRIP'}</div>`
        }
        <div class="arva-dist-row">
          <span class="arva-dist">${distStr}</span>
          <span class="arva-unit">m</span>
        </div>
        <div class="arva-sig-bar" aria-label="Signal strength">
          ${[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<i class="${i <= strengthSegs ? 'on' : ''}"></i>`).join('')}
        </div>
        <div class="arva-foot">
          <span>${lowestReadingM !== null ? `LOW ${lowestReadingM.toFixed(1)}m` : '457 kHz'}</span>
          <span>AUTO-REVERT</span>
        </div>
      </div>
    </div>`;
}

function renderPiepsProIPS(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  const seg =
    reading.hasSignal && !reading.isFineSearch && !reading.isUTurn
      ? getFiveSegmentIndex(reading.fluxBearingRad)
      : null;
  const distStr = reading.hasSignal ? formatDist(reading.displayDistanceM) : '---';

  const arcItem = (idx: number, symbol: string) =>
    `<span class="ips-seg ${seg === idx ? 'on' : ''}">${symbol}</span>`;

  return `
    <div class="beacon-housing housing-ips">
      <div class="ips-header">
        <span class="ips-brand">PIEPS</span>
        <span class="ips-model">PRO IPS / GUIDE BT</span>
      </div>
      <div class="ips-oled">
        <div class="ips-top">
          <span class="ips-pill">IPS ACTIVE</span>
          <span class="ips-status">${
            reading.hasSignal
              ? multiInfo && multiInfo.total > 1
                ? `${multiInfo.unmarked} TARGETS`
                : '1 TARGET'
              : 'SEARCH'
          }</span>
        </div>
        <div class="ips-arc">
          ${arcItem(-2, '↖')}
          ${arcItem(-1, '↑')}
          ${arcItem(0, '▲')}
          ${arcItem(1, '↑')}
          ${arcItem(2, '↗')}
        </div>
        ${
          reading.isUTurn && reading.hasSignal && !reading.isFineSearch
            ? `<div class="ips-alert">↻ TURN AROUND 180°</div>`
            : reading.isFineSearch
            ? `<div class="ips-alert fine">✚ PINPOINT • BRACKET</div>`
            : `<div class="ips-alert muted">${reading.hasSignal ? 'COARSE FLUX LOCK' : reading.isStationary ? 'MOVE BEACON' : 'NO SIGNAL'}</div>`
        }
        <div class="ips-dist-row">
          <span class="ips-dist">${distStr}</span>
          <span class="ips-unit">m</span>
        </div>
        <div class="ips-foot">
          <span>${lowestReadingM !== null ? `MIN ${lowestReadingM.toFixed(1)}m` : '80m STRIP'}</span>
          <span>DUAL-ANTENNA</span>
        </div>
      </div>
    </div>`;
}

function renderOrtovox3Plus(
  reading: BeaconReading,
  lowestReadingM: number | null,
  multiInfo?: BeaconMultiInfo
): string {
  const distStr = formatDist(reading.displayDistanceM);
  // Quantize flux bearing (-PI..PI) into 8 classic circular pie segments (0 = top/straight)
  const rawDeg = ((reading.fluxBearingRad * 180) / Math.PI + 360) % 360;
  const activeSector =
    reading.hasSignal && !reading.isFineSearch && !reading.isUTurn
      ? Math.round(rawDeg / 45) % 8
      : -1;

  // Build 8 circular wedge arcs around a 120x120 SVG
  const sectorsSvg = Array.from({ length: 8 }, (_, idx) => {
    const startDeg = idx * 45 - 90 - 18;
    const endDeg = idx * 45 - 90 + 18;
    const rOut = 52;
    const rIn = 34;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const x1 = 60 + rOut * Math.cos(toRad(startDeg));
    const y1 = 60 + rOut * Math.sin(toRad(startDeg));
    const x2 = 60 + rOut * Math.cos(toRad(endDeg));
    const y2 = 60 + rOut * Math.sin(toRad(endDeg));
    const x3 = 60 + rIn * Math.cos(toRad(endDeg));
    const y3 = 60 + rIn * Math.sin(toRad(endDeg));
    const x4 = 60 + rIn * Math.cos(toRad(startDeg));
    const y4 = 60 + rIn * Math.sin(toRad(startDeg));
    const active = idx === activeSector;
    return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z" class="o3-wedge ${active ? 'on' : ''}"/>`;
  }).join('');

  return `
    <div class="beacon-housing housing-ortovox3">
      <div class="o3-header">
        <span class="o3-brand">ORTOVOX</span>
        <span class="o3-model">3+</span>
      </div>
      <div class="o3-lcd">
        <div class="o3-top">
          <span>SMART-ANTENNA</span>
          <span>${reading.hasSignal ? `● ${multiInfo?.unmarked ?? 1}` : 'SCAN'}</span>
        </div>
        <div class="o3-dial-wrap">
          <svg viewBox="0 0 120 120" class="o3-dial-svg" aria-hidden="true">
            ${sectorsSvg}
          </svg>
          <div class="o3-center">
            <span class="o3-dist">${distStr}</span>
            <span class="o3-unit">${reading.hasSignal ? 'm' : ''}</span>
          </div>
        </div>
        <div class="o3-cue">
          ${
            !reading.hasSignal
              ? 'SEARCH STRIP'
              : reading.isFineSearch
              ? 'FINE SEARCH • BRACKET'
              : reading.isUTurn
              ? '↺ TURN 180°'
              : 'FOLLOW SEGMENT'
          }
        </div>
        <div class="o3-foot">
          <span>${lowestReadingM !== null ? `LOW ${lowestReadingM.toFixed(1)}m` : '457 kHz'}</span>
          <span>RECCO</span>
        </div>
      </div>
    </div>`;
}

function renderAnalogF1(reading: BeaconReading): string {
  // Classic analog: NO direction arrow and NO digital distance — only audio loudness + 5 LEDs + gain step
  const litLeds = reading.hasSignal ? Math.max(1, Math.min(5, Math.ceil(reading.signalStrength * 5))) : 0;
  const gainStage = !reading.hasSignal
    ? 'MAX GAIN'
    : reading.signalStrength > 0.78
    ? 'STEP 1 • PINPOINT'
    : reading.signalStrength > 0.5
    ? 'STEP 2 • MEDIUM'
    : 'STEP 3 • WIDE';

  return `
    <div class="beacon-housing housing-analog">
      <div class="an-header">
        <span class="an-brand">CLASSIC ANALOG</span>
        <span class="an-model">F1 • 457 kHz</span>
      </div>
      <div class="an-panel">
        <div class="an-led-title">SIGNAL STRENGTH (NO DIRECTION ARROW)</div>
        <div class="an-led-row" aria-label="Analog signal strength LEDs">
          ${[1, 2, 3, 4, 5]
            .map((n) => {
              const colorCls = n <= 2 ? 'led-g' : n <= 4 ? 'led-y' : 'led-r';
              return `<span class="an-led ${colorCls} ${n <= litLeds ? 'on' : ''}"></span>`;
            })
            .join('')}
        </div>
        <div class="an-meter-labels">
          <span>WEAK</span>
          <span>MED</span>
          <span>STRONG</span>
        </div>
        <div class="an-gain-box">
          <span class="an-gain-label">ATTENUATOR</span>
          <span class="an-gain-val">${gainStage}</span>
        </div>
        <div class="an-hint">
          ${
            reading.hasSignal
              ? 'Listen for peak loudness &amp; bracket perpendicular axes'
              : 'Walk search strip listening for 457 kHz pulse'
          }
        </div>
      </div>
    </div>`;
}
