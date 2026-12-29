import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { VisualContext } from '@/agent/pythonEngineClient';

type Point = { x: number; y: number };
type Box = Point & { width: number; height: number; label: string };
type Size = { width: number; height: number };
const clamp = (x: number, max: number) => Math.max(0, Math.min(x, max));

export function selectionBox(point: Point, start: Point | undefined, items: Box[], size: Size): Box {
  const {x, y} = point;
  if (start && Math.hypot(x-start.x, y-start.y) > 5) {
    return { x: Math.min(start.x,x), y: Math.min(start.y,y), width: Math.abs(start.x-x) || 1,
      height: Math.abs(start.y-y) || 1, label: 'Selected region' };
  }
  const hit = items.filter(b => x >= b.x && x <= b.x+b.width && y >= b.y && y <= b.y+b.height)
    .sort((a,b) => a.width*a.height - b.width*b.height)[0];
  return hit ?? { x: clamp(x-24,size.width-48), y: clamp(y-24,size.height-48),
    width: Math.min(size.width,48), height: Math.min(size.height,48), label: 'Selected point' };
}

function readBounds(items: unknown, size: Size): Box[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0,160).flatMap(item => {
    if (!item || typeof item.label !== 'string' || ![item.x,item.y,item.width,item.height].every(Number.isFinite)) return [];
    const x = clamp(item.x,size.width), y = clamp(item.y,size.height);
    const width = clamp(item.x+item.width,size.width)-x, height = clamp(item.y+item.height,size.height)-y;
    const label = item.label.replace(/[\x00-\x1f]+/g,' ').trim().slice(0,120);
    return label && width > 1 && height > 1 && width*height < size.width*size.height*.85
      ? [{ x, y, width, height, label }] : [];
  });
}

export function PreviewSurface({ children, frame, url, device, picking, onSelect, onCancel }: {
  children: ReactNode; frame: RefObject<HTMLIFrameElement>; url: string; device: string; picking: boolean;
  onSelect: (target: VisualContext) => void; onCancel: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [available,setAvailable] = useState({width:0,height:0});
  const phone = device === 'phone';
  const tablet = device === 'tablet';
  const size = phone ? {width:390,height:844} : tablet ? {width:820,height:1180} : available;
  const margin = phone ? 24 : 0;
  const scale = (phone || tablet) && available.width && available.height
    ? Math.min(1,available.width/(size.width+margin),available.height/(size.height+margin)) : 1;
  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => setAvailable({width:el.clientWidth,height:el.clientHeight});
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  },[]);
  const [items,setItems] = useState<Box[]>([]);
  const [point,setPoint] = useState<Point>();
  const start = useRef<Point>();
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    start.current = undefined;
    setPoint(undefined);
    setItems([]);
    if (!picking) return;
    layer.current?.focus({preventScroll:true});
    const origin = new URL(url).origin;
    const id = crypto.randomUUID();
    const request = () => frame.current?.contentWindow?.postMessage({type:'flutterforge:targets',id},origin);
    function receive(event: MessageEvent) {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow ||
          event.data?.type !== 'flutterforge:bounds' || event.data.id !== id ||
          event.data.width !== size.width || event.data.height !== size.height) return;
      setItems(readBounds(event.data.items,size));
    }
    window.addEventListener('message',receive);
    request();
    const timer = window.setInterval(request,500);
    return () => {window.removeEventListener('message',receive); window.clearInterval(timer);};
  },[picking,url,frame,size.width,size.height]);
  const coords = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)*size.width/r.width,size.width),y:clamp((e.clientY-r.top)*size.height/r.height,size.height)};
  };
  const box = point && selectionBox(point,start.current,items,size);
  function choose(b: Box) {
    const nearby = items.filter(i => i.label !== b.label && i.x < b.x+b.width && i.x+i.width > b.x &&
      i.y < b.y+b.height && i.y+i.height > b.y).slice(0,3).map(i=>i.label).join(', ').slice(0,150);
    onSelect({screen: (phone ? 'Mobile' : tablet ? 'Tablet' : 'Desktop')+' '+size.width+' × '+size.height,
      component: b.label+' · x '+Math.round(b.x)+', y '+Math.round(b.y)+' · '+Math.round(b.width)+' × '+Math.round(b.height)+' px'+(nearby ? ' · '+nearby : '')});
  }
  const [index,setIndex] = useState(0);
  return <div ref={stage} className="ff-preview-stage">
    <div className="ff-device" data-mode={device} style={phone || tablet ? {width:size.width,height:size.height,transform:'scale('+scale+')'} : undefined}>
      {children}
      {picking && <div ref={layer} className="ff-pick-layer" tabIndex={0} role="application"
        aria-label="Select a preview element" aria-description="Click a control or drag an area. Use arrows to cycle controls, Enter to select, Escape to cancel."
        onPointerDown={e=>{ if(e.button!==0 || !e.isPrimary)return; e.currentTarget.setPointerCapture(e.pointerId); start.current=coords(e); setPoint(start.current); }}
        onPointerMove={e=>{if(e.isPrimary)setPoint(coords(e));}}
        onPointerLeave={()=>{if(!start.current)setPoint(undefined);}}
        onPointerCancel={()=>{start.current=undefined;setPoint(undefined);}}
        onPointerUp={e=>{
          if(!start.current || !e.isPrimary)return;
          choose(selectionBox(coords(e),start.current,items,size));
          start.current=undefined;
        }}
        onKeyDown={e=>{
          if(e.key==='Escape')onCancel();
          if(!items.length)return;
          if(e.key==='Enter' && box)choose(box);
          if(e.key.startsWith('Arrow')){
            e.preventDefault();
            const next = !point ? 0 : (index+(/Left|Up/.test(e.key)?-1:1)+items.length)%items.length;
            setIndex(next);
            const item=items[next];
            setPoint({x:item.x+item.width/2,y:item.y+item.height/2});
          }
        }}>
        {box && <div className="ff-selection" style={{left:box.x,top:box.y,width:box.width,height:box.height}}/>}
        {box && <span aria-live="polite" style={{left:clamp(box.x,size.width-240),top:box.y>38?box.y-32:Math.min(size.height-32,box.y+box.height+4)}}>{box.label}</span>}
      </div>}
    </div>
  </div>;
}
