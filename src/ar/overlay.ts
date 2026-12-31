import { generateDipoleFieldLoops } from '../sim/dipole';
import type { SearchAreaBounds } from '../sim/session';
import type {
  BurialProbeRecord,
  CompanionSearcher,
  DiscoveredFieldSample,
  Pose6DoF,
  ProbeResult,
  Vec3,
} from '../sim/types';

interface ScreenPt {
  x: number;
  y: number;
  visible: boolean;
  depth: number;
}

/** Project a 3D world point using column-major view and projection 4x4 matrices */
function projectPoint(
  p: Vec3,
  view: number[],
  proj: number[],
  width: number,
  height: number
): ScreenPt {
  const vx = view[0] * p.x + view[4] * p.y + view[8] * p.z + view[12];
  const vy = view[1] * p.x + view[5] * p.y + view[9] * p.z + view[13];
  const vz = view[2] * p.x + view[6] * p.y + view[10] * p.z + view[14];
  const vw = view[3] * p.x + view[7] * p.y + view[11] * p.z + view[15];

  const cx = proj[0] * vx + proj[4] * vy + proj[8] * vz + proj[12] * vw;
  const cy = proj[1] * vx + proj[5] * vy + proj[9] * vz + proj[13] * vw;
  const cw = proj[3] * vx + proj[7] * vy + proj[11] * vz + proj[15] * vw;

  if (cw <= 0.05 || vz >= -0.05) {
    return { x: 0, y: 0, visible: false, depth: -vz };
  }

  const ndcX = cx / cw;
  const ndcY = cy / cw;

  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (0.5 - ndcY * 0.5) * height,
    visible: ndcX >= -1.5 && ndcX <= 1.5 && ndcY >= -1.5 && ndcY <= 1.5,
    depth: -vz,
  };
}

/**
 * Renders 3D AR ground boundaries, walking breadcrumbs, and post-probe reveal markers
 * onto a transparent full-screen canvas aligned with the ARCore (or simulated) camera.
 */
