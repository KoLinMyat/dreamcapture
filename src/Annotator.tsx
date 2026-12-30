import { useEffect, useRef, useState } from 'react';
import { dc } from './api';

type Tool = 'arrow' | 'box' | 'highlight' | 'text' | 'number';
type Shape = { tool: Tool; x: number; y: number; x2: number; y2: number; color: string; text: string };

const TOOLS: [Tool, string][] = [['arrow', 'မြား'], ['box', 'ဘောင်'], ['highlight', 'Highlight'], ['text', 'စာ'], ['number', 'နံပါတ်']];

function draw(ctx: CanvasRenderingContext2D, s: Shape, unit: number) {
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineWidth = 4 * unit;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (s.tool === 'box') {
    ctx.strokeRect(s.x, s.y, s.x2 - s.x, s.y2 - s.y);
  } else if (s.tool === 'highlight') {
    ctx.globalAlpha = 0.35;
    ctx.fillRect(s.x, s.y, s.x2 - s.x, s.y2 - s.y);
  } else if (s.tool === 'arrow') {
    const angle = Math.atan2(s.y2 - s.y, s.x2 - s.x);
    const head = 18 * unit;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x2, s.y2);
    for (const side of [-0.5, 0.5]) {
      ctx.moveTo(s.x2, s.y2);
      ctx.lineTo(s.x2 - head * Math.cos(angle + side), s.y2 - head * Math.sin(angle + side));
    }
    ctx.stroke();
  } else if (s.tool === 'text') {
    ctx.font = `bold ${28 * unit}px "Myanmar Text", "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(s.text, s.x2, s.y2);
  } else {
    ctx.beginPath();
    ctx.arc(s.x2, s.y2, 18 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${20 * unit}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.text, s.x2, s.y2);
  }
  ctx.restore();
}

export function Annotator({ image, notify }: { image: string; notify(text: string): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<Tool>('arrow');
  const [color, setColor] = useState('#ff3b30');
  const [text, setText] = useState('စာသား');
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [drawing, setDrawing] = useState<Shape | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setPicture(img);
    img.src = image;
  }, [image]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !picture) return;
    c.width = picture.width;
    c.height = picture.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(picture, 0, 0);
    const unit = Math.max(1, picture.width / 1200);
    for (const s of drawing ? [...shapes, drawing] : shapes) draw(ctx, s, unit);
  }, [picture, shapes, drawing]);

  const point = (e: React.PointerEvent) => {
    const c = canvas.current!;
    const box = c.getBoundingClientRect();
    return { x: ((e.clientX - box.left) * c.width) / box.width, y: ((e.clientY - box.top) * c.height) / box.height };
  };

  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    const label = tool === 'number' ? String(shapes.filter((s) => s.tool === 'number').length + 1) : text;
    setDrawing({ tool, color, text: label, x: p.x, y: p.y, x2: p.x, y2: p.y });
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = point(e);
    setDrawing({ ...drawing, x2: p.x, y2: p.y });
  };
  const up = () => {
    if (!drawing) return;
    const placed = drawing.tool === 'text' || drawing.tool === 'number';
    if (placed || Math.hypot(drawing.x2 - drawing.x, drawing.y2 - drawing.y) > 4) setShapes([...shapes, drawing]);
    setDrawing(null);
  };

  const png = () => canvas.current!.toDataURL('image/png');

  return (
    <div className="annotator">
      <div className="row">
        {TOOLS.map(([id, label]) => (
          <button key={id} className={tool === id ? 'on' : ''} onClick={() => setTool(id)}>{label}</button>
        ))}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="အရောင်" />
        {tool === 'text' && <input value={text} onChange={(e) => setText(e.target.value)} aria-label="ထည့်မယ့်စာ" />}
        <button onClick={() => setShapes(shapes.slice(0, -1))} disabled={!shapes.length}>Undo</button>
        <span className="spacer" />
        <button onClick={async () => { await dc.copyImage(png()); notify('Copy ကူးပြီးပါပြီ'); }}>Copy</button>
        <button className="primary" onClick={async () => { const f = await dc.savePng(png()); notify(`သိမ်းပြီးပါပြီ: ${f.name}`); }}>Save PNG</button>
      </div>
      <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
    </div>
  );
}
