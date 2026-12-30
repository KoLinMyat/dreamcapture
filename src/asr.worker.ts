// Speech to text, off the UI thread. Model: freococo/myanmar_asr (Apache-2.0), CTC over Burmese syllables.
import * as ort from 'onnxruntime-web/wasm';

ort.env.wasm.numThreads = 1;

let loading: Promise<{ session: ort.InferenceSession; syllables: string[] }> | undefined;

async function load(base: string) {
  const vocab: Record<string, number> = await (await fetch(`${base}/model/vocab.json`)).json();
  const syllables: string[] = [];
  for (const [syllable, id] of Object.entries(vocab)) syllables[id] = syllable;
  const session = await ort.InferenceSession.create(`${base}/model/freococo.onnx`);
  return { session, syllables };
}

self.onmessage = async (e: MessageEvent<{ base: string; audio: Float32Array }>) => {
  try {
    const { session, syllables } = await (loading ??= load(e.data.base));
    const input = new ort.Tensor('float32', e.data.audio, [1, e.data.audio.length]);
    const { ids } = await session.run({ audio: input });
    let text = '';
    let previous = -1;
    for (const value of ids.data as BigInt64Array) {
      const id = Number(value);
      // CTC decoding: drop repeats and the blank (0). Burmese is written without spaces.
      if (id !== previous && id > 0 && !syllables[id]?.startsWith('<')) text += syllables[id] ?? '';
      previous = id;
    }
    self.postMessage({ text });
  } catch (error) {
    loading = undefined;
    self.postMessage({ error: (error as Error).message });
  }
};
