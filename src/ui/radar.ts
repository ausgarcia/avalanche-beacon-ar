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

  // Compute bounding box including area, breadcrumbs, all probes, transmitters, and companion trails
  const allTx = result.allTransmitters && result.allTransmitters.length > 0
    ? result.allTransmitters
    : [result.transmitter];
  const allProbes = result.burialProbes && result.burialProbes.length > 0
    ? result.burialProbes
    : null;
  const companions = result.companions ?? [];

  const pts = [
    ...area.corners.map(toLocal),
    ...result.breadcrumbs.map(toLocal),
    ...companions.flatMap((c) => c.breadcrumbs.map(toLocal)),
    ...allTx.map((t) => toLocal(t.surfacePosition)),
    ...(allProbes ? allProbes.map((p) => toLocal(p.probePosition)) : [toLocal(result.probePosition)]),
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
  const strikeR = Math.max(4, 0.5 * scale);
  const closeR = Math.max(8, 1.0 * scale);

  const companionTrailsSvg = companions
    .map((c) => {
      if (c.breadcrumbs.length < 2) return '';
      const ptsStr = c.breadcrumbs.map(map).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const endPt = map(c.position);
      return `
        <polyline points="${ptsStr}" fill="none" stroke="#0d9488" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.82"/>
        <circle cx="${endPt.x.toFixed(1)}" cy="${endPt.y.toFixed(1)}" r="4.5" fill="#0d9488" stroke="#ffffff" stroke-width="1.4"/>
      `;
    })
    .join('');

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
        return `<polyline points="${d}" fill="none" stroke="rgba(126,34,206,0.72)" stroke-width="1.6" stroke-dasharray="4 3"/>`;
      })
      .join('');
  }

  const burialsAndProbesSvg = allProbes
    ? allProbes
        .map((rec) => {
          const txPt = map(rec.transmitter.surfacePosition);
          const probePt = map(rec.probePosition);
          return `
            <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="${closeR.toFixed(1)}" fill="none" stroke="rgba(180,83,9,0.55)" stroke-width="1.2" stroke-dasharray="3 3"/>
            <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="${strikeR.toFixed(1)}" fill="rgba(22,163,74,0.2)" stroke="#15803d" stroke-width="1.5"/>
            <line x1="${probePt.x.toFixed(1)}" y1="${probePt.y.toFixed(1)}" x2="${txPt.x.toFixed(1)}" y2="${txPt.y.toFixed(1)}" stroke="#b45309" stroke-width="2" stroke-dasharray="4 3"/>
            <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="5.5" fill="#ea580c" stroke="#0f172a" stroke-width="1.6"/>
            <circle cx="${probePt.x.toFixed(1)}" cy="${probePt.y.toFixed(1)}" r="5" fill="#0284c7" stroke="#0f172a" stroke-width="1.6"/>
          `;
        })
        .join('')
    : (() => {
        const txPt = map(result.transmitter.surfacePosition);
        const probePt = map(result.probePosition);
        return `
          <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="${closeR.toFixed(1)}" fill="none" stroke="rgba(180,83,9,0.55)" stroke-width="1.3" stroke-dasharray="3 3"/>
          <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="${strikeR.toFixed(1)}" fill="rgba(22,163,74,0.2)" stroke="#15803d" stroke-width="1.6"/>
          <line x1="${probePt.x.toFixed(1)}" y1="${probePt.y.toFixed(1)}" x2="${txPt.x.toFixed(1)}" y2="${txPt.y.toFixed(1)}" stroke="#b45309" stroke-width="2.2" stroke-dasharray="4 3"/>
          <circle cx="${txPt.x.toFixed(1)}" cy="${txPt.y.toFixed(1)}" r="6" fill="#ea580c" stroke="#0f172a" stroke-width="1.8"/>
          <circle cx="${probePt.x.toFixed(1)}" cy="${probePt.y.toFixed(1)}" r="5.5" fill="#0284c7" stroke="#0f172a" stroke-width="1.8"/>
        `;
      })();

  return `
    <svg viewBox="0 0 ${size} ${size}" class="radar-svg" role="img" aria-label="Top-down search debrief map">
      <defs>
        <clipPath id="radar-clip">
          <rect x="2" y="2" width="${size - 4}" height="${size - 4}" rx="10"/>
        </clipPath>
      </defs>
      <rect x="0" y="0" width="${size}" height="${size}" rx="12" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
      <g clip-path="url(#radar-clip)">
        <polygon points="${cornersSvg}" fill="rgba(2,132,199,0.08)" stroke="rgba(2,132,199,0.75)" stroke-width="1.6" stroke-dasharray="5 4"/>
        ${fieldLoopsSvg}
        ${companionTrailsSvg}
        <polyline points="${trailSvg}" fill="none" stroke="#1d4ed8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
        <circle cx="${startPt.x.toFixed(1)}" cy="${startPt.y.toFixed(1)}" r="4.5" fill="#475569"/>
        ${burialsAndProbesSvg}
      </g>
    </svg>`;
}
