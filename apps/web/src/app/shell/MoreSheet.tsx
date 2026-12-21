import { Link } from '@tanstack/react-router';
import { ChevronRight, X } from 'lucide-react';
import { Dialog as RDialog } from 'radix-ui';
import type { RefObject } from 'react';
import type { AuthUser } from '@usms/shared';
import { Avatar, Button, cn } from '@usms/ui';
import { t } from '../../lib/i18n';
import { iconFor } from '../../lib/icons';
import { litWhen, type NavEntry, type NavGroup } from './nav';
import { roleLabel } from './roles';

/**
 * Everything behind More on a phone, as a full screen. Loaded apart from the shell so radix
 * Dialog stays off the first page (UX-022); PhoneNav keeps the More button.
 */
export function MoreSheet({
  open,
  onOpenChange,
  trigger,
  core,
  groups,
  user,
  here,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** More, outside this dialog: focus goes back to it on close. */
  trigger: RefObject<HTMLButtonElement | null>;
  core: NavEntry[];
  groups: NavGroup[];
  user: AuthUser;
  here?: string;
}) {
  const close = () => onOpenChange(false);
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-bg pb-[calc(1.5rem+env(safe-area-inset-bottom))] outline-none motion-sheet lg:hidden"
        >
          <div className="sticky top-0 z-10 flex min-h-14 shrink-0 items-center justify-between border-b border-border bg-bg pl-4 pr-2">
            <RDialog.Title className="text-lg font-semibold">{t('Menu')}</RDialog.Title>
            <RDialog.Close asChild>
              <Button variant="ghost" size="icon" className="size-11" aria-label={t('Close')}>
                <X />
              </Button>
            </RDialog.Close>
          </div>
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-4">
            <Link
              to="/profile"
              onClick={close}
              className="flex min-h-16 items-center gap-3 rounded-[var(--radius-card)] border border-border bg-surface-1 px-4 py-3"
            >
              <Avatar name={user.name} className="size-10 text-sm" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-sm text-muted">
                  {user.roles.map((r) => t(roleLabel(r))).join(', ')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
            </Link>
            <Tiles items={core} here={here} onNavigate={close} />
            {groups.map((g) => (
              <section key={g.label} className="flex flex-col gap-2">
                <h2 className="px-1 font-sans text-sm font-medium tracking-normal text-muted">
                  {t(g.label)}
                </h2>
                <Tiles items={g.items} here={here} onNavigate={close} />
              </section>
            ))}
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

function Tiles({
  items,
  here,
  onNavigate,
}: {
  items: NavEntry[];
  here?: string;
  onNavigate: () => void;
}) {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {items.map((i) => {
        const Icon = iconFor(i.icon);
        return (
          <li key={i.to} className="flex">
            <Link
              to={i.to}
              onClick={onNavigate}
              activeOptions={{ exact: i.to === '/' }}
              {...litWhen(i.to === here)}
              className={cn(
                'flex min-h-20 w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card)] border border-border bg-surface-1 px-1.5 py-2.5 text-center text-sm leading-tight',
                'data-[status=active]:border-transparent data-[status=active]:bg-nav-active data-[status=active]:font-medium data-[status=active]:text-nav-active-text',
              )}
            >
              <Icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="max-w-full [overflow-wrap:anywhere]">{t(i.label)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
