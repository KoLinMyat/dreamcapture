import {
  ALL_FORMATS, AudioSampleSink, AudioSampleSource, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, StreamTarget, UrlSource,
  VideoSample, VideoSampleSink, VideoSampleSource, WebMOutputFormat, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec,
} from 'mediabunny';
import { dc, type MediaFile } from './api';
import { drawCaption, type Caption } from './captions';

export type Range = { start: number; end: number };

// Windows' AAC encoder rejects e.g. 16 kHz mono (phone recordings, headset mics), so always export this.
const AUDIO = { sampleRate: 48000, numberOfChannels: 2 };

const openInput = (url: string) => new Input({ source: new UrlSource(url), formats: ALL_FORMATS });

async function fileTarget(prefix: string, ext: 'mp4' | 'webm') {
  const file = await dc.createFile(prefix, ext);
  const target = new StreamTarget(new WritableStream({ write: (chunk) => dc.writeFile(file.id, chunk.data, chunk.position) }), { chunked: true });
  return { file, target };
}

export async function remux(url: string, ext: 'mp4' | 'webm'): Promise<MediaFile> {
  const input = openInput(url);
  const { file, target } = await fileTarget('Recording', ext);
  try {
    const output = new Output({ format: ext === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target });
    const conversion = await Conversion.init({ input, output });
    await conversion.execute();
    await dc.closeFile(file.id);
    return file;
  } catch (error) {
    await dc.deleteFile(file.id);
    throw error;
  } finally {
    input.dispose();
  }
}

/** Joins the kept ranges of a video into a new MP4. */
export async function exportRanges(
  url: string,
  ranges: Range[],
  onProgress: (fraction: number) => void,
  captions: Caption[] = [], // burned into the picture; times are on the cut video
): Promise<MediaFile> {
  const input = openInput(url);
  let file: MediaFile | undefined;
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error('Video track မတွေ့ပါ');
    const audioTrack = await input.getPrimaryAudioTrack();

    const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], {
      width: await videoTrack.getDisplayWidth(),
      height: await videoTrack.getDisplayHeight(),
    });
    if (!videoCodec) throw new Error('ဒီစက်မှာ video encoder မရှိပါ');
    const audioCodec = audioTrack ? await getFirstEncodableAudioCodec(['aac', 'opus'], AUDIO) : null;
    if (audioTrack && !audioCodec) throw new Error('ဒီစက်မှာ audio encoder မရှိပါ');

    const opened = await fileTarget('Edited', 'mp4');
    file = opened.file;
    const output = new Output({ format: new Mp4OutputFormat(), target: opened.target });
    const videoOut = new VideoSampleSource({ codec: videoCodec, bitrate: QUALITY_HIGH, sizeChangeBehavior: 'contain' });
    output.addVideoTrack(videoOut);
    const audioOut = audioCodec ? new AudioSampleSource({ codec: audioCodec, bitrate: QUALITY_HIGH, transform: AUDIO }) : null;
    if (audioOut) output.addAudioTrack(audioOut);
    await output.start();

    const total = ranges.reduce((sum, r) => sum + r.end - r.start, 0);

    const width = await videoTrack.getDisplayWidth();
    const height = await videoTrack.getDisplayHeight();
    const canvas = captions.length ? new OffscreenCanvas(width, height) : null;
    const ctx = canvas?.getContext('2d');

    const writeVideo = async () => {
      const sink = new VideoSampleSink(videoTrack);
      let offset = 0;
      for (const { start, end } of ranges) {
        for await (const sample of sink.samples(start, end)) {
          const from = Math.max(sample.timestamp, start);
          const to = Math.min(sample.timestamp + sample.duration, end);
          if (to - from > 0.005) { // skip slivers left at a cut
            const outFrom = offset + from - start;
            const outTo = offset + to - start;
            if (canvas && ctx) {
              // A still screen can be one long frame, so split it where a caption starts or ends.
              const marks = captions.flatMap((c) => [c.start, c.end]).filter((t) => t > outFrom + 0.005 && t < outTo - 0.005);
              const times = [outFrom, ...marks.sort((a, b) => a - b), outTo];
              for (let i = 0; i + 1 < times.length; i++) {
                const duration = times[i + 1] - times[i];
                if (duration <= 0.001) continue;
                sample.draw(ctx, 0, 0, width, height);
                const middle = times[i] + duration / 2;
                const caption = captions.find((c) => middle >= c.start && middle < c.end);
                if (caption) drawCaption(ctx, caption.text, width, height);
                const frame = new VideoSample(canvas, { timestamp: times[i], duration });
                await videoOut.add(frame);
                frame.close();
              }
            } else {
              sample.setTimestamp(outFrom);
              sample.setDuration(outTo - outFrom);
              await videoOut.add(sample);
            }
            onProgress(Math.min(1, outTo / total));
          }
          sample.close();
        }
        offset += end - start;
      }
      videoOut.close();
    };

    const writeAudio = async () => {
      if (!audioTrack || !audioOut) return;
      const sink = new AudioSampleSink(audioTrack);
      let offset = 0;
      for (const { start, end } of ranges) {
        for await (const sample of sink.samples(start, end)) {
          const first = Math.max(0, Math.round((start - sample.timestamp) * sample.sampleRate));
          const last = Math.min(sample.numberOfFrames, Math.round((end - sample.timestamp) * sample.sampleRate));
          if (last > first) {
            const part = sample.trim(first, last);
            part.setTimestamp(offset + Math.max(0, sample.timestamp - start));
            await audioOut.add(part);
            part.close();
          }
          sample.close();
        }
        offset += end - start;
      }
      audioOut.close();
    };

    await Promise.all([writeVideo(), writeAudio()]);
    await output.finalize();
    await dc.closeFile(file.id);
    return file;
  } catch (error) {
    if (file) await dc.deleteFile(file.id);
    throw error;
  } finally {
    input.dispose();
  }
}

export async function videoDuration(url: string): Promise<number> {
  const input = openInput(url);
  try {
    return await input.computeDuration();
  } finally {
    input.dispose();
  }
}
