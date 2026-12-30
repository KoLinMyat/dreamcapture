const { app, BrowserWindow, ipcMain, desktopCapturer, session, protocol, screen, clipboard, nativeImage, globalShortcut, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

protocol.registerSchemesAsPrivileged([
  { scheme: 'dc', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

const DIST = path.join(__dirname, '..', 'dist');
// The renderer only ever sees ids, never file paths.
const media = new Map(); // id -> absolute path
// The bundled speech model.
const MODEL_DIR = app.isPackaged ? path.join(process.resourcesPath, 'models') : path.join(__dirname, '..', 'models');
const writers = new Map(); // id -> FileHandle
let nextId = 1;
let win;
let chosen = { sourceId: null, systemAudio: false };

const outputDir = () => {
  const dir = process.env.DREAMCAPTURE_DIR || path.join(app.getPath('videos'), 'DreamCapture');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const register = (file) => {
  const id = String(nextId++);
  media.set(id, file);
  return { id, name: path.basename(file), url: `dc://app/media/${id}` };
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska' };

async function serve(request) {
  const { pathname } = new URL(request.url);
  let file;
  if (pathname.startsWith('/media/')) {
    file = media.get(pathname.slice('/media/'.length));
  } else if (['/model/freococo.onnx', '/model/vocab.json'].includes(pathname)) {
    file = path.join(MODEL_DIR, path.basename(pathname));
  } else {
    const candidate = path.join(DIST, pathname === '/' ? 'index.html' : decodeURIComponent(pathname));
    if (candidate.startsWith(DIST + path.sep)) file = candidate;
  }
  if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });

  const { size } = await fs.promises.stat(file);
  const headers = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), end);
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = String(Math.max(0, end - start + 1));
  const body = size === 0 ? null : Readable.toWeb(fs.createReadStream(file, { start, end }));
  return new Response(body, { status, headers });
}

const listSources = (thumbnailSize) => desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize });

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, '0')}`;
};

function registerIpc() {
  ipcMain.handle('platform', () => process.platform);

  ipcMain.handle('sources', async () =>
    (await listSources({ width: 320, height: 180 })).map((s) => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() })),
  );

  ipcMain.handle('select-source', (_e, sourceId, systemAudio) => {
    chosen = { sourceId, systemAudio };
  });

  ipcMain.handle('screenshot', async (_e, sourceId) => {
    win.hide();
    try {
      await new Promise((r) => setTimeout(r, 350)); // let the window leave the screen
      const display = screen.getPrimaryDisplay();
      const size = {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
      };
      const sources = await listSources(size);
      const source = sources.find((s) => s.id === sourceId) || sources.find((s) => s.id.startsWith('screen:'));
      if (!source || source.thumbnail.isEmpty()) throw new Error('Screen capture failed');
      return source.thumbnail.toDataURL();
    } finally {
      win.show();
    }
  });

  ipcMain.handle('copy-image', (_e, dataUrl) => clipboard.writeImage(nativeImage.createFromDataURL(dataUrl)));

  ipcMain.handle('save-png', async (_e, dataUrl) => {
    const file = path.join(outputDir(), `Screenshot_${stamp()}.png`);
    await fs.promises.writeFile(file, nativeImage.createFromDataURL(dataUrl).toPNG());
    return register(file);
  });

  ipcMain.handle('copy-text', (_e, text) => clipboard.writeText(String(text)));

  ipcMain.handle('save-srt', async (_e, text) => {
    const file = path.join(outputDir(), `Captions_${stamp()}.srt`);
    await fs.promises.writeFile(file, String(text), 'utf8');
    return register(file);
  });

  ipcMain.handle('file-create', async (_e, prefix, ext) => {
    if (!['mp4', 'webm'].includes(ext) || !/^[A-Za-z]+$/.test(prefix)) throw new Error('Bad file type');
    const file = path.join(outputDir(), `${prefix}_${stamp()}.${ext}`);
    const handle = await fs.promises.open(file, 'wx');
    const info = register(file);
    writers.set(info.id, handle);
    return info;
  });

  ipcMain.handle('file-write', async (_e, id, data, position) => {
    await writers.get(id).write(data, 0, data.byteLength, position);
  });

  ipcMain.handle('file-close', async (_e, id) => {
    await writers.get(id)?.close();
    writers.delete(id);
  });

  ipcMain.handle('file-delete', async (_e, id) => {
    await writers.get(id)?.close();
    writers.delete(id);
    if (media.has(id)) await fs.promises.rm(media.get(id), { force: true });
    media.delete(id);
  });

  ipcMain.handle('open-video', async () => {
    const result = await dialog.showOpenDialog(win, {
      defaultPath: outputDir(),
      properties: ['openFile'],
      filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'mov', 'mkv'] }],
    });
    return result.canceled ? null : register(result.filePaths[0]);
  });

  ipcMain.handle('show-folder', () => shell.openPath(outputDir()));
  ipcMain.handle('minimize', () => win.minimize());
  ipcMain.handle('restore', () => {
    win.restore();
    win.focus();
  });
}

app.whenReady().then(() => {
  protocol.handle('dc', serve);
  registerIpc();

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const video = sources.find((s) => s.id === chosen.sourceId);
    if (!video) return callback({});
    // System audio ("loopback") is only supported on Windows.
    callback(chosen.systemAudio && process.platform === 'win32' ? { video, audio: 'loopback' } : { video });
  });

  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#111318',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadURL('dc://app/index.html');

  globalShortcut.register('CommandOrControl+Shift+R', () => win.webContents.send('shortcut', 'record'));
  globalShortcut.register('CommandOrControl+Shift+S', () => win.webContents.send('shortcut', 'screenshot'));
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
