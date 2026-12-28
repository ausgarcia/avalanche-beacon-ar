import { generateDipoleFieldLoops } from '../sim/dipole';
import type { SearchAreaBounds } from '../sim/session';
import type { ProbeResult, Vec3 } from '../sim/types';

/**
 * Renders a crisp top-down 2D debrief radar SVG showing:
 * - Open-space boundary
 * - 457 kHz magnetic dipole flux loops (showing why beacons follow curved field lines)
 * - Start point & walking breadcrumb trail
 * - User's probe pin
 * - Actual buried beacon + 0.5m strike ring & 1.0m spiral ring
 */
export function renderDebriefRadarSVG(
  area: SearchAreaBounds,
  result: ProbeResult,
  showRfField = true
): string {
  const size = 260;
  const pad = 22;

  // Project any world point into area-local (rOff, fOff) coordinates
  const toLocal = (p: Vec3) => {
    const dx = p.x - area.origin.x;
    const dz = p.z - area.origin.z;
    return {
      r: dx * area.right.x + dz * area.right.z,
      f: dx * area.forward.x + dz * area.forward.z,
    };
  };

  // Compute bounding box including area, breadcrumbs, probe, and transmitter
  const pts = [
    ...area.corners.map(toLocal),
    ...result.breadcrumbs.map(toLocal),
    toLocal(result.probePosition),
    toLocal(result.transmitter.surfacePosition),
  ];

  let minR = Infinity;
  let maxR = -Infinity;
  let minF = Infinity;
  let maxF = -Infinity;
  for (const pt of pts) {
    if (pt.r < minR) minR = pt.r;
    if (pt.r > maxR) maxR = pt.r;
    if (pt.f < minF) minF = pt.f;
    if (pt.f > maxF) maxF = pt.f;
  }

  const spanR = Math.max(2, maxR - minR);
  const spanF = Math.max(2, maxF - minF);
  const scale = (size - pad * 2) / Math.max(spanR, spanF);

  const offsetX = (size - spanR * scale) / 2;
  const offsetY = (size - spanF * scale) / 2;

  // Forward (+f) points UP on the radar (-y in SVG)
  const map = (p: Vec3) => {
    const l = toLocal(p);
    return {
      x: offsetX + (l.r - minR) * scale,
      y: size - (offsetY + (l.f - minF) * scale),
    };
  };

  const cornersSvg = area.corners.map(map).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const trailSvg = result.breadcrumbs.map(map).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const startPt = map(area.origin);
  const probePt = map(result.probePosition);
  const txPt = map(result.transmitter.surfacePosition);
  const strikeR = Math.max(4, 0.5 * scale);
  const closeR = Math.max(8, 1.0 * scale);

  let fieldLoopsSvg = '';
  if (showRfField) {
    const span = Math.max(area.widthM, area.lengthM);
    const maxReach = Math.max(
      3.5,
      Math.min(span * 0.72, result.transmitter.initialHorizontalDistanceM * 1.15)
    );
    const loops = generateDipoleFieldLoops(result.transmitter, maxReach, [0.32, 0.62, 0.96], 40);
    fieldLoopsSvg = loops
      .map((loop) => {
        const d = loop
          .map(map)
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
        return `<polyline points="${d}" fill="none" stroke="rgba(192,132,252,0.52)" stroke-width="1.35" stroke-dasharray="4 3"/>`;
      })
      .join('');
  }

  return `
    <svg viewBox="0 0 ${size} ${size}" class="radar-svg" role="img" aria-label="Top-down search debrief map">
      <defs>
        <clipPath id="radar-clip">
          <rect x="2" y="2" width="${size - 4}" height="${size - 4}" rx="10"/>
        </clipPath>
      </defs>
      <rect x="0" y="0" width="${size}" height="${size}" rx="12" fill="#09101c" stroke="#1e293b" stroke-width="1.5"/>
      <g clip-path="url(#radar-clip)">
        <polygon points="${cornersSvg}" fill="rgba(56,189,248,0.06)" stroke="rgba(56,189,248,0.5)" stroke-width="1.5" stroke-dasharray="5 4"/>
        ${fieldLoopsSvg}
        <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="${closeR.toFixed(1)}" fill="none" stroke="rgba(250,204,21,0.35)" stroke-width="1.2" stroke-dasharray="3 3"/>
        <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="${strikeR.toFixed(1)}" fill="rgba(34,197,94,0.16)" stroke="rgba(34,197,94,0.75)" stroke-width="1.5"/>
        <polyline points="${trailSvg}" fill="none" stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>
        <line x1="${probePt.x.toFixed(1)}" y1="${probePt.y.toFixed(1)}" x2="${txPt.x.toFixed(1)}" y2="${txPt.y.toFixed(1)}" stroke="#facc15" stroke-width="2" stroke-dasharray="4 3"/>
        <circle cx="${startPt.x.toFixed(1)}" cy="${startPt.y.toFixed(1)}" r="4.5" fill="#94a3b8"/>
        <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="6" fill="#f97316" stroke="#ffffff" stroke-width="1.8"/>
        <circle cx="${probePt.x.toFixed(1)}" cy="${probePt.y.toFixed(1)}" r="5.5" fill="#38bdf8" stroke="#ffffff" stroke-width="1.8"/>
      </g>
    </svg>`;
}
