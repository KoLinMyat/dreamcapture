import { dc, type MediaFile } from './api';
import { remux } from './video';

export type RecordOptions = { sourceId: string; mic: boolean; systemAudio: boolean; fps: 30 | 60 };
export type Recording = {
  pause(): void;
  resume(): void;
  stop(): Promise<MediaFile>;
  /** Resolves if the capture ends on its own, e.g. the recorded window is closed. */
  ended: Promise<void>;
  warnings: string[];
};

const TYPES: [string, 'mp4' | 'webm'][] = [
  ['video/mp4;codecs=avc1.64003E,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1.64003E,opus', 'mp4'],
  ['video/webm;codecs=vp9,opus', 'webm'],
  ['video/webm', 'webm'],
];

export async function startRecording(options: RecordOptions): Promise<Recording> {
  const warnings: string[] = [];
  const streams: MediaStream[] = [];
  let audio: AudioContext | undefined;
  const release = () => {
    streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    void audio?.close();
  };

  try {
    await dc.selectSource(options.sourceId, options.systemAudio);
    const capture = (audio: boolean) =>
      navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: options.fps, max: options.fps } }, audio });
    let display: MediaStream;
    try {
      display = await capture(options.systemAudio);
    } catch (error) {
      if (!options.systemAudio) throw error;
      // e.g. a PC with no sound output device: record the picture anyway.
      await dc.selectSource(options.sourceId, false);
      display = await capture(false);
    }
    streams.push(display);
    if (options.systemAudio && display.getAudioTracks().length === 0) warnings.push('ကွန်ပျူတာထဲကအသံ မရပါ (Windows မှာပဲ ရပါတယ်)');

    if (options.mic) {
      try {
        streams.push(await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true } }));
      } catch {
        warnings.push('Mic ဖွင့်လို့မရပါ၊ mic အသံမပါဘဲ record လုပ်နေပါတယ်');
      }
    }

    const tracks: MediaStreamTrack[] = [...display.getVideoTracks()];
    const audioStreams = streams.filter((s) => s.getAudioTracks().length > 0);
    if (audioStreams.length === 1) {
      tracks.push(...audioStreams[0].getAudioTracks());
    } else if (audioStreams.length > 1) {
      audio = new AudioContext();
      const mix = audio.createMediaStreamDestination();
      for (const s of audioStreams) audio.createMediaStreamSource(s).connect(mix);
      tracks.push(...mix.stream.getAudioTracks());
    }

    const [mimeType, ext] = TYPES.find(([t]) => MediaRecorder.isTypeSupported(t))!;
    const raw = await dc.createFile('Raw', ext);
    const recorder = new MediaRecorder(new MediaStream(tracks), { mimeType, videoBitsPerSecond: options.fps === 60 ? 16_000_000 : 10_000_000 });

    // Chunks go to disk as they arrive, so long recordings don't fill up memory.
    let position = 0;
    let writing = Promise.resolve();
    recorder.ondataavailable = (e) => {
      writing = writing.then(async () => {
        const bytes = new Uint8Array(await e.data.arrayBuffer());
        await dc.writeFile(raw.id, bytes, position);
        position += bytes.byteLength;
      });
    };
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
    const ended = new Promise<void>((resolve) => display.getVideoTracks()[0].addEventListener('ended', () => resolve()));
    recorder.start(1000);

    return {
      warnings,
      ended,
      pause: () => recorder.pause(),
      resume: () => recorder.resume(),
      async stop() {
        if (recorder.state !== 'inactive') recorder.stop();
        await stopped;
        release();
        await writing;
        await dc.closeFile(raw.id);
        // Rewrite the streamed file so it has a duration and can be seeked.
        const file = await remux(raw.url, ext);
        await dc.deleteFile(raw.id);
        return file;
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