export class AROverlayRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cachedLoopsResult: ProbeResult | null = null;
  private cachedLoopsGroundY = 0;
  private cachedLoops: Vec3[][] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(opts: {
    pose: Pose6DoF | null;
    area: SearchAreaBounds | null;
    breadcrumbs: readonly Vec3[];
    probeResult: ProbeResult | null;
    isSimulated: boolean;
    showBoundary: boolean;
    easyMode?: boolean;
    discoveredFieldSamples?: readonly DiscoveredFieldSample[];
    liveFluxSegment?: { points: Vec3[]; tangent: Vec3; center: Vec3 } | null;
    showEndField?: boolean;
    solidBackdrop?: boolean;
    companions?: readonly CompanionSearcher[];
    markedProbes?: readonly BurialProbeRecord[];
  }): void {
    this.resize();
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const ctx = this.ctx;

    ctx.clearRect(0, 0, w, h);

    // Draw a bright outdoor snow-day backdrop in simulated mode or when Camera Pass-Through is off
    const showSolidSky = opts.isSimulated || Boolean(opts.solidBackdrop);
    if (showSolidSky) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#cfe2f5');
      grad.addColorStop(0.42, '#e6eff8');
      grad.addColorStop(1, '#f4f7fb');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    const pose = opts.pose;
    if (!pose?.viewMatrix || !pose?.projectionMatrix || !opts.area) return;
    const view = pose.viewMatrix;
    const proj = pose.projectionMatrix;

    const project = (p: Vec3) => projectPoint(p, view, proj, w, h);

    // Draw subtle ground grid when using the solid outdoor backdrop
    if (showSolidSky) {
      this.drawGroundGrid(opts.area, project);
    }

    // Draw open-space search boundary polygon
    if (opts.showBoundary) {
      this.drawAreaBoundary(opts.area, project);
    }

    // Easy Mode: draw progressive RF flux-line field discovered as the user moves
    if (opts.easyMode && !opts.probeResult) {
      if (opts.discoveredFieldSamples && opts.discoveredFieldSamples.length > 0) {
        this.drawDiscoveredFieldSamples(opts.discoveredFieldSamples, project);
      }
      if (opts.liveFluxSegment) {
        this.drawLiveFluxRibbon(opts.liveFluxSegment, project);
      }
    }

    // End-of-search full magnetic dipole field loops in AR
    if (opts.probeResult && opts.showEndField !== false) {
      this.drawFullDipoleField(opts.probeResult, opts.area, project);
    }

    // Draw breadcrumbs after probing (or subtle trail in sim)
    if (opts.probeResult || opts.isSimulated) {
      this.drawBreadcrumbs(opts.breadcrumbs, project, opts.probeResult ? 0.85 : 0.35);
    }

    // Draw companion rescuers & their strip trails in multi-searcher scenarios
    if (opts.companions && opts.companions.length > 0) {
      this.drawCompanions(opts.companions, project);
    }

    // Draw already-marked burial probe pins during multi-burial search
    if (!opts.probeResult && opts.markedProbes && opts.markedProbes.length > 0) {
      this.drawMarkedProbes(opts.markedProbes, project);
    }

    // Draw revealed buried beacon + probe pin + error line after probing
    if (opts.probeResult) {
      this.drawProbeReveal(opts.probeResult, project);
    }
  }

  private drawDiscoveredFieldSamples(
    samples: readonly DiscoveredFieldSample[],
    project: (p: Vec3) => ScreenPt
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    for (const s of samples) {
      const alpha = 0.35 + s.strength * 0.55;
      ctx.strokeStyle = `rgba(107, 33, 168, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.4;
      for (let i = 0; i < s.segment.length - 1; i++) {
        this.drawClippedSegment(s.segment[i], s.segment[i + 1], project);
      }
      // Small tangent arrowhead pointing toward decreasing distance along the flux line
      const tip: Vec3 = {
        x: s.position.x + s.tangent.x * 0.32,
        y: s.position.y,
        z: s.position.z + s.tangent.z * 0.32,
      };
      const spBase = project(s.position);
      const spTip = project(tip);
      if (spBase.visible && spTip.visible) {
        this.drawScreenArrowhead(spBase.x, spBase.y, spTip.x, spTip.y, `rgba(88, 28, 135, ${alpha.toFixed(2)})`, 7);
      }
    }
    ctx.restore();
  }

  private drawLiveFluxRibbon(
    seg: { points: Vec3[]; tangent: Vec3; center: Vec3 },
    project: (p: Vec3) => ScreenPt
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    // Crisp white outer halo + deep violet core so curved flux lines stay legible on bright snow or camera
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 8;
    for (let i = 0; i < seg.points.length - 1; i++) {
      this.drawClippedSegment(seg.points[i], seg.points[i + 1], project);
    }

    ctx.strokeStyle = '#6b21a8';
    ctx.lineWidth = 3.5;
    for (let i = 0; i < seg.points.length - 1; i++) {
      this.drawClippedSegment(seg.points[i], seg.points[i + 1], project);
    }

    // Draw directional arrowheads along the flux line so curvature is visible ahead of the user
    for (let i = 3; i < seg.points.length - 1; i += 4) {
      const sp0 = project(seg.points[i - 1]);
      const sp1 = project(seg.points[i]);
      if (sp0.visible && sp1.visible) {
        this.drawScreenArrowhead(sp0.x, sp0.y, sp1.x, sp1.y, '#581c87', 10);
      }
    }
    ctx.restore();
  }

  private drawFullDipoleField(
    result: ProbeResult,
    area: SearchAreaBounds,
    project: (p: Vec3) => ScreenPt
  ): void {
    if (
      this.cachedLoopsResult !== result ||
      Math.abs(this.cachedLoopsGroundY - result.transmitter.surfacePosition.y) > 0.01
    ) {
      const span = Math.max(area.widthM, area.lengthM);
      const maxReach = Math.max(3.5, Math.min(span * 0.72, result.transmitter.initialHorizontalDistanceM * 1.15));
      this.cachedLoops = generateDipoleFieldLoops(result.transmitter, maxReach);
      this.cachedLoopsResult = result;
      this.cachedLoopsGroundY = result.transmitter.surfacePosition.y;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(107, 33, 168, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 5]);
    for (const loop of this.cachedLoops) {
      for (let i = 0; i < loop.length - 1; i++) {
        this.drawClippedSegment(loop[i], loop[i + 1], project);
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawScreenArrowhead(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: string,
    size: number
  ): void {
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - size * Math.cos(angle - 0.5), y1 - size * Math.sin(angle - 0.5));
    ctx.lineTo(x1 - size * Math.cos(angle + 0.5), y1 - size * Math.sin(angle + 0.5));
    ctx.closePath();
    ctx.fill();
  }

  private drawGroundGrid(area: SearchAreaBounds, project: (p: Vec3) => ScreenPt): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.lineWidth = 1;

    const maxDim = Math.max(area.widthM, area.lengthM);
    const step = maxDim > 120 ? 20 : maxDim > 60 ? 10 : maxDim > 20 ? 5 : maxDim > 8 ? 2 : 1;
    const halfW = area.widthM / 2;

    const pt = (rOff: number, fOff: number): Vec3 => ({
      x: area.origin.x + area.right.x * rOff + area.forward.x * fOff,
      y: area.groundY,
      z: area.origin.z + area.right.z * rOff + area.forward.z * fOff,
    });

    for (let r = -halfW; r <= halfW + 0.01; r += step) {
      this.drawClippedSegment(pt(r, 0), pt(r, area.lengthM), project);
    }
    for (let f = 0; f <= area.lengthM + 0.01; f += step) {
      this.drawClippedSegment(pt(-halfW, f), pt(halfW, f), project);
    }
    ctx.restore();
  }

  private drawAreaBoundary(area: SearchAreaBounds, project: (p: Vec3) => ScreenPt): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);

    const c = area.corners;
    for (let i = 0; i < 4; i++) {
      this.drawClippedSegment(c[i], c[(i + 1) % 4], project);
    }
    ctx.restore();
  }

  private drawBreadcrumbs(
    crumbs: readonly Vec3[],
    project: (p: Vec3) => ScreenPt,
    alpha: number
  ): void {
    if (crumbs.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = `rgba(96, 165, 250, ${alpha})`;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < crumbs.length - 1; i++) {
      this.drawClippedSegment(crumbs[i], crumbs[i + 1], project);
    }
    ctx.restore();
  }

  private drawCompanions(
    companions: readonly CompanionSearcher[],
    project: (p: Vec3) => ScreenPt
  ): void {
    const ctx = this.ctx;
    ctx.save();
    for (const comp of companions) {
      // Draw companion strip trail
      if (comp.breadcrumbs.length >= 2) {
        ctx.strokeStyle = 'rgba(13, 148, 136, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
        for (let i = 0; i < comp.breadcrumbs.length - 1; i++) {
          this.drawClippedSegment(comp.breadcrumbs[i], comp.breadcrumbs[i + 1], project);
        }
        ctx.setLineDash([]);
      }

      // Companion rescuer 3D marker pole + badge
      const basePt = project(comp.position);
      const headPt = project({ x: comp.position.x, y: comp.position.y + 1.45, z: comp.position.z });
      if (basePt.visible) {
        if (headPt.visible) {
          ctx.strokeStyle = '#0d9488';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(basePt.x, basePt.y);
          ctx.lineTo(headPt.x, headPt.y);
          ctx.stroke();
        }
        const pt = headPt.visible ? headPt : basePt;
        ctx.fillStyle = comp.phase === 'marked' ? '#16a34a' : '#0d9488';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const phaseTxt =
          comp.phase === 'marked'
            ? 'PROBING'
            : comp.phase === 'fine'
            ? 'FINE'
            : comp.phase === 'coarse'
            ? 'SIGNAL'
            : 'STRIP';
        this.drawLabel(pt.x, pt.y - 18, `${comp.label} • ${phaseTxt}`, '#0d9488');
      }
    }
    ctx.restore();
  }

  private drawMarkedProbes(
    probes: readonly BurialProbeRecord[],
    project: (p: Vec3) => ScreenPt
  ): void {
    const ctx = this.ctx;
    ctx.save();
    for (const rec of probes) {
      const pBase = project(rec.probePosition);
      const pTop = project({ x: rec.probePosition.x, y: rec.probePosition.y + 1.0, z: rec.probePosition.z });
      if (pBase.visible) {
        if (pTop.visible) {
          ctx.strokeStyle = '#16a34a';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(pBase.x, pBase.y);
          ctx.lineTo(pTop.x, pTop.y);
          ctx.stroke();
        }
        ctx.fillStyle = '#16a34a';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pBase.x, pBase.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        this.drawLabel(
          pBase.x,
          (pTop.visible ? pTop.y : pBase.y) - 14,
          `MARKED #${rec.transmitterIndex + 1} (${rec.horizontalErrorM.toFixed(2)}m)`,
          '#16a34a'
        );
      }
    }
    ctx.restore();
  }

  private drawProbeReveal(result: ProbeResult, project: (p: Vec3) => ScreenPt): void {
    if (result.burialProbes && result.burialProbes.length > 1) {
      for (const rec of result.burialProbes) {
        this.drawSingleProbeReveal(
          rec.probePosition,
          rec.transmitter,
          rec.horizontalErrorM,
          `BEACON #${rec.transmitterIndex + 1}`,
          `PROBE #${rec.transmitterIndex + 1}`,
          project
        );
      }
      return;
    }
    this.drawSingleProbeReveal(
      result.probePosition,
      result.transmitter,
      result.horizontalErrorM,
      `BEACON (${result.transmitter.burialDepthM.toFixed(1)}m deep)`,
      'YOUR PROBE',
      project
    );
  }

  private drawSingleProbeReveal(
    probe: Vec3,
    transmitter: ProbeResult['transmitter'],
    horizontalErrorM: number,
    beaconLabel: string,
    probeLabel: string,
    project: (p: Vec3) => ScreenPt
  ): void {
    const ctx = this.ctx;
    const txSurf = transmitter.surfacePosition;
    const txBuried = transmitter.position;

    const pSurf = project(txSurf);
    const pBuried = project(txBuried);
    const pProbe = project(probe);
    const pProbeTop = project({ x: probe.x, y: probe.y + 1.1, z: probe.z });

    ctx.save();

    // Error connecting line on ground
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    this.drawClippedSegment(probe, txSurf, project);
    ctx.setLineDash([]);

    // 0.5m strike ring around actual transmitter surface position
    this.drawGroundRing(txSurf, 0.5, 'rgba(34, 197, 94, 0.75)', project);

    // Burial depth vertical shaft
    if (pSurf.visible && pBuried.visible) {
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(pSurf.x, pSurf.y);
      ctx.lineTo(pBuried.x, pBuried.y);
      ctx.stroke();
    }

    // Buried transmitter beacon glow
    const beaconPt = pBuried.visible ? pBuried : pSurf;
    if (beaconPt.visible) {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.28)';
      ctx.beginPath();
      ctx.arc(beaconPt.x, beaconPt.y, 24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(beaconPt.x, beaconPt.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      this.drawLabel(beaconPt.x, beaconPt.y - 28, beaconLabel, '#f97316');
    }

    // Probe pin pole
    if (pProbe.visible) {
      if (pProbeTop.visible) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(pProbe.x, pProbe.y);
        ctx.lineTo(pProbeTop.x, pProbeTop.y);
        ctx.stroke();
      }
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pProbe.x, pProbe.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      this.drawLabel(pProbe.x, (pProbeTop.visible ? pProbeTop.y : pProbe.y) - 16, probeLabel, '#38bdf8');
    }

    // Midpoint distance label
    if (pSurf.visible && pProbe.visible) {
      const mx = (pSurf.x + pProbe.x) / 2;
      const my = (pSurf.y + pProbe.y) / 2;
      this.drawLabel(mx, my - 10, `${horizontalErrorM.toFixed(2)} m off`, '#facc15');
    }

    ctx.restore();
  }

  private drawGroundRing(
    center: Vec3,
    radius: number,
    color: string,
    project: (p: Vec3) => ScreenPt
  ): void {
    const ctx = this.ctx;
    const segments = 28;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    let prev: Vec3 | null = null;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const cur: Vec3 = {
        x: center.x + Math.cos(a) * radius,
        y: center.y,
        z: center.z + Math.sin(a) * radius,
      };
      if (prev) {
        this.drawClippedSegment(prev, cur, project);
      }
      prev = cur;
    }
    ctx.restore();
  }

  private drawClippedSegment(a: Vec3, b: Vec3, project: (p: Vec3) => ScreenPt): void {
    // Subdivide long segments so lines approaching the near plane clip cleanly
    const steps = 6;
    const ctx = this.ctx;
    let prevPt: ScreenPt | null = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p: Vec3 = {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      };
      const sp = project(p);
      if (sp.visible && prevPt?.visible) {
        ctx.beginPath();
        ctx.moveTo(prevPt.x, prevPt.y);
        ctx.lineTo(sp.x, sp.y);
        ctx.stroke();
      }
      prevPt = sp;
    }
  }

  private drawLabel(x: number, y: number, text: string, accent: string): void {
    const ctx = this.ctx;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(text).width;
    const padX = 8;
    const boxW = tw + padX * 2;
    const boxH = 22;

    ctx.fillStyle = 'rgba(10, 15, 24, 0.85)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - boxW / 2, y - boxH / 2, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
  }
}
