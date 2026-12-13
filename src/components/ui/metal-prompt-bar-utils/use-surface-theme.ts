import { useEffect, useState } from 'react';

export type SurfaceTheme = 'auto' | 'light' | 'dark';
export function useSurfaceTheme(theme: SurfaceTheme = 'auto'): 'light' | 'dark' {
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const update = () => setResolved(theme !== 'auto' ? theme :
      root.dataset.theme === 'dark' || root.classList.contains('dark') ? 'dark' :
      root.dataset.theme === 'light' || root.classList.contains('light') ? 'light' : media?.matches ? 'dark' : 'light');
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    media?.addEventListener('change', update);
    return () => { observer.disconnect(); media?.removeEventListener('change', update); };
  }, [theme]);
  return resolved;
}
