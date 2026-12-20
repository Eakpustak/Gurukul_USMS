import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/cn.js';

export const inputClass =
  'h-10 touch:h-12 w-full rounded-[var(--radius-input)] border border-border bg-surface-1 px-3 text-sm touch:text-base text-text ' +
  'placeholder:text-muted/70 transition-[border-color,box-shadow] duration-150 ' +
  'hover:border-border-strong focus-visible:outline-none focus-visible:border-brand focus-visible:shadow-focus ' +
  'aria-[invalid=true]:border-danger disabled:opacity-50';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(inputClass, className)} {...props} />
  ),
);
Input.displayName = 'Input';

/**
 * A chooser that looks the same everywhere and still opens the device's own list (the phone's
 * picker on phones). `.select-arrow` draws the arrow in the theme's colour.
 */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select ref={ref} className={cn(inputClass, 'select-arrow pr-9', className)} {...props} />
  ),
);
Select.displayName = 'Select';

/** Longer text: as tall as its `rows`, where `inputClass` alone would squash it to one line. */
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, rows = 3, ...props }, ref) => (
  <textarea
    ref={ref}
    rows={rows}
    className={cn(inputClass, 'h-auto touch:h-auto py-2 leading-relaxed', className)}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: (props: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean;
  }) => ReactNode;
  trailing?: ReactNode;
}

/** Visible label + hint + error placed next to the field (never placeholder-only). */
export function Field({ label, hint, error, children, trailing }: FieldProps) {
  const id = useId();
  const descId = `${id}-desc`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[0.929rem] font-medium text-text">
          {label}
        </label>
        {trailing}
      </div>
      {children({
        id,
        'aria-describedby': hint || error ? descId : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {error ? (
        <p id={descId} className="text-[0.929rem] text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="text-[0.929rem] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
