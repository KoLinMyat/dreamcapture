import {
  ALL_FORMATS, AudioSampleSink, AudioSampleSource, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, StreamTarget, UrlSource,
  VideoSampleSink, VideoSampleSource, WebMOutputFormat, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec,
} from 'mediabunny';
import { dc, type MediaFile } from './api';

export type Range = { start: number; end: number };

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
export async function exportRanges(url: string, ranges: Range[], onProgress: (fraction: number) => void): Promise<MediaFile> {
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
    const audioCodec = audioTrack ? await getFirstEncodableAudioCodec(['aac', 'opus']) : null;
    if (audioTrack && !audioCodec) throw new Error('ဒီစက်မှာ audio encoder မရှိပါ');

    const opened = await fileTarget('Edited', 'mp4');
    file = opened.file;
    const output = new Output({ format: new Mp4OutputFormat(), target: opened.target });
    const videoOut = new VideoSampleSource({ codec: videoCodec, bitrate: QUALITY_HIGH, sizeChangeBehavior: 'contain' });
    output.addVideoTrack(videoOut);
    const audioOut = audioCodec ? new AudioSampleSource({ codec: audioCodec, bitrate: QUALITY_HIGH }) : null;
    if (audioOut) output.addAudioTrack(audioOut);
    await output.start();

    const total = ranges.reduce((sum, r) => sum + r.end - r.start, 0);

    const writeVideo = async () => {
      const sink = new VideoSampleSink(videoTrack);
      let offset = 0;
      for (const { start, end } of ranges) {
        for await (const sample of sink.samples(start, end)) {
          const from = Math.max(sample.timestamp, start);
          const to = Math.min(sample.timestamp + sample.duration, end);
          if (to - from > 0.005) { // skip slivers left at a cut
            sample.setTimestamp(offset + from - start);
            sample.setDuration(to - from);
            await videoOut.add(sample);
            onProgress(Math.min(1, (offset + to - start) / total));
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
