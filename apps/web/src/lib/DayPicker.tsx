import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, DateInput } from '@usms/ui';

/** The ISO day `n` days after (or before) `iso`. */
export function shiftDay(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** One day at a time: the day before, the date, the next day, and back to today. */
export function DayPicker({
  value,
  today,
  min,
  max,
  onChange,
}: {
  value: string;
  today: string;
  min?: string;
  max?: string;
  onChange: (iso: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label="Previous day"
        disabled={Boolean(min) && value <= min!}
        onClick={() => onChange(shiftDay(value, -1))}
      >
        <ChevronLeft />
      </Button>
      <DateInput
        aria-label="Day"
        value={value}
        min={min}
        max={max}
        onChange={(iso) => iso && onChange(iso)}
        className="w-auto"
      />
      <Button
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label="Next day"
        disabled={Boolean(max) && value >= max!}
        onClick={() => onChange(shiftDay(value, 1))}
      >
        <ChevronRight />
      </Button>
      {value !== today ? (
        <Button variant="ghost" onClick={() => onChange(today)}>
          Today
        </Button>
      ) : null}
    </div>
  );
}
