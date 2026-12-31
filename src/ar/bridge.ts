import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { Pose6DoF } from '../sim/types';

export interface ARSupportStatus {
  supported: boolean;
  reason?: string;
}

export interface ARTrackerPlugin {
  isSupported(): Promise<ARSupportStatus>;
  startSession(): Promise<{ started: boolean; reason?: string }>;
  stopSession(): Promise<void>;
  resetOrigin(): Promise<void>;
  addListener(
    eventName: 'poseUpdate',
    listenerFunc: (pose: Pose6DoF) => void
  ): Promise<PluginListenerHandle>;
}

const NativeARTracker = registerPlugin<ARTrackerPlugin>('ARTracker');

export type TrackerMode = 'arcore' | 'simulated';

/**
 * Unified 6DoF tracker controller.
 * Uses native ARCore on Android (and ARKit on iOS in the future) when available,
 * and falls back cleanly to a keyboard/touch Virtual Walk simulator on web or unsupported devices.
 */
export class TrackerController {
  private mode: TrackerMode = 'simulated';
  private nativeSupported = false;
  private nativeReason = '';
  private listenerHandle: PluginListenerHandle | null = null;
  private onPoseCallback: ((pose: Pose6DoF) => void) | null = null;

  // Simulated walker state (right-handed Y-up: +X right, -Z forward)
  private simX = 0;
  private simY = 1.25;
  private simBracketMode = false;
  private simBaseWalkSpeed = 2.4; // m/s in standard walk/strip mode
  private simZ = 0;
  private simYaw = 0; // radians, 0 = looking along -Z, positive = turning left (CCW around +Y)
  private simPitch = -0.28; // slight downward tilt to view ground in AR canvas
  private simRaf: number | null = null;
  private simMoveForward = 0;
  private simMoveRight = 0;
  private simTurnRate = 0;
  private lastTickMs = 0;

  async checkNativeSupport(): Promise<ARSupportStatus> {
    if (!Capacitor.isNativePlatform()) {
      this.nativeSupported = false;
      this.nativeReason = 'Web browser (using Virtual Walk simulator)';
      return { supported: false, reason: this.nativeReason };
    }
    try {
      const res = await NativeARTracker.isSupported();
      this.nativeSupported = res.supported;
      this.nativeReason = res.reason ?? '';
      return res;
    } catch (err) {
      this.nativeSupported = false;
      this.nativeReason = err instanceof Error ? err.message : 'AR plugin unavailable';
      return { supported: false, reason: this.nativeReason };
    }
  }

  isNativeSupported(): boolean {
    return this.nativeSupported;
  }

  getNativeReason(): string {
    return this.nativeReason;
  }

  getMode(): TrackerMode {
    return this.mode;
  }

