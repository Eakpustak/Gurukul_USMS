import { useEffect, useRef, useState } from 'react';

const MS = 600;

const still = () =>
  typeof window === 'undefined' ||
  !window.matchMedia ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A number that counts up once when it first shows (DESIGN §9): 600 ms, easing out. Later
 * changes, and people who asked for less motion, get the new number at once. Screen readers
 * only ever hear the real number.
 */
export function CountUp({
  value,
  format = String,
  step = 1,
  className,
}: {
  value: number;
  /** Gets whole numbers while counting, e.g. `formatPaise`. */
  format?: (n: number) => string;
  /** Counts in these jumps: 100 for paise, so only whole rupees flick by. */
  step?: number;
  className?: string;
}) {
  // null: not counting, show the value itself.
  const [shown, setShown] = useState<number | null>(() => (value && !still() ? 0 : null));
  const target = useRef(value);

  useEffect(() => {
    if (shown === null) return;
    let frame = 0;
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const p = (now - start) / MS;
      if (p >= 1) return setShown(null);
      setShown(Math.round((target.current * (1 - (1 - p) ** 3)) / step) * step);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // Once per mount: counting again on every refresh would be noise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <span className={className}>
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden className="inline-grid tabular">
        {/* The final number holds the width, so nothing beside it moves. */}
        <span className="invisible col-start-1 row-start-1">{format(value)}</span>
        <span className="col-start-1 row-start-1">{format(shown ?? value)}</span>
      </span>
    </span>
  );
}
