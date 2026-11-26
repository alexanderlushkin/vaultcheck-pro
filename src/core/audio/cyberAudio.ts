// Procedural Zero-Dependency Web Audio Tactile Micro-Feedback Engine
// - Synthesizes ultra-subtle cyber clicks, strength tier chimes, phishing alerts & achievement chords
// - Lazily creates AudioContext strictly inside real user interactions (never triggers browser autoplay warnings)
// - Respects user mute preference & prefers-reduced-motion

class CyberAudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private lastTickTime = 0;

  constructor() {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('vaultcheck:sfx') : null;
      this.enabled = saved === 'true';
    } catch {
      this.enabled = false;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(val: boolean): void {
    this.enabled = val;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('vaultcheck:sfx', String(val));
      }
    } catch {
      // Ignore storage failures
    }
    if (val) this.playToggle(true);
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    try {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(freq: number, durationSec: number, gainPeak: number, type: OscillatorType = 'sine', delaySec = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak), now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.01);
    } catch {
      // Ignore Web Audio scheduling errors
    }
  }

  playKeystroke(entropy: number): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastTickTime < 28) return;
    this.lastTickTime = now;
    const clamped = Math.max(0, Math.min(140, entropy));
    const baseFreq = 260 + (clamped / 140) * 320;
    this.tone(baseFreq, 0.045, 0.018, 'triangle');
  }

  playCopy(): void {
    this.tone(660, 0.06, 0.028, 'sine', 0);
    this.tone(990, 0.11, 0.025, 'sine', 0.045);
  }

  playToggle(on: boolean): void {
    if (!this.enabled) return;
    if (on) {
      this.tone(520, 0.05, 0.022, 'sine', 0);
      this.tone(740, 0.08, 0.02, 'sine', 0.035);
    } else {
      this.tone(580, 0.05, 0.02, 'sine', 0);
      this.tone(420, 0.08, 0.018, 'sine', 0.035);
    }
  }

  playSuccessChime(): void {
    this.tone(523.25, 0.09, 0.025, 'sine', 0);
    this.tone(659.25, 0.1, 0.025, 'sine', 0.06);
    this.tone(783.99, 0.16, 0.028, 'sine', 0.12);
  }

  playAlert(): void {
    this.tone(240, 0.12, 0.03, 'sawtooth', 0);
    this.tone(185, 0.16, 0.028, 'sawtooth', 0.09);
  }

  playAchievement(): void {
    this.tone(587.33, 0.1, 0.025, 'triangle', 0);
    this.tone(880.0, 0.12, 0.026, 'triangle', 0.07);
    this.tone(1174.66, 0.22, 0.03, 'sine', 0.14);
  }
}

export const cyberAudio = new CyberAudioEngine();
