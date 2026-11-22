import { Switch as RSwitch } from 'radix-ui';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { cn } from '../lib/cn.js';

/** 44px hit area around a compact track (a11y tap target). */
export const Switch = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<typeof RSwitch.Root>>(
  ({ className, ...props }, ref) => (
    <RSwitch.Root
      ref={ref}
      className={cn(
        'group relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-border bg-surface-3 hover:border-border-strong',
        'transition-colors duration-200 data-[state=checked]:border-transparent data-[state=checked]:bg-brand',
        'before:absolute before:-inset-2.5 before:content-[""]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <RSwitch.Thumb
        className={cn(
          'pointer-events-none block size-[18px] translate-x-[2px] rounded-full bg-text shadow-sm',
          'transition-transform duration-200 ease-[var(--ease-out)]',
          'data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-on-brand',
        )}
      />
    </RSwitch.Root>
  ),
);
Switch.displayName = 'Switch';
