import { Popover } from 'radix-ui';
import { LogOut, Menu, Search } from 'lucide-react';
import { AccentPicker, Avatar, Button, Kbd, ThemeSwitch, Tooltip, cn } from '@usms/ui';
import type { AuthUser } from '@usms/shared';
import type { LiveStatus } from '../../lib/stream';

interface Props {
  user: AuthUser;
  live: LiveStatus;
  onMenu: () => void;
  onPalette: () => void;
  onSignOut: () => void;
}

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin',
  principal: 'Principal',
  admin_staff: 'Admin Staff',
  accountant: 'Accountant',
  teacher: 'Teacher',
  class_teacher: 'Class Teacher',
  parent: 'Parent',
  student: 'Student',
};
export const roleLabel = (k: string) => ROLE_LABEL[k] ?? k;

export function TopBar({ user, live, onMenu, onPalette, onSignOut }: Props) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-glass px-4 backdrop-blur-xl sm:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={onMenu}
        aria-label="Open navigation"
      >
        <Menu />
      </Button>

      <button
        type="button"
        onClick={onPalette}
        className="flex h-10 min-w-0 flex-1 items-center gap-3 rounded-full border border-border bg-surface-2/70 px-4 text-sm text-muted transition-colors hover:border-border-strong hover:text-text sm:max-w-md"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Search or jump to…</span>
        <span className="ml-auto hidden items-center gap-1 sm:flex">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <div className="ml-auto flex items-center gap-2">
        <Tooltip
          content={
            live === 'live'
              ? 'Live — changes appear instantly'
              : live === 'connecting'
                ? 'Connecting…'
                : 'Reconnecting — showing saved data'
          }
        >
          <span
            className="hidden items-center gap-2 rounded-full px-2 py-1 text-xs text-muted sm:flex"
            role="status"
          >
            <span
              className={cn(
                'size-2 rounded-full',
                live === 'live'
                  ? 'bg-mint shadow-[0_0_10px_var(--accent-mint)]'
                  : live === 'connecting'
                    ? 'bg-warning'
                    : 'bg-danger',
              )}
              aria-hidden
            />
            {live === 'live' ? 'Live' : live === 'connecting' ? 'Connecting' : 'Offline'}
          </span>
        </Tooltip>

        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="flex h-10 items-center gap-2 rounded-full p-1 pr-1 transition-colors hover:bg-surface-2 sm:pr-3"
              aria-label="Account and appearance"
            >
              <Avatar name={user.name} />
              <span className="hidden text-sm font-medium sm:inline">
                {user.name.split(' ')[0]}
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="z-50 flex w-72 flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-surface-1 p-4 shadow-card animate-rise"
            >
              <div className="flex items-center gap-3">
                <Avatar name={user.name} className="size-10 text-sm" />
                <div className="min-w-0">
                  <p className="truncate font-medium">{user.name}</p>
                  <p className="truncate text-xs text-muted">
                    {user.roles.map(roleLabel).join(', ')}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted">Theme</p>
                <ThemeSwitch />
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted">Accent</p>
                <AccentPicker />
              </div>
              <Button variant="outline" onClick={onSignOut} className="justify-start">
                <LogOut /> Sign out
              </Button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </header>
  );
}
