import { useCallback, useEffect, useState } from 'react';

/**
 * Makes a scroll box end at the bottom of the window (desktop only), so the page itself never scrolls:
 * only the grid inside scrolls. `below` = space to keep under the box (footer line, padding).
 */
export function useFitHeight(below = 16, on = true) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [h, setH] = useState<number | undefined>(undefined);
  const ref = useCallback((n: HTMLElement | null) => setEl(n), []);
  useEffect(() => {
    if (!el || !on) { setH(undefined); return; }
    let raf = 0;
    const place = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (window.innerWidth < 1024) return setH(undefined); // phones / tablets: normal page scroll
        const top = el.getBoundingClientRect().top + window.scrollY;
        setH(Math.max(260, Math.floor(window.innerHeight - top - below)));
      });
    };
    place();
    window.addEventListener('resize', place);
    // Things above the box can change height (filters wrap, a bar appears): place again.
    const ro = new ResizeObserver(place);
    if (el.parentElement) ro.observe(el.parentElement);
    let p: HTMLElement | null = el.parentElement;
    for (let i = 0; p && i < 4; i++, p = p.parentElement) for (const c of Array.from(p.children)) if (c !== el && !c.contains(el)) ro.observe(c);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); ro.disconnect(); };
  }, [el, on, below]);
  return { ref, style: h ? { maxHeight: h } : undefined };
}
