import { cn } from '../lib/cn.js';

/** Made from the artwork the product owner supplied; the larger icons are in apps/web/public. */
const emblem = new URL('../assets/emblem.png', import.meta.url).href;

/** The EakPustak Gurukul emblem. Round with a clear edge, so it sits on light and dark themes. */
export function Logo({ className, title = 'EakPustak' }: { className?: string; title?: string }) {
  return (
    <img
      src={emblem}
      alt={title}
      width={192}
      height={192}
      className={cn('size-10 shrink-0', className)}
    />
  );
}
