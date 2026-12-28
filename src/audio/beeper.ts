import type { BeaconModelSpec, BeaconReading } from '../sim/types';

/**
 * Synthesizes authentic 457 kHz transceiver audio beeps using Web Audio API,
 * plus optional short voice guidance cues for Ortovox Diract Voice.
 */
export class BeaconAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastBeepMs = 0;
  private lastVoiceMs = 0;
  private lastVoicePhrase = '';

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  update(reading: BeaconReading, model: BeaconModelSpec, nowMs = performance.now()): void {
    if (this.muted || !reading.hasSignal || reading.beepIntervalMs === null) return;

    if (nowMs - this.lastBeepMs >= reading.beepIntervalMs) {
      this.lastBeepMs = nowMs;
      if (model.isAnalog) {
        // Classic analog: loudness scales strongly with signal strength (no direction arrow)
        const analogGain = 0.03 + Math.pow(reading.signalStrength, 1.4) * 0.24;
        this.playBeep(model.beepFreqHz, 95, analogGain, 'sine');
      } else {
        // Barryvox S2 acoustic guidance raises pitch slightly when aligned straight on flux line
        const alignedBonus =
          model.id === 'barryvox_s2' && !reading.isFineSearch && !reading.isUTurn && Math.abs(reading.fluxBearingRad) < 0.32
            ? 200
            : 0;
        this.playBeep(model.beepFreqHz + alignedBonus, reading.isFineSearch ? 55 : 80);
      }
    }

    if (model.hasVoiceCues && nowMs - this.lastVoiceMs >= 3200) {
      const phrase = getDiractVoicePhrase(reading);
      if (phrase && phrase !== this.lastVoicePhrase) {
        this.lastVoicePhrase = phrase;
        this.lastVoiceMs = nowMs;
        this.speak(phrase);
      }
    }
  }

  playProbeTone(isStrike: boolean): void {
    if (this.muted) return;
    this.playBeep(isStrike ? 880 : 320, 140);
    if (isStrike) {
      setTimeout(() => this.playBeep(1320, 180), 150);
    }
  }

  private playBeep(
    freqHz: number,
    durationMs: number,
    peakGain = 0.16,
    wave: OscillatorType = 'triangle'
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqHz, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.02);
  }

  private speak(text: string): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.1;
      u.volume = 0.85;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore speech synthesis errors on Android WebView
    }
  }
}

export function getDiractVoicePhrase(reading: BeaconReading): string {
  if (!reading.hasSignal) return 'Search strip';
  if (reading.isFineSearch) return 'Close to snow surface. Bracket.';
  if (reading.isUTurn) return 'Turn around';
  const deg = (reading.fluxBearingRad * 180) / Math.PI;
  if (deg < -25) return 'Turn left';
  if (deg > 25) return 'Turn right';
  return 'Straight ahead';
}
