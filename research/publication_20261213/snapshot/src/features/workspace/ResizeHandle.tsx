import { useEffect, useRef } from 'react';

/** Pointer capture keeps resizing reliable across nested panels and touch input. */
export function ResizeHandle({ label, value, min, max, onChange, horizontal = false, trailing = false }: {
  label: string; value: number; min: number; max: number; onChange: (value: number) => void; horizontal?: boolean; trailing?: boolean;
}) {
  const start = useRef<{ position: number; value: number } | null>(null);
  useEffect(() => () => { document.body.classList.remove('workspace-resizing'); }, []);
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  return <div role="separator" tabIndex={0} aria-label={label} aria-orientation={horizontal ? 'horizontal' : 'vertical'} aria-valuenow={Math.round(value)} aria-valuemin={min} aria-valuemax={max}
    className={`workspace-resize ${horizontal ? 'workspace-resize-horizontal' : ''}`}
    onPointerDown={event => {
      event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
      start.current = { position: horizontal ? event.clientY : event.clientX, value };
      document.body.classList.add('workspace-resizing');
    }}
    onPointerMove={event => {
      if (!start.current) return;
      const delta = (horizontal ? event.clientY : event.clientX) - start.current.position;
      onChange(clamp(start.current.value + (horizontal || trailing ? -delta : delta)));
    }}
    onLostPointerCapture={() => { start.current = null; document.body.classList.remove('workspace-resizing'); }}
    onPointerUp={event => event.currentTarget.releasePointerCapture(event.pointerId)}
    onKeyDown={event => {
      const decrease = horizontal ? 'ArrowDown' : trailing ? 'ArrowRight' : 'ArrowLeft';
      const increase = horizontal ? 'ArrowUp' : trailing ? 'ArrowLeft' : 'ArrowRight';
      if ([decrease, increase, 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        onChange(event.key === 'Home' ? min : event.key === 'End' ? max : clamp(value + (event.key === increase ? 20 : -20)));
      }
    }} />;
}
