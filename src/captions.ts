import { ALL_FORMATS, AudioSampleSink, Input, UrlSource } from 'mediabunny';
import type { Range } from './video';

export type Caption = { start: number; end: number; text: string };

const RATE = 16000;
const FRAME = 0.03;

async function resample(samples: Float32Array<ArrayBuffer>, rate: number): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, Math.ceil((samples.length * RATE) / rate), RATE);
  const buffer = context.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

/** The video's sound as 16 kHz mono, keeping it aligned with the video timeline. */
async function readAudio(url: string): Promise<Float32Array> {
  const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('ဒီ video မှာ အသံ မပါပါ');
    const rate = await track.getSampleRate();
    const duration = await input.computeDuration();
    const out = new Float32Array(Math.ceil(duration * RATE));
    // Resample a minute at a time so long recordings don't use too much memory.
    let block = new Float32Array(rate * 60);
    let blockStart = 0;
    const flush = async () => {
      const part = await resample(block, rate);
      const at = blockStart * 60 * RATE;
      if (at < out.length) out.set(part.subarray(0, out.length - at), at);
    };
    for await (const sample of new AudioSampleSink(track).samples()) {
      const buffer = sample.toAudioBuffer();
      const first = Math.round(sample.timestamp * rate);
      sample.close();
      for (let i = 0; i < buffer.length; i++) {
        const n = first + i;
        if (n < 0) continue;
        while (n >= (blockStart + 1) * block.length) {
          await flush();
          block = new Float32Array(block.length);
          blockStart++;
        }
        let value = 0;
        for (let c = 0; c < buffer.numberOfChannels; c++) value += buffer.getChannelData(c)[i];
        block[n - blockStart * block.length] = value / buffer.numberOfChannels;
      }
    }
    await flush();
    return out;
  } finally {
    input.dispose();
  }
}

/** Finds the stretches with speech, cut at pauses into caption-sized pieces. */
function findSpeech(audio: Float32Array): Range[] {
  const size = Math.round(RATE * FRAME);
  const level: number[] = [];
  for (let i = 0; i + size <= audio.length; i += size) {
    let sum = 0;
    for (let j = i; j < i + size; j++) sum += audio[j] * audio[j];
    level.push(Math.sqrt(sum / size));
  }
  const sorted = [...level].sort((a, b) => a - b);
  const quiet = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const loud = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const threshold = Math.max(0.004, Math.min(loud * 0.25, Math.max(quiet * 3, loud * 0.08)));

  const gap = Math.round(0.35 / FRAME);
  const runs: [number, number][] = [];
  level.forEach((value, i) => {
    if (value < threshold) return;
    const last = runs.at(-1);
    if (last && i - last[1] <= gap) last[1] = i + 1;
    else runs.push([i, i + 1]);
  });

  const longest = Math.round(7 / FRAME);
  const pieces: [number, number][] = [];
  for (let [start, end] of runs) {
    while (end - start > longest) {
      let cut = start + Math.floor(longest / 2);
      for (let i = cut; i < start + longest; i++) if (level[i] < level[cut]) cut = i;
      pieces.push([start, cut]);
      start = cut;
    }
    pieces.push([start, end]);
  }

  const pad = 0.15;
  const ranges: Range[] = [];
  for (const [a, b] of pieces.filter(([a, b]) => (b - a) * FRAME >= 0.25)) {
    const start = Math.max(ranges.at(-1)?.end ?? 0, a * FRAME - pad);
    ranges.push({ start, end: Math.min(audio.length / RATE, b * FRAME + pad) });
  }
  return ranges;
}

export async function makeCaptions(url: string, onProgress: (fraction: number) => void): Promise<Caption[]> {
  const audio = await readAudio(url);
  const ranges = findSpeech(audio);
  const worker = new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' });
  const transcribe = (samples: Float32Array) =>
    new Promise<string>((resolve, reject) => {
      worker.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.text));
      worker.onerror = (e) => reject(new Error(e.message || 'Caption engine failed'));
      worker.postMessage({ base: 'dc://app', audio: samples }, [samples.buffer]);
    });
  try {
    const captions: Caption[] = [];
    for (const [i, range] of ranges.entries()) {
      const piece = audio.slice(Math.floor(range.start * RATE), Math.ceil(range.end * RATE));
      if (piece.length >= RATE / 2) {
        const text = await transcribe(piece);
        if (text) captions.push({ ...range, text });
      }
      onProgress((i + 1) / ranges.length);
    }
    return captions;
  } finally {
    worker.terminate();
  }
}

/** Moves caption times from the original video onto the cut video. */
export function mapCaptions(captions: Caption[], kept: Range[]): Caption[] {
  return captions.flatMap((c) => {
    let offset = 0;
    let start: number | undefined;
    let end = 0;
    for (const range of kept) {
      const from = Math.max(c.start, range.start);
      const to = Math.min(c.end, range.end);
      if (to - from > 0.2) {
        start ??= offset + from - range.start;
        end = offset + to - range.start;
      }
      offset += range.end - range.start;
    }
    return start === undefined || !c.text.trim() ? [] : [{ start, end, text: c.text.trim() }];
  });
}

export function toSrt(captions: Caption[]): string {
  const stamp = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    const p = (n: number, width = 2) => String(n).padStart(width, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  return captions.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');
}

export function drawCaption(ctx: OffscreenCanvasRenderingContext2D, text: string, width: number, height: number) {
  const size = Math.round(Math.min(width, height) * 0.05);
  ctx.font = `bold ${size}px "Myanmar Text", "Padauk", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Burmese has no spaces between words, so ask the browser where lines may break.
  const lines = [''];
  for (const { segment } of new Intl.Segmenter('my', { granularity: 'word' }).segment(text)) {
    const last = lines.length - 1;
    if (lines[last] && ctx.measureText(lines[last] + segment).width > width * 0.9) lines.push(segment.trimStart());
    else lines[last] += segment;
  }
  const lineHeight = size * 1.8;
  lines.forEach((line, i) => {
    const y = height - size - (lines.length - i - 0.5) * lineHeight;
    const w = ctx.measureText(line).width + size;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillRect((width - w) / 2, y - lineHeight / 2, w, lineHeight);
    ctx.fillStyle = '#fff';
    ctx.fillText(line, width / 2, y);
  });
}
