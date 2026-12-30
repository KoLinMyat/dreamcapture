// Downloads the Burmese speech model (Apache-2.0) that gets bundled with the app.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const base = 'https://huggingface.co/thura2/freococo-myanmar-asr-onnx/resolve/main';
const files = {
  'freococo.onnx': '07f445eb6fd7b558e3d59accd8bdbd579f4af13ef15cd2efb8d271eca0209a3c',
  'vocab.json': '5154e188dec1e665f0d6411f003ba91bbdf62757f45c5188f39d018e058a4e8e',
};
const hash = (data) => createHash('sha256').update(data).digest('hex');

fs.mkdirSync('models', { recursive: true });
for (const [name, expected] of Object.entries(files)) {
  const target = `models/${name}`;
  if (fs.existsSync(target) && hash(fs.readFileSync(target)) === expected) continue;
  const response = await fetch(`${base}/${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (hash(data) !== expected) throw new Error(`${name}: checksum mismatch`);
  fs.writeFileSync(target, data);
  console.log(`downloaded ${name}`);
}
