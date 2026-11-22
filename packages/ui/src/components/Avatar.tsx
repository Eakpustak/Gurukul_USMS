import { cn } from '../lib/cn.js';

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** Default avatar = initials on a neutral disc (DESIGN §5). */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full border border-border bg-surface-3 text-xs font-medium text-text',
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
