import { useRef, useState, type ReactNode } from 'react';
import { Button } from './Button.js';

/** Rows are cards on a phone (`table-cards`), several times as tall. */
const firstPart = () =>
  typeof matchMedia === 'function' && matchMedia('(max-width: 639px)').matches ? 10 : 25;

/**
 * A long list, a part at a time: draw `rows`, and put `more` under them. Totals, CSV files and
 * "choose all" keep using the whole list. Nothing is shown for a list that fits.
 */
export function useShowMore<T>(all: readonly T[]): { rows: T[]; more: ReactNode } {
  const [step] = useState(firstPart);
  const [limit, setLimit] = useState(step);
  const count = useRef<HTMLParagraphElement>(null);
  const shown = Math.min(limit, all.length);
  return {
    rows: all.slice(0, shown),
    more:
      all.length > step ? (
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-border p-3 print:hidden">
          <p ref={count} tabIndex={-1} role="status" className="text-sm text-muted outline-none">
            {shown} of {all.length} shown
          </p>
          {shown < all.length ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // The button goes with the last part, so the focus moves to the count.
                if (shown + step >= all.length) count.current?.focus();
                setLimit(shown + step);
              }}
            >
              Show {Math.min(step, all.length - shown)} more
            </Button>
          ) : null}
        </div>
      ) : null,
  };
}
