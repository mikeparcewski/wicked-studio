/**
 * When is the person speaking? A small energy detector for STREAMING mode (DES-VOICE §2a: "Wren answers when you
 * pause"): speech starts after the level stays over the threshold for a moment, and ends after a pause. Pure: it
 * is fed levels and times, so tests drive it with a fake stream.
 */

export interface VadOptions {
  /** RMS over this is speech. */
  threshold: number;
  /** Speech must last this long before it counts (a click or a cough is not a turn). */
  startMs: number;
  /** Quiet this long ends the turn. */
  endMs: number;
}

export const VAD_DEFAULTS: VadOptions = { threshold: 0.02, startMs: 120, endMs: 900 };

/** While a spoken “yes” would send something, this much quiet ends the turn instead (studio#1659). */
export const CONFIRM_END_MS = 2000;

export type VadEvent = 'start' | 'end' | null;

/** One independent, fixed-size BrowserMic block. */
export interface VadChunk { data: Float32Array; rate: number }

export class Vad {
  private onset: Float32Array[] | null = [];
  private speaking = false;
  private loudSince: number | null = null;
  private quietSince: number | null = null;

  constructor(private readonly o: VadOptions = VAD_DEFAULTS) {}

  get active(): boolean { return this.speaking; }
  get pendingOnset(): boolean { return (this.onset?.length ?? 0) > 0; }

  /** A changed question invalidates the whole candidate, including any still-loud tail. */
  interruptOnset(): void {
    if (this.pendingOnset) this.onset = null;
  }

  /** Transfer the confirmed prefix exactly once. Never include unconfirmed sound in a partial or final. */
  takeOnset(): Float32Array[] {
    if (!this.speaking || !this.onset) return [];
    const chunks = this.onset;
    this.onset = [];
    return chunks;
  }

  /** Feed one level; returns `start` when a turn begins, `end` when it ends, else null. `endMs`: the quiet that ends a
   *  turn now, when it is not the usual one. */
  feed(level: number, now: number, endMs = this.o.endMs, chunk?: VadChunk): VadEvent {
    const loud = level >= this.o.threshold;
    if (!this.speaking) {
      if (!loud) { this.reset(); return null; }
      if (this.onset === null) return null; // wait for quiet after an interrupted onset
      if (chunk) {
        // Just the detector's start window rounded up to whole blocks, plus the block that confirms it.
        const limit = Math.ceil(this.o.startMs * chunk.rate / (1000 * chunk.data.length)) + 1;
        this.onset.push(chunk.data);
        if (this.onset.length > limit) this.onset.shift();
      }
      this.loudSince ??= now;
      if (now - this.loudSince >= this.o.startMs) { this.speaking = true; this.quietSince = null; return 'start'; }
      return null;
    }
    if (loud) { this.quietSince = null; return null; }
    this.quietSince ??= now;
    if (now - this.quietSince >= endMs) { this.reset(); return 'end'; }
    return null;
  }

  reset(): void { this.onset = []; this.speaking = false; this.loudSince = null; this.quietSince = null; }
}