  async start(preferredMode: TrackerMode, onPose: (pose: Pose6DoF) => void): Promise<TrackerMode> {
    await this.stop();
    this.onPoseCallback = onPose;

    if (preferredMode === 'arcore' && this.nativeSupported) {
      try {
        this.listenerHandle = await NativeARTracker.addListener('poseUpdate', (pose) => {
          this.onPoseCallback?.(pose);
        });
        const res = await NativeARTracker.startSession();
        if (res.started) {
          this.mode = 'arcore';
          return 'arcore';
        }
        this.nativeReason = res.reason ?? 'ARCore session could not start';
      } catch (err) {
        this.nativeReason = err instanceof Error ? err.message : 'ARCore start failed';
      }
      if (this.listenerHandle) {
        await this.listenerHandle.remove();
        this.listenerHandle = null;
      }
    }

    // Fallback to Virtual Walk simulator
    this.mode = 'simulated';
    this.resetSimulatedPose();
    this.lastTickMs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;
      this.stepSimulator(dt);
      this.onPoseCallback?.(this.getSimulatedPose());
      this.simRaf = requestAnimationFrame(tick);
    };
    this.simRaf = requestAnimationFrame(tick);
    return 'simulated';
  }

  async stop(): Promise<void> {
    if (this.simRaf !== null) {
      cancelAnimationFrame(this.simRaf);
      this.simRaf = null;
    }
    if (this.listenerHandle) {
      await this.listenerHandle.remove();
      this.listenerHandle = null;
    }
    if (this.mode === 'arcore' && Capacitor.isNativePlatform()) {
      try {
        await NativeARTracker.stopSession();
      } catch {
        // ignore stop errors
      }
    }
    this.simMoveForward = 0;
    this.simMoveRight = 0;
    this.simTurnRate = 0;
  }

  resetSimulatedPose(): void {
    this.simX = 0;
    this.simY = 1.25;
    this.simBracketMode = false;
    this.simZ = 0;
    this.simYaw = 0;
    this.simPitch = -0.28;
  }

  setSimBaseWalkSpeed(speedMps: number): void {
    this.simBaseWalkSpeed = Math.max(1.2, Math.min(7.5, speedMps));
  }

  setSimBracketMode(active: boolean): boolean {
    this.simBracketMode = active;
    this.simY = this.simBracketMode ? 0.15 : 1.25;
    this.simPitch = this.simBracketMode ? -0.14 : -0.28;
    // Clear any held turn/move inputs when switching control schemes
    this.simMoveForward = 0;
    this.simMoveRight = 0;
    this.simTurnRate = 0;
    return this.simBracketMode;
  }

  toggleSimBracketMode(): boolean {
    return this.setSimBracketMode(!this.simBracketMode);
  }

  isSimBracketMode(): boolean {
    return this.simBracketMode;
  }

  /** Precision orthogonal micro-step in meters along the locked heading axes */
  bracketStep(dxForwardM: number, dxRightM: number): void {
    const fx = -Math.sin(this.simYaw);
    const fz = -Math.cos(this.simYaw);
    const rx = Math.cos(this.simYaw);
    const rz = -Math.sin(this.simYaw);
    this.simX += fx * dxForwardM + rx * dxRightM;
    this.simZ += fz * dxForwardM + rz * dxRightM;
  }

  setSimInput(forward: number, right: number, turnRate: number): void {
    this.simMoveForward = forward;
    this.simMoveRight = right;
    this.simTurnRate = this.simBracketMode ? 0 : turnRate;
  }

  setSimMove(forward: number, right: number): void {
    this.simMoveForward = forward;
    this.simMoveRight = right;
  }

  setSimTurn(turnRate: number): void {
    this.simTurnRate = this.simBracketMode ? 0 : turnRate;
  }

  rotateSimYaw(dYawRad: number): void {
    // Heading is locked during Bracket Search so transceiver orientation stays constant
    if (this.simBracketMode) return;
    this.simYaw += dYawRad;
  }

  nudgeSim(dxForward: number, dxRight: number, dYawRad: number): void {
    if (!this.simBracketMode) {
      this.simYaw += dYawRad;
    }
    const fx = -Math.sin(this.simYaw);
    const fz = -Math.cos(this.simYaw);
    const rx = Math.cos(this.simYaw);
    const rz = -Math.sin(this.simYaw);
    this.simX += fx * dxForward + rx * dxRight;
    this.simZ += fz * dxForward + rz * dxRight;
  }

  private stepSimulator(dt: number): void {
    const walkSpeed = this.simBracketMode ? 0.55 : this.simBaseWalkSpeed;
    const yawSpeed = this.simBracketMode ? 0 : 1.75; // rad/s (locked in Bracket Search)
    this.simYaw += this.simTurnRate * yawSpeed * dt;
    const fx = -Math.sin(this.simYaw);
    const fz = -Math.cos(this.simYaw);
    const rx = Math.cos(this.simYaw);
    const rz = -Math.sin(this.simYaw);

    this.simX += (fx * this.simMoveForward + rx * this.simMoveRight) * walkSpeed * dt;
    this.simZ += (fz * this.simMoveForward + rz * this.simMoveRight) * walkSpeed * dt;
  }

  getSimulatedPose(): Pose6DoF {
    // Quaternion = qYaw(Y) * qPitch(X)
    const hy = this.simYaw / 2;
    const hp = this.simPitch / 2;
    const cy = Math.cos(hy);
    const sy = Math.sin(hy);
    const cp = Math.cos(hp);
    const sp = Math.sin(hp);

    const rotation = {
      x: cy * sp,
      y: sy * cp,
      z: -sy * sp,
      w: cy * cp,
    };

    const viewMatrix = buildViewMatrix(this.simX, this.simY, this.simZ, this.simYaw, this.simPitch);
    const aspect = typeof window !== 'undefined' && window.innerHeight > 0
      ? window.innerWidth / window.innerHeight
      : 0.5625;
    const projectionMatrix = buildPerspectiveMatrix((62 * Math.PI) / 180, aspect, 0.1, 350);

    return {
      position: { x: this.simX, y: this.simY, z: this.simZ },
      rotation,
      trackingState: 'SIMULATED',
      groundY: 0,
      viewMatrix,
      projectionMatrix,
    };
  }
}

/** Column-major 4x4 perspective matrix matching OpenGL / ARCore convention */
export function buildPerspectiveMatrix(fovYRad: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(fovYRad / 2);
  const nf = 1 / (near - far);
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ];
}

/** Column-major 4x4 view matrix for camera at (x,y,z) with yaw around Y and pitch around X */
export function buildViewMatrix(x: number, y: number, z: number, yaw: number, pitch: number): number[] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Camera basis in world space:
  // right = (cy, 0, -sy)
  // up = (sy*sp, cp, cy*sp)
  // back (+Zcam) = (sy*cp, -sp, cy*cp)
  const rx = cy, ry = 0, rz = -sy;
  const ux = sy * sp, uy = cp, uz = cy * sp;
  const bx = sy * cp, by = -sp, bz = cy * cp;

  const tx = -(rx * x + ry * y + rz * z);
  const ty = -(ux * x + uy * y + uz * z);
  const tz = -(bx * x + by * y + bz * z);

  return [
    rx, ux, bx, 0,
    ry, uy, by, 0,
    rz, uz, bz, 0,
    tx, ty, tz, 1,
  ];
}
