import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, MousePointer, Pen, Pointer, Square } from 'lucide-react';
import type { AnnotationStroke, NormalizedPoint, RemotePointer } from '../types';

export type AnnotationTool = 'off' | 'laser' | 'pen' | 'rect';

const COLORS = [
  { label: 'Red', value: '#f43f5e' },
  { label: 'Green', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Cyan', value: '#06b6d4' },
];

interface ScreenAnnotationOverlayProps {
  strokes: AnnotationStroke[];
  remotePointers: Record<string, RemotePointer>;
  onMovePointer: (x: number, y: number, active: boolean) => void;
  onAddStroke: (tool: 'pen' | 'rect', color: string, points: NormalizedPoint[]) => void;
  onClearStrokes: () => void;
}

export function ScreenAnnotationOverlay({
  strokes,
  remotePointers,
  onMovePointer,
  onAddStroke,
  onClearStrokes,
}: ScreenAnnotationOverlayProps) {
  const [tool, setTool] = useState<AnnotationTool>('off');
  const [color, setColor] = useState<string>(COLORS[0].value);
  const [draftPoints, setDraftPoints] = useState<NormalizedPoint[] | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointerEmitRef = useRef(0);

  const getNormalizedPoint = useCallback((clientX: number, clientY: number): NormalizedPoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  }, []);

  const drawAll = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const renderStroke = (
      strokeTool: 'pen' | 'rect',
      strokeColor: string,
      pts: NormalizedPoint[]
    ) => {
      if (pts.length === 0) return;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (strokeTool === 'rect' && pts.length >= 2) {
        const start = pts[0];
        const end = pts[pts.length - 1];
        const x = Math.min(start.x, end.x) * rect.width;
        const y = Math.min(start.y, end.y) * rect.height;
        const w = Math.abs(end.x - start.x) * rect.width;
        const h = Math.abs(end.y - start.y) * rect.height;
        ctx.fillStyle = `${strokeColor}1f`;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        return;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x * rect.width, pts[0].y * rect.height);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * rect.width, pts[i].y * rect.height);
      }
      if (pts.length === 1) {
        ctx.lineTo(pts[0].x * rect.width + 0.5, pts[0].y * rect.height + 0.5);
      }
      ctx.stroke();
    };

    for (const stroke of strokes) {
      renderStroke(stroke.tool, stroke.color, stroke.points);
    }

    if (draftPoints && (tool === 'pen' || tool === 'rect')) {
      renderStroke(tool, color, draftPoints);
    }
  }, [color, draftPoints, strokes, tool]);

  useEffect(() => {
    drawAll();
  }, [drawAll]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => drawAll());
    observer.observe(container);
    return () => observer.disconnect();
  }, [drawAll]);

  // Turn off remote laser pointer when switching away from laser tool
  useEffect(() => {
    if (tool !== 'laser') {
      onMovePointer(0, 0, false);
    }
  }, [tool, onMovePointer]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== 'pen' && tool !== 'rect') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDraftPoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    if (tool === 'laser') {
      const now = performance.now();
      if (now - lastPointerEmitRef.current > 35) {
        lastPointerEmitRef.current = now;
        onMovePointer(pt.x, pt.y, true);
      }
      return;
    }

    if (!isDrawingRef.current || (tool !== 'pen' && tool !== 'rect')) return;
    setDraftPoints((prev) => {
      if (!prev) return [pt];
      if (tool === 'rect') return [prev[0], pt];
      return [...prev, pt];
    });
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (draftPoints && draftPoints.length > 0 && (tool === 'pen' || tool === 'rect')) {
      onAddStroke(tool, color, draftPoints);
    }
    setDraftPoints(null);
  };

  const activePointers = Object.values(remotePointers).filter((p) => p.active);

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-2xl">
      {/* Synchronized annotation canvas */}
      <canvas ref={canvasRef} className="h-full w-full" />

      {/* Interactive pointer/draw surface when a tool is active */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onPointerLeave={() => {
          if (tool === 'laser') onMovePointer(0, 0, false);
          if (isDrawingRef.current) finishStroke();
        }}
        className={`absolute inset-0 ${
          tool === 'off'
            ? 'pointer-events-none'
            : tool === 'laser'
            ? 'pointer-events-auto cursor-none'
            : 'pointer-events-auto cursor-crosshair'
        }`}
      />

      {/* Remote Laser Pointers */}
      {activePointers.map((ptr) => (
        <div
          key={ptr.socketId}
          style={{ left: `${ptr.x * 100}%`, top: `${ptr.y * 100}%` }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-75"
        >
          <div className="relative flex items-center">
            <span className="h-3.5 w-3.5 rounded-full bg-rose-500 shadow-[0_0_12px_3px_rgba(244,63,94,0.85)] ring-2 ring-white" />
            <span className="ml-2 whitespace-nowrap rounded-md bg-rose-600/95 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
              {ptr.name}
            </span>
          </div>
        </div>
      ))}

      {/* Floating Annotation Toolbar */}
      <div className="pointer-events-auto absolute left-3 top-3 flex flex-wrap items-center gap-1 rounded-xl border border-zinc-700/80 bg-zinc-950/85 p-1 shadow-xl backdrop-blur-md">
        <button
          type="button"
          onClick={() => setTool('off')}
          title="View mode (pointer off)"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            tool === 'off'
              ? 'bg-zinc-700 text-white'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
          }`}
        >
          <MousePointer className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">View</span>
        </button>

        <button
          type="button"
          onClick={() => setTool('laser')}
          title="Live Laser Pointer"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            tool === 'laser'
              ? 'bg-rose-600 text-white'
              : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
          }`}
        >
          <Pointer className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Laser</span>
        </button>

        <button
          type="button"
          onClick={() => setTool('pen')}
          title="Draw freehand on screen"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            tool === 'pen'
              ? 'bg-indigo-600 text-white'
              : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
          }`}
        >
          <Pen className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Draw</span>
        </button>

        <button
          type="button"
          onClick={() => setTool('rect')}
          title="Highlight box"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            tool === 'rect'
              ? 'bg-indigo-600 text-white'
              : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
          }`}
        >
          <Square className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Box</span>
        </button>

        <div className="mx-0.5 h-4 w-px bg-zinc-700" />

        {COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => setColor(c.value)}
            title={c.label}
            className={`h-5 w-5 rounded-full border-2 transition ${
              color === c.value ? 'scale-110 border-white' : 'border-transparent opacity-70 hover:opacity-100'
            }`}
            style={{ backgroundColor: c.value }}
          />
        ))}

        {strokes.length > 0 && (
          <>
            <div className="mx-0.5 h-4 w-px bg-zinc-700" />
            <button
              type="button"
              onClick={onClearStrokes}
              title="Clear all annotations"
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-rose-500/20 hover:text-rose-200"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
