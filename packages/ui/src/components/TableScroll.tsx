import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { cn } from '../lib/cn.js';

/**
 * The box around a table that may be wider than the screen. While it slides, Tab reaches it and
 * the arrow keys move it; while everything fits, it isn't a stop. Named after the table's caption.
 */
export function TableScroll({
  label,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<'div'> & { label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const look = () => {
      const slides = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      const table = el.querySelector('table');
      setName(
        slides
          ? (label ?? table?.caption?.textContent ?? table?.getAttribute('aria-label') ?? 'Table')
          : null,
      );
    };
    const seen = new ResizeObserver(look);
    seen.observe(el);
    // The table grows when rows arrive, the box doesn't.
    for (const child of el.children) seen.observe(child);
    look();
    return () => seen.disconnect();
  }, [label]);
  return (
    <div
      ref={box}
      {...(name ? { role: 'region', 'aria-label': name, tabIndex: 0 } : {})}
      className={cn(
        'overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
