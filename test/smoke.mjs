// Drives the real app: record the screen, cut, export, take and save a screenshot.
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dreamcapture-'));
// a video whose sound is the speech clip
const speech = path.join(dir, 'speech.mp4');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=navy:s=1280x720:r=30', '-i', 'test/fixtures/burmese.wav', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', speech]);
const app = await _electron.launch({
  args: ['.', '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  env: { ...process.env, DREAMCAPTURE_DIR: dir },
});
const errors = [];
try {
  app.process().stderr.on('data', (d) => process.env.DEBUG_APP && process.stdout.write(d));
  const page = await app.firstWindow();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const files = (prefix) => fs.readdirSync(dir).filter((f) => f.startsWith(prefix));
  const status = () => page.getByRole('status').textContent();

  // REAL_CAPTURE=1 (used on Windows) records the actual screen. Otherwise the source is swapped for the app's
  // own window, because Xvfb can't open a second screen capturer. Everything after that is the real code.
  if (process.env.REAL_CAPTURE) {
    await page.locator('.source').first().waitFor();
    const computerAudio = page.getByLabel('ကွန်ပျူတာအသံ');
    if (await computerAudio.isEnabled()) await computerAudio.uncheck(); // CI machines have no sound device
  } else {
    await page.waitForLoadState('load');
    await app.evaluate(({ desktopCapturer, session, nativeImage, BrowserWindow }) => {
      const thumbnail = nativeImage.createFromBitmap(Buffer.alloc(1280 * 720 * 4, 200), { width: 1280, height: 720 });
      desktopCapturer.getSources = async () => [{ id: 'screen:test', name: 'Test screen', thumbnail }];
      session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
        callback({ video: BrowserWindow.getAllWindows()[0].webContents.mainFrame });
      });
    });
    await page.getByRole('button', { name: 'Refresh' }).click();
    await page.getByText('Test screen').waitFor();
  }

  await page.getByRole('button', { name: '● Record' }).click();
  await page.getByRole('button', { name: /ရပ်မယ်/ }).waitFor();
  await page.waitForTimeout(4000);
  await page.getByRole('button', { name: /ရပ်မယ်/ }).click();

  await page.locator('.clip').first().waitFor({ timeout: 30000 }).catch(async (e) => {
    throw new Error(`no clip; status: ${await status()}; ${e.message}`);
  });
  assert.equal(files('Recording_').length, 1);
  assert.equal(files('Raw_').length, 0);

  // cut at 1s and 2s, remove the middle part
  const seek = (t) => page.locator('video').evaluate((v, t) => new Promise((r) => { v.onseeked = r; v.currentTime = t; }), t);
  await seek(1);
  await page.keyboard.press('Control+b');
  await seek(2);
  await page.keyboard.press('Control+b');
  assert.equal(await page.locator('.clip').count(), 3);
  await page.getByRole('button', { name: 'Clip 2' }).evaluate((b) => b.click());
  await page.keyboard.press('Delete');
  assert.equal(await page.locator('.clip.removed').count(), 1);

  const sourceLength = await page.locator('video').evaluate((v) => v.duration);
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.waitForFunction(() => /Export (ပြီး|မရ)/.test(document.querySelector('footer').textContent), null, { timeout: 60000 });
  assert.match(await status(), /Export ပြီးပါပြီ/);
  const [edited] = files('Edited_');
  assert.ok(fs.statSync(path.join(dir, edited)).size > 1000);

  // the exported file must be about 1s shorter than the source
  const exportedLength = (() => {
    const bytes = fs.readFileSync(path.join(dir, edited));
    const at = bytes.indexOf('mvhd');
    const version = bytes[at + 4];
    const scale = bytes.readUInt32BE(at + (version ? 24 : 16));
    const length = version ? Number(bytes.readBigUInt64BE(at + 28)) : bytes.readUInt32BE(at + 20);
    return length / scale;
  })();
  assert.ok(Math.abs(sourceLength - 1 - exportedLength) < 0.3, `source ${sourceLength}s, exported ${exportedLength}s`);

  // Ctrl+Shift+R arrives from the main process, with no click behind it.
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  const shortcut = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut', 'record'));
  await page.waitForTimeout(6000); // outlive the activation left by the last click
  await shortcut();
  await page.getByRole('button', { name: /ရပ်မယ်/ }).waitFor({ timeout: 10000 }).catch(async () => {
    throw new Error(`shortcut did not start recording: ${await status()}`);
  });
  await page.waitForTimeout(1500);
  await shortcut();
  await page.locator('.clip').first().waitFor();
  await page.waitForFunction(() => document.querySelector('footer').textContent.includes('Recording_'));
  assert.equal(files('Recording_').length, 2);

  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.getByRole('button', { name: 'Screenshot' }).last().click();
  const canvas = page.locator('canvas');
  await canvas.waitFor();
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 250, box.y + 150);
  await page.mouse.up();
  await page.screenshot({ path: path.join(dir, 'ui.png') });
  await page.getByRole('button', { name: 'Save PNG' }).click();
  await page.waitForFunction(() => document.querySelector('footer').textContent.includes('.png'));
  assert.equal(files('Screenshot_').length, 1);

  // Burmese captions from a real speech clip (test/fixtures), then SRT and burned-in export.
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, speech);
  await page.getByRole('button', { name: 'Video Edit' }).click();
  await page.getByRole('button', { name: 'Video ဖွင့်မယ်' }).click();
  await page.getByText('speech.mp4').waitFor();
  await page.locator('.clip').first().waitFor();
  await page.getByRole('button', { name: 'မြန်မာ Caption ထုတ်မယ်' }).click();
  await page.waitForFunction(() => /ကြောင်း ရပါပြီ|Caption မရ|မတွေ့/.test(document.querySelector('footer').textContent), null, { timeout: 120000 });
  assert.match(await status(), /ကြောင်း ရပါပြီ/);
  const heard = (await page.locator('.caption input').evaluateAll((all) => all.map((i) => i.value))).join('');
  console.log(`heard: ${heard}`);
  assert.match(heard, /တံဆိပ်/);
  await page.screenshot({ path: path.join(dir, 'captions.png') });
  await page.getByRole('button', { name: 'SRT သိမ်း' }).click();
  await page.waitForFunction(() => document.querySelector('footer').textContent.includes('.srt'));
  assert.match(fs.readFileSync(path.join(dir, files('Captions_')[0]), 'utf8'), /00:00:0\d,\d{3} --> [\s\S]*တံဆိပ်/);
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.waitForFunction(() => /Export (ပြီး|မရ)/.test(document.querySelector('footer').textContent), null, { timeout: 120000 });
  assert.match(await status(), /Export ပြီးပါပြီ/);

  assert.deepEqual(errors, []);
  console.log(`PASS  source ${sourceLength.toFixed(2)}s -> exported ${exportedLength.toFixed(2)}s  ${dir}`);
} finally {
  if (errors.length) console.log(errors);
  await app.close();
}
