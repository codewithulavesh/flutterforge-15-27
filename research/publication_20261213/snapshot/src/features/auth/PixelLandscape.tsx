import { useEffect, useRef, useState } from 'react';

const SCENE = '/assets/landing/courtyard-india.webp';

/** Reconstruct the supplied artwork from a responsive field of fine, colored strands. */
export function PixelLandscape() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = window.matchMedia('(min-width: 768px)');
    let frame = 0;
    let last = 0;
    let phase = 0;
    let disposed = false;
    let width = 1, height = 1;
    const particles: Array<{ x: number; y: number; color: string; size: number; seed: number }> = [];
    const source = new Image();
    const pointer = { x: -1000, y: -1000 };
    const panel = element.parentElement;
    const move = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      pointer.x = event.clientX - bounds.left; pointer.y = event.clientY - bounds.top;
    };
    const leave = () => { pointer.x = -1000; pointer.y = -1000; };
    panel?.addEventListener('pointermove', move);
    panel?.addEventListener('pointerleave', leave);
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      if (!particles.length) return;
      // Transparent canvas preserves the full-resolution artwork below.
      const moving = !paused && !reduced.matches;
      ctx.lineCap = 'round';
      for (const p of particles) {
        const wave = moving ? Math.sin(phase * 1.1 + p.y * .015 + p.x * .008) : 0;
        const dx = p.x - pointer.x, dy = p.y - pointer.y;
        const distance = Math.hypot(dx, dy);
        const force = moving ? Math.max(0, 1 - distance / 65) ** 2 * 2 : 0;
        const bendX = wave * .45 + dx / Math.max(distance, 1) * force;
        const bendY = dy / Math.max(distance, 1) * force * .2;
        const length = 1.5 + (1 + Math.sin(p.seed)) * .65;
        const lean = Math.sin(p.seed * .7) * .35;
        ctx.globalAlpha = .35 + .15 * (1 + Math.sin(phase + p.seed)) / 2;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = .55;
        ctx.beginPath();
        // Anchored roots and flexible tips give a brushed, hair-like texture.
        ctx.moveTo(p.x, p.y);
        ctx.quadraticCurveTo(
          p.x + lean + bendX * .3, p.y - length * .5,
          p.x + lean + bendX, p.y - length + bendY,
        );
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    const tick = (now: number) => {
      if (now - last >= 40) {
        phase += Math.min((now - last) / 1000, .05);
        last = now; draw();
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      draw(); last = 0;
      if (!paused && !reduced.matches && desktop.matches && !document.hidden && particles.length) frame = requestAnimationFrame(tick);
    };
    const resize = () => {
      if (desktop.matches && !reduced.matches && !paused && !source.src) source.src = SCENE;
      const bounds = element.getBoundingClientRect();
      width = Math.max(1, bounds.width); height = Math.max(1, bounds.height);
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      element.width = Math.round(width * ratio); element.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles.length = 0;
      if (desktop.matches && !reduced.matches && !paused && source.naturalWidth) {
        const sample = document.createElement('canvas');
        // Bound the particle count while preserving the architectural silhouette.
        const spacing = Math.max(4, Math.sqrt(width * height / 4000));
        const cols = Math.ceil(width / spacing), rows = Math.ceil(height / spacing);
        sample.width = cols; sample.height = rows;
        const pixels = sample.getContext('2d', { willReadFrequently: true });
        if (pixels) {
          const scale = Math.max(width / source.naturalWidth, height / source.naturalHeight);
          const drawnWidth = source.naturalWidth * scale, drawnHeight = source.naturalHeight * scale;
          pixels.drawImage(source, (width - drawnWidth) / 2 / spacing,
            (height - drawnHeight) / 2 / spacing, drawnWidth / spacing, drawnHeight / spacing);
          const data = pixels.getImageData(0, 0, cols, rows).data;
          for (let sy = 0; sy < rows; sy++) for (let sx = 0; sx < cols; sx++) {
            const offset = (sy * cols + sx) * 4;
            particles.push({ x: (sx + .5) * spacing, y: (sy + .5) * spacing,
              color: `rgb(${data[offset]},${data[offset + 1]},${data[offset + 2]})`,
              size: spacing * .43, seed: (sy * cols + sx) * 2.399 });
          }
        }
      }
      sync();
    };
    source.onload = () => { if (!disposed) resize(); };

    const observer = new ResizeObserver(resize);
    observer.observe(element);
    reduced.addEventListener('change', resize); desktop.addEventListener('change', resize);
    document.addEventListener('visibilitychange', sync);
    return () => {
      disposed = true; source.onload = null;
      panel?.removeEventListener('pointermove', move); panel?.removeEventListener('pointerleave', leave); observer.disconnect(); cancelAnimationFrame(frame);
      reduced.removeEventListener('change', resize); desktop.removeEventListener('change', resize);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [paused]);
  return <>
    <img loading="lazy" decoding="async" src={SCENE} className="auth-temple-image" alt="" aria-hidden="true" />
    <canvas ref={canvas} className="auth-pixel-landscape" aria-hidden="true" />
    <button type="button" className="auth-scene-control" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? 'Play scenery' : 'Pause scenery'}</button>
  </>;
}
