/**
 * Procedural Web Audio synthesizer for crisp tactile voxel sounds.
 * Zero external audio assets; unlocks safely on first user gesture.
 */

import { SoundMaterial } from '../core/types';

export class VoxelAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();
      this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): void {
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playBreak(material: SoundMaterial): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;

    const freqMap: Record<SoundMaterial, number> = {
      grass: 680,
      dirt: 440,
      sand: 1300,
      stone: 980,
      wood: 560,
      glass: 2400,
    };

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = material === 'glass' ? 'highpass' : 'bandpass';
    filter.frequency.setValueAtTime(freqMap[material] * jitter, now);
    filter.Q.setValueAtTime(material === 'stone' ? 1.8 : 0.9, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(material === 'glass' ? 0.18 : 0.22, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (material === 'glass' ? 0.14 : 0.11));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.18);

    // Subtle body thud
    const osc = ctx.createOscillator();
    osc.type = material === 'glass' ? 'triangle' : 'sine';
    const basePitch = material === 'stone' ? 170 : material === 'wood' ? 140 : 105;
    osc.frequency.setValueAtTime(basePitch * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.075);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.14, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playPlace(material: SoundMaterial): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;
    const pitchMap: Record<SoundMaterial, number> = {
      grass: 240,
      dirt: 190,
      sand: 260,
      stone: 310,
      wood: 220,
      glass: 620,
    };

    const osc = ctx.createOscillator();
    osc.type = material === 'stone' || material === 'glass' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(pitchMap[material] * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(pitchMap[material] * 0.62 * jitter, now + 0.075);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playStep(material: SoundMaterial): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const jitter = 0.88 + Math.random() * 0.24;
    const freqMap: Record<SoundMaterial, number> = {
      grass: 520,
      dirt: 360,
      sand: 950,
      stone: 780,
      wood: 430,
      glass: 1450,
    };

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freqMap[material] * jitter, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.07);
  }

  public playLand(impact: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const strength = Math.min(1, Math.max(0.25, impact / 12));
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14 * strength, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playMineHit(material: SoundMaterial, progress: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const pitchRise = 0.92 + progress * 0.32;
    const freqMap: Record<SoundMaterial, number> = {
      grass: 620,
      dirt: 410,
      sand: 1180,
      stone: 920,
      wood: 520,
      glass: 2100,
    };

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freqMap[material] * pitchRise, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.065);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
