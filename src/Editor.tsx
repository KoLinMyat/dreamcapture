import { useCallback, useEffect, useRef, useState } from 'react';
import { dc, type MediaFile } from './api';
import { exportRanges, videoDuration } from './video';
import { makeCaptions, mapCaptions, toSrt, type Caption } from './captions';

type Clip = { start: number; end: number; removed: boolean };
type Props = { file: MediaFile | null; active: boolean; onOpen(file: MediaFile): void; notify(text: string): void };

const time = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export function Editor({ file, active, onOpen, notify }: Props) {
  const player = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [clips, setClips] = useState<Clip[]>([]);
  const [history, setHistory] = useState<Clip[][]>([]);
  const [selected, setSelected] = useState(0);
  const [now, setNow] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [listening, setListening] = useState<number | null>(null);
  const [burn, setBurn] = useState(true);
  const current = useRef(file);
  current.current = file;

  useEffect(() => {
    setClips([]);
    setCaptions([]);
    setHistory([]);
    setSelected(0);
    setNow(0);
    setDuration(0);
    if (!file) return;
    let stale = false;
    videoDuration(file.url).then(
      (d) => {
        if (stale) return;
        setDuration(d);
        setClips([{ start: 0, end: d, removed: false }]);
      },
      (error) => notify(`Video ဖွင့်လို့မရပါ: ${error.message}`),
    );
    return () => {
      stale = true;
    };
  }, [file, notify]);

  const change = useCallback(
    (next: Clip[]) => {
      setHistory((h) => [...h, clips]);
      setClips(next);
    },
    [clips],
  );

  const split = useCallback(() => {
    const at = player.current?.currentTime ?? 0;
    const i = clips.findIndex((c) => at > c.start + 0.05 && at < c.end - 0.05);
    if (i < 0) return;
    const c = clips[i];
    change([...clips.slice(0, i), { ...c, end: at }, { ...c, start: at }, ...clips.slice(i + 1)]);
    setSelected(i + 1);
  }, [clips, change]);

  const toggle = useCallback(() => {
    if (clips[selected]) change(clips.map((c, i) => (i === selected ? { ...c, removed: !c.removed } : c)));
  }, [clips, selected, change]);

  const undo = useCallback(() => {
    const previous = history.at(-1);
    if (!previous) return;
    setClips(previous);
    setHistory(history.slice(0, -1));
    setSelected(0);
  }, [history]);

  // CapCut-style shortcuts.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      // Typing in a caption box must not cut or delete clips.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'b') split();
      else if (ctrl && e.key.toLowerCase() === 'z') undo();
      else if (e.key === 'Delete' || e.key === 'Backspace') toggle();
      else if (e.key === ' ') {
        const v = player.current;
        if (v) void (v.paused ? v.play() : v.pause());
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, split, toggle, undo]);

  useEffect(() => {
    if (!active) player.current?.pause();
  }, [active]);

  // Preview jumps over removed parts while playing.
  const onTime = () => {
    const v = player.current!;
    setNow(v.currentTime);
    if (v.paused) return;
    const clip = clips.find((c) => v.currentTime >= c.start && v.currentTime < c.end);
    if (!clip?.removed) return;
    const next = clips.find((c) => !c.removed && c.start >= clip.end);
    if (next) v.currentTime = next.start;
    else v.pause();
  };

  const kept = clips.filter((c) => !c.removed);
  const keptTotal = kept.reduce((sum, c) => sum + c.end - c.start, 0);

  const save = async () => {
    if (!file) return;
    player.current?.pause();
    setProgress(0);
    notify('');
    try {
      const out = await exportRanges(file.url, kept, setProgress, burn ? mapCaptions(captions, kept) : []);
      notify(`Export ပြီးပါပြီ: ${out.name}`);
    } catch (error) {
      notify(`Export မရပါ: ${(error as Error).message}`);
    }
    setProgress(null);
  };

  const listen = async () => {
    if (!file) return;
    setListening(0);
    notify('Caption ထုတ်နေပါတယ်…');
    try {
      const made = await makeCaptions(file.url, setListening);
      // Another video may have been opened while this one was being processed.
      if (current.current === file) {
        setCaptions(made);
        notify(made.length ? `Caption ${made.length} ကြောင်း ရပါပြီ။ မတင်ခင် ပြန်စစ်ပါ။` : 'စကားပြောသံ မတွေ့ပါ');
      }
    } catch (error) {
      notify(`Caption မရပါ: ${(error as Error).message}`);
    }
    setListening(null);
  };

  const saveSrt = async () => {
    const out = await dc.saveSrt(toSrt(mapCaptions(captions, kept)));
    notify(`သိမ်းပြီးပါပြီ: ${out.name}`);
  };
  const copyText = async () => {
    await dc.copyText(mapCaptions(captions, kept).map((c) => c.text).join('\n'));
    notify('စာသား Copy ကူးပြီးပါပြီ');
  };
  const spoken = captions.find((c) => now >= c.start && now < c.end);

  const open = async () => {
    const picked = await dc.openVideo();
    if (picked) onOpen(picked);
  };

  return (
    <div className="editor">
      <div className="row">
        <button onClick={open} disabled={progress !== null}>Video ဖွင့်မယ်</button>
        <span>{file?.name}</span>
      </div>
      {file && (
        <>
          <div className="player">
            <video ref={player} src={file.url} controls onTimeUpdate={onTime} onSeeked={onTime} />
            {spoken && <p className="subtitle">{spoken.text}</p>}
          </div>
          <div className="timeline">
            {clips.map((c, i) => (
              <button
                key={c.start}
                aria-label={`Clip ${i + 1}`}
                className={`clip ${c.removed ? 'removed' : ''} ${i === selected ? 'on' : ''}`}
                style={{ flexGrow: c.end - c.start }}
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  const at = c.start + ((e.clientX - box.left) / box.width) * (c.end - c.start);
                  setSelected(i);
                  if (e.clientX) player.current!.currentTime = at;
                }}
              >
                {time(c.end - c.start)}
              </button>
            ))}
            {duration > 0 && <i style={{ left: `${(now / duration) * 100}%` }} />}
          </div>
          <div className="row">
            <button onClick={split} disabled={progress !== null}>ဖြတ် (Ctrl+B)</button>
            <button onClick={toggle} disabled={progress !== null}>{clips[selected]?.removed ? 'ပြန်ထည့်' : 'ဖျက်'} (Del)</button>
            <button onClick={undo} disabled={!history.length || progress !== null}>Undo (Ctrl+Z)</button>
            <span className="spacer" />
            <span>{time(now)} · ထွက်မယ့်အရှည် {time(keptTotal)}</span>
            <button className="primary" onClick={save} disabled={progress !== null || keptTotal <= 0}>
              {progress === null ? 'Export MP4' : `${Math.round(progress * 100)}%`}
            </button>
          </div>
          <div className="row">
            <button onClick={listen} disabled={listening !== null || progress !== null}>
              {listening === null ? 'မြန်မာ Caption ထုတ်မယ်' : `Caption ${Math.round(listening * 100)}%`}
            </button>
            {captions.length > 0 && (
              <>
                <label><input type="checkbox" checked={burn} onChange={(e) => setBurn(e.target.checked)} /> Export မှာ စာတန်းထိုး</label>
                <span className="spacer" />
                <button onClick={copyText}>စာသား Copy</button>
                <button onClick={saveSrt}>SRT သိမ်း</button>
              </>
            )}
          </div>
          {captions.map((c, i) => (
            <div className="caption" key={c.start}>
              <button onClick={() => { player.current!.currentTime = c.start + 0.01; }}>{time(c.start)}</button>
              <input
                aria-label={`Caption ${i + 1}`}
                value={c.text}
                onChange={(e) => setCaptions(captions.map((x, n) => (n === i ? { ...x, text: e.target.value } : x)))}
              />
              <button aria-label={`Caption ${i + 1} ဖျက်`} onClick={() => setCaptions(captions.filter((_, n) => n !== i))}>✕</button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
