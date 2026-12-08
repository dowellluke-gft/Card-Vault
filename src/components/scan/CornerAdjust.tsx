import { useEffect, useRef, useState } from 'react';
import type { Point, Quad } from '../../lib/scan/geometry';
import { clamp01, orderQuad } from '../../lib/scan/geometry';

const LABELS = ['TL', 'TR', 'BR', 'BL'] as const;

export function CornerAdjust({
  rawUrl,
  quad,
  onChange,
}: {
  rawUrl: string;
  quad: Quad;
  onChange: (quad: Quad) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [local, setLocal] = useState<Quad>(quad);

  useEffect(() => setLocal(quad), [quad]);

  useEffect(() => {
    if (drag == null) return;
    const onMove = (e: PointerEvent) => {
      const box = wrapRef.current?.getBoundingClientRect();
      if (!box || box.width < 1 || box.height < 1) return;
      const x = clamp01((e.clientX - box.left) / box.width);
      const y = clamp01((e.clientY - box.top) / box.height);
      setLocal((curr) => {
        const next = curr.map((p, i) => (i === drag ? { x, y } : p)) as Point[];
        return next as Quad;
      });
    };
    const onUp = () => {
      setDrag(null);
      setLocal((curr) => {
        const ordered = orderQuad([...curr]);
        onChange(ordered);
        return ordered;
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [drag, onChange]);

  return (
    <div className="scan-corners" ref={wrapRef}>
      <img src={rawUrl} alt="Raw photo for corner adjustment" draggable={false} />
      <svg className="scan-corners-overlay" viewBox="0 0 1 1" preserveAspectRatio="none">
        <polygon
          points={local.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="rgba(47, 111, 237, 0.18)"
          stroke="#2f6fed"
          strokeWidth="0.01"
        />
      </svg>
      {local.map((p, i) => (
        <button
          key={LABELS[i]}
          type="button"
          className="scan-corner-handle"
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
          aria-label={`${LABELS[i]} corner`}
          onPointerDown={(e) => {
            e.preventDefault();
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            setDrag(i);
          }}
        />
      ))}
      <p className="muted small">Drag the four corners onto the card edges, then Apply crop.</p>
    </div>
  );
}
