import { forwardRef, type HTMLAttributes, type MouseEvent } from 'react';
import { cn } from '../lib/cn.js';

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      data-card
      className={cn(
        'rounded-[var(--radius-card)] border border-border bg-surface-1 shadow-card',
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = 'Card';

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex items-start justify-between gap-3 p-5 pb-3', className)} {...props} />
  );
}
export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 className={cn('font-display text-base font-semibold text-text', className)} {...props} />
  );
}
export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 pb-5', className)} {...props} />;
}

/**
 * Bento tile with a mouse-follow radial highlight (DESIGN §5 "Spotlight cards", desktop only).
 * Pure CSS variables — no re-render on mouse move.
 */
export function SpotlightCard({
  className,
  onMouseMove,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  const move = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
    onMouseMove?.(e);
  };
  return (
    <Card
      onMouseMove={move}
      className={cn(
        'group/spot relative overflow-hidden',
        'before:pointer-events-none before:absolute before:inset-0 before:opacity-0 before:transition-opacity before:duration-300',
        'before:bg-[radial-gradient(360px_circle_at_var(--mx)_var(--my),color-mix(in_oklab,var(--text)_5%,transparent),transparent_60%)]',
        'lg:hover:before:opacity-100',
        className,
      )}
      {...props}
    />
  );
}
