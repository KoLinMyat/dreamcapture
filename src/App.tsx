import { useCallback, useEffect, useRef, useState } from 'react';
import { dc, type MediaFile, type Source } from './api';
import { startRecording, type Recording } from './recorder';
import { Editor } from './Editor';
import { Annotator } from './Annotator';

type Tab = 'capture' | 'shot' | 'edit';
type State = 'idle' | 'starting' | 'recording' | 'paused' | 'saving';

export function App() {
  const [tab, setTab] = useState<Tab>('capture');
  const [sources, setSources] = useState<Source[]>([]);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [mic, setMic] = useState(true);
  const [systemAudio, setSystemAudio] = useState(false);
  const [isWindows, setIsWindows] = useState(false);
  const [fps, setFps] = useState<30 | 60>(30);
  const [state, setState] = useState<State>('idle');
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState('');
  const [video, setVideo] = useState<MediaFile | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const recording = useRef<Recording | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    const list = await dc.sources();
    setSources(list);
    setSourceId((current) => (list.some((s) => s.id === current) ? current : (list[0]?.id ?? null)));
  }, []);

  useEffect(() => {
    void refresh();
    void dc.platform().then((p) => {
      setIsWindows(p === 'win32');
      setSystemAudio(p === 'win32');
    });
  }, [refresh]);

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);

  const stop = useCallback(async () => {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    setState('saving');
    await dc.restore();
    try {
      const file = await current.stop();
      setVideo(file);
      setTab('edit');
      setMessage(`သိမ်းပြီးပါပြီ: ${file.name}`);
    } catch (error) {
      setMessage(`သိမ်းလို့မရပါ: ${(error as Error).message}`);
    }
    setState('idle');
  }, []);

  const start = useCallback(async () => {
    if (!sourceId || busy.current || recording.current) return;
    busy.current = true;
    setState('starting');
    setMessage('');
    try {
      const current = await startRecording({ sourceId, mic, systemAudio, fps });
      recording.current = current;
      setSeconds(0);
      setState('recording');
      setMessage(current.warnings.join(' · '));
      void current.ended.then(() => {
        if (recording.current === current) void stop();
      });
      await dc.minimize();
    } catch (error) {
      setState('idle');
      setMessage(`Record စလို့မရပါ: ${(error as Error).message}`);
    } finally {
      busy.current = false;
    }
  }, [sourceId, mic, systemAudio, fps, stop]);

  const takeShot = useCallback(async () => {
    if (recording.current) return;
    try {
      setShot(await dc.screenshot(sourceId));
      setTab('shot');
      setMessage('');
    } catch (error) {
      setMessage(`Screenshot မရပါ: ${(error as Error).message}`);
    }
  }, [sourceId]);

  useEffect(
    () =>
      dc.onShortcut((name) => {
        if (name === 'screenshot') void takeShot();
        else if (recording.current) void stop();
        else void start();
      }),
    [start, stop, takeShot],
  );

  const togglePause = () => {
    if (state === 'recording') {
      recording.current?.pause();
      setState('paused');
    } else {
      recording.current?.resume();
      setState('recording');
    }
  };

  const active = state === 'recording' || state === 'paused';
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="app">
      <header>
        <strong>DreamCapture</strong>
        <nav>
          {([['capture', 'Record'], ['shot', 'Screenshot'], ['edit', 'Video Edit']] as const).map(([id, label]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        <span className="spacer" />
        <button onClick={() => dc.showFolder()}>ဖိုင်များ</button>
      </header>

      {tab === 'capture' && (
        <main>
          <div className="row">
            <h2>ဘာကို ရိုက်မလဲ</h2>
            <button onClick={refresh} disabled={active}>Refresh</button>
          </div>
          <div className="sources">
            {sources.map((s) => (
              <button key={s.id} className={`source ${s.id === sourceId ? 'on' : ''}`} onClick={() => setSourceId(s.id)} disabled={active}>
                <img src={s.thumbnail} alt="" />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
          <div className="row">
            <label><input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} disabled={active} /> Mic</label>
            <label><input type="checkbox" checked={systemAudio} onChange={(e) => setSystemAudio(e.target.checked)} disabled={active || !isWindows} /> ကွန်ပျူတာအသံ</label>
            <label>FPS <select value={fps} onChange={(e) => setFps(Number(e.target.value) as 30 | 60)} disabled={active}><option>30</option><option>60</option></select></label>
          </div>
          <div className="row">
            {active ? (
              <>
                <button className="record" onClick={stop}>■ ရပ်မယ် {clock}</button>
                <button onClick={togglePause}>{state === 'paused' ? 'ဆက်ရိုက်' : 'ခဏရပ်'}</button>
              </>
            ) : (
              <>
                <button className="record" onClick={start} disabled={state !== 'idle' || !sourceId}>
                  {state === 'saving' ? 'သိမ်းနေပါတယ်…' : '● Record'}
                </button>
                <button onClick={takeShot} disabled={state !== 'idle'}>Screenshot</button>
              </>
            )}
            <small>Ctrl+Shift+R record/ရပ် · Ctrl+Shift+S screenshot</small>
          </div>
        </main>
      )}

      <main hidden={tab !== 'shot'}>{shot ? <Annotator key={shot} image={shot} notify={setMessage} /> : <p>Screenshot မရိုက်ရသေးပါ။</p>}</main>

      {/* Stays mounted so cuts survive switching tabs. */}
      <main hidden={tab !== 'edit'}>
        <Editor file={video} active={tab === 'edit'} onOpen={setVideo} notify={setMessage} />
      </main>

      <footer role="status">{message}</footer>
    </div>
  );
}
