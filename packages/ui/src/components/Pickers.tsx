import { CalendarDays, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react';
import { cn } from '../lib/cn.js';
import { Input, Select } from './Input.js';

type Rest = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'list'>;

/** "2026-12-09" → "09/12/2026" */
export const isoToDmy = (iso: string) => iso.split('-').reverse().join('/');
/** "9/12/2026", "09-12-2026" or "09122026" → "2026-12-09"; null when it isn't a real date. */
export function dmyToIso(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[/.\- ]?(\d{1,2})[/.\- ]?(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * A date typed or picked as dd/mm/yyyy whatever language the browser is in (the native field
 * follows the browser, so an American one shows mm/dd). `value` is ISO or empty.
 */
export function DateInput({
  value,
  onChange,
  min,
  max,
  className,
  disabled,
  ...rest
}: Rest & { value: string; onChange: (iso: string) => void; min?: string; max?: string }) {
  const [text, setText] = useState(value ? isoToDmy(value) : '');
  const [bad, setBad] = useState(false);
  const native = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const problem = bad
    ? 'Type a date like 09/12/2026'
    : value && min && value < min
      ? `Choose ${isoToDmy(min)} or later`
      : value && max && value > max
        ? `Choose ${isoToDmy(max)} or earlier`
        : '';
  // Stops the form from being sent, as the browser's own date field does.
  useEffect(() => field.current?.setCustomValidity(problem), [problem]);
  useEffect(() => {
    // Text that isn't a date emptied the value itself: it stays on screen to be put right.
    if (bad && !value) return;
    setText(value ? isoToDmy(value) : '');
    setBad(false);
    // Only a new value resets the text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  // Width belongs to the box around field and button, the rest to the field.
  const classes = (className ?? '').split(/\s+/).filter(Boolean);
  const isWidth = (c: string) =>
    /^(?:[a-z]+:)*(?:(?:min-|max-)?w-|flex-|grow|shrink|col-span)/.test(c);
  const wide = classes.filter(isWidth);
  const look = classes.filter((c) => !isWidth(c));
  const commit = (s: string) => {
    if (!s.trim()) {
      setBad(false);
      return onChange('');
    }
    const iso = dmyToIso(s);
    setBad(!iso);
    if (!iso && value) onChange('');
    if (iso) {
      setText(isoToDmy(iso));
      onChange(iso);
    }
  };
  return (
    <span className={cn('relative block', wide.join(' '))}>
      <Input
        {...rest}
        ref={field}
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        disabled={disabled}
        aria-invalid={!!problem || rest['aria-invalid'] || undefined}
        title={problem || rest.title}
        className={cn('pr-9 tabular-nums', look.join(' '))}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          // A full date counts at once, so saving straight after typing works.
          if (/\d{4}$/.test(e.target.value) && dmyToIso(e.target.value)) commit(e.target.value);
          else if (!e.target.value) commit('');
        }}
        onBlur={(e) => commit(e.target.value)}
      />
      <input
        ref={native}
        type="date"
        tabIndex={-1}
        aria-hidden
        // On touch screens it lies over the whole field: a tap opens the phone's own calendar.
        className="pointer-events-none absolute bottom-0 right-0 size-8 opacity-0 touch:pointer-events-auto touch:z-1 touch:size-full"
        disabled={disabled}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        aria-label="Open the calendar"
        disabled={disabled}
        onClick={() => native.current?.showPicker()}
        className="absolute inset-y-0 right-0 grid w-9 touch:w-11 place-items-center rounded-[var(--radius-input)] text-muted hover:text-text focus-visible:outline-none focus-visible:shadow-focus disabled:opacity-50"
      >
        <CalendarDays className="size-4" aria-hidden />
      </button>
    </span>
  );
}

/** "14:05" → "2:05 pm" */
export function time12(hm: string) {
  const [h, m] = hm.split(':').map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
/** Every quarter of an hour from 6:00 am to 8:00 pm. */
const SLOTS = Array.from({ length: 57 }, (_, i) => {
  const min = 360 + i * 15;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
});

/** A time from a list of quarter hours, or any other time typed. `value` is HH:MM or empty. */
export function TimeSelect({
  value,
  onChange,
  className,
  disabled,
  'aria-label': label,
  'aria-invalid': invalid,
}: {
  value: string;
  onChange: (hm: string) => void;
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
}) {
  const [other, setOther] = useState(false);
  const shared = { disabled, 'aria-label': label, 'aria-invalid': invalid };
  if (other)
    return (
      <Input
        {...shared}
        type="time"
        autoFocus
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setOther(false)}
      />
    );
  return (
    <Select
      {...shared}
      className={className}
      value={value}
      onChange={(e) => (e.target.value === 'other' ? setOther(true) : onChange(e.target.value))}
    >
      <option value="">Not set</option>
      {value && !SLOTS.includes(value) ? <option value={value}>{time12(value)}</option> : null}
      {SLOTS.map((s) => (
        <option key={s} value={s}>
          {time12(s)}
        </option>
      ))}
      <option value="other">Another time…</option>
    </Select>
  );
}

/** Choose from a searchable list, or type something that isn't in it. */
export function SuggestInput({
  value,
  onChange,
  options,
  className,
  ...rest
}: Rest & { value: string; onChange: (v: string) => void; options: readonly string[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [at, setAt] = useState(-1);
  const q = value.trim().toLowerCase();
  // Until something is typed the whole list shows, also when a value is already chosen.
  const shown = typed && q ? options.filter((o) => o.toLowerCase().includes(q)) : [...options];
  const exact = options.some((o) => o.toLowerCase() === q);
  const show = () => {
    setOpen(true);
    setTyped(false);
    setAt(-1);
  };
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  return (
    <span className="relative block">
      <Input
        {...rest}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
        className={cn('pr-9', className)}
        value={value}
        onClick={() => !open && show()}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
          setAt(-1);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) return show();
            const n = shown.length;
            if (n) setAt((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i <= 0 ? n : i) - 1));
          } else if (e.key === 'Enter' && open && shown[at]) {
            e.preventDefault();
            pick(shown[at]);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        aria-hidden
      />
      {open ? (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Suggestions"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-1 text-sm shadow-pop"
        >
          {shown.map((o, i) => (
            <li
              key={o}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o === value}
              // Before the field loses focus, which closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              className={cn(
                'cursor-pointer rounded-[6px] px-2.5 py-1.5 hover:bg-surface-2',
                i === at && 'bg-surface-2',
                o === value && 'font-medium',
              )}
            >
              {o}
            </li>
          ))}
          {q && !exact ? (
            <li className="px-2.5 py-1.5 text-muted">“{value.trim()}” will be used as typed</li>
          ) : null}
        </ul>
      ) : null}
    </span>
  );
}
