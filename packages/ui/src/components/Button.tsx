import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../lib/cn.js';
import { Spinner } from './Spinner.js';

export const buttonVariants = cva(
  'relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-input)] font-medium ' +
    'transition-[background-color,border-color,box-shadow,transform,color] duration-150 ease-[var(--ease-out)] ' +
    'active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The one loud button on a screen. */
        primary: 'bg-brand text-on-brand hover:bg-brand-hover',
        /** High-contrast neutral (white on dark, black on light). */
        solid: 'bg-text text-bg hover:bg-text/85',
        soft: 'bg-surface-2 text-text hover:bg-surface-3',
        ghost: 'text-muted hover:bg-surface-2 hover:text-text',
        outline:
          'border border-border bg-surface-1 text-text shadow-card hover:border-border-strong hover:bg-surface-2',
        destructive: 'bg-danger text-white hover:brightness-110',
      },
      size: {
        sm: 'h-8 touch:h-11 touch:min-w-11 px-3 text-[0.929rem]',
        md: 'h-9 touch:h-11 px-3.5 text-sm',
        lg: 'h-11 touch:h-12 px-5 text-[1.071rem]',
        icon: 'size-10 touch:size-11',
        'icon-sm': 'size-8 touch:size-11',
      },
    },
    defaultVariants: { variant: 'soft', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Spinners live only inside buttons (DESIGN §5). */
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {/* Slot needs exactly one child, so asChild buttons don't get a spinner. */}
        {asChild ? (
          children
        ) : (
          <>
            {loading ? <Spinner className="size-4" /> : null}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = 'Button';
