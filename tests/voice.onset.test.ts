// Exercise the actual audio callback and WAV encoder with labelled PCM blocks.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserMic } from '../src/voice/io.js';
import { Vad } from '../src/voice/vad.js';

function input() {
  const proc = {
    onaudioprocess: null as null | ((e: { inputBuffer: { getChannelData: () => Float32Array } }) => void),
    connect() {}, disconnect() {},
  };
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
  vi.stubGlobal('AudioContext', class {
    sampleRate = 16000;
    destination = {};
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() { return { frequencyBinCount: 128, getByteFrequencyData() {}, disconnect() {} }; }
    createScriptProcessor() { return proc; }
    async close(): Promise<void> {}
  });
  return {
    stop,
    feed(value: number) {
      proc.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(value) } });
    },
  };
}

async function samples(blob: Blob | null): Promise<number[]> {
  if (!blob) return [];
  const file = new FileReader();
  const read = new Promise<ArrayBuffer>((resolve, reject) => {
    file.onload = () => resolve(file.result as ArrayBuffer);
    file.onerror = () => reject(file.error);
  });
  file.readAsArrayBuffer(blob);
  const pcm = new Int16Array(await read, 44);
  return Array.from({ length: pcm.length / 2048 }, (_, i) => Math.round(pcm[i * 2048]! * 1000 / 32767));
}

afterEach(() => vi.unstubAllGlobals());

describe('Streaming speech onset', () => {
  it('keeps a quiet first sound and both detector frames exactly once', async () => {
    const { feed } = input();
    const mic = new BrowserMic();
    const vad = new Vad();
    let clock = 0;
    await mic.start(({ level }) => {
      if (vad.feed(level, clock) === 'start') mic.record(true);
      clock += 128;
    }, () => true);
    feed(.014); feed(.12); feed(.19); feed(.28);
    expect(await samples(mic.take())).toEqual([14, 120, 190, 280]);
    expect(mic.peek()).toBeNull();
    mic.stop();
  });

  it('retains at most 640 ms while waiting, clears on a listening break and skips playback', async () => {
    const { feed } = input();
    const mic = new BrowserMic();
    let allowed = true;
    await mic.start(() => {}, () => allowed);
    for (let i = 1; i <= 11; i++) feed(i / 100);
    expect(mic.peek()).toBeNull();
    mic.record(true);
    expect(await samples(mic.take())).toEqual([70, 80, 90, 100, 110]);
    feed(.2); allowed = false; feed(.3); allowed = true; feed(.4);
    mic.record(true);
    expect(await samples(mic.take())).toEqual([400]);
    mic.stop();
  });

  it('push-to-talk captures only held samples, even directly after a mode change', async () => {
    const { feed, stop } = input();
    const mic = new BrowserMic();
    await mic.start(() => {}, () => true);
    feed(.31); mic.record(); feed(.42);
    expect(await samples(mic.take())).toEqual([420]);
    feed(.51); mic.stop();
    expect(stop).toHaveBeenCalledTimes(1);
    await mic.start(() => {}, () => true);
    mic.record(true);
    expect(mic.take()).toBeNull();
    mic.stop();
  });
});
