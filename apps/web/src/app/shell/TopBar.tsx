import { Popover } from 'radix-ui';
import { LogOut, Moon, Search, Sun, UserRound } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Avatar, Button, Kbd, Logo, ThemePicker, Tooltip, cn, useTheme } from '@usms/ui';
import { t } from '../../lib/i18n';
import { NotificationCenter } from './NotificationCenter';
import type { AuthUser } from '@usms/shared';
import type { LiveStatus } from '../../lib/stream';
import { roleLabel } from './roles';

interface Props {
  user: AuthUser;
  live: LiveStatus;
  onPalette: () => void;
  onSignOut: () => void;
}

export function TopBar({ user, live, onPalette, onSignOut }: Props) {
  const { resolved, setPref } = useTheme();
  const liveText =
    live === 'live'
      ? 'Live — changes appear instantly'
      : live === 'connecting'
        ? 'Connecting…'
        : 'Reconnecting — showing saved data';

  return (
    <header className="sticky top-0 z-30 flex h-14 short:static print:hidden items-center gap-2 border-b border-border bg-glass px-3 backdrop-blur-md sm:gap-3 sm:px-6">
      <Link
        to="/"
        aria-label={t('Home')}
        className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-input)] focus-visible:outline-none focus-visible:shadow-focus lg:hidden"
      >
        <Logo className="size-8" />
      </Link>

      <button
        type="button"
        onClick={onPalette}
        className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-input)] border border-border bg-surface-1 px-3 text-sm text-muted transition-colors hover:border-border-strong hover:text-text sm:max-w-sm"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{t('Search or jump to…')}</span>
        <span className="ml-auto hidden items-center gap-1 sm:flex">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <div className="ml-auto flex items-center gap-1">
        <Tooltip content={liveText}>
          <span
            className="mr-1 hidden items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted sm:flex"
            role="status"
          >
            <span
              className={cn(
                'size-1.5 rounded-full',
                live === 'live' ? 'bg-success' : live === 'connecting' ? 'bg-warning' : 'bg-danger',
              )}
              aria-hidden
            />
            {live === 'live' ? 'Live' : live === 'connecting' ? 'Connecting' : 'Offline'}
          </span>
        </Tooltip>

        <Tooltip content={resolved === 'dark' ? 'Light theme' : 'Dark theme'}>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setPref(resolved === 'dark' ? 'light' : 'dark')}
            aria-label={
              resolved === 'dark' ? t('Switch to light theme') : t('Switch to dark theme')
            }
          >
            {resolved === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>

        <NotificationCenter />

        {/* Phones open the page itself; a wide screen has room for the short menu. */}
        <Link
          to="/profile"
          className="grid size-11 place-items-center rounded-full focus-visible:outline-none focus-visible:shadow-focus lg:hidden"
        >
          <span className="sr-only">{t('Account')}</span>
          <Avatar name={user.name} />
        </Link>
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              id="account-menu"
              type="button"
              className="ml-1 hidden size-9 place-items-center rounded-full transition-opacity hover:opacity-80 lg:grid"
            >
              <span className="sr-only">{t('Account')}</span>
              <Avatar name={user.name} />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="z-50 flex w-72 flex-col rounded-[var(--radius-card)] bg-surface-1 p-1 text-sm shadow-pop motion-pop"
            >
              <div className="flex flex-col px-3 py-2.5">
                <p className="truncate font-medium">{user.name}</p>
                <p className="truncate text-xs text-muted">
                  {user.roles.map(roleLabel).join(', ')}
                </p>
              </div>
              <div className="my-1 h-px bg-border" />
              <div className="flex flex-col gap-2 px-3 py-1.5">
                <span className="text-muted">{t('Theme')}</span>
                <ThemePicker label={t('Theme')} text={t} />
              </div>
              <div className="my-1 h-px bg-border" />
              <Popover.Close asChild>
                <Link
                  to="/profile"
                  className="flex h-9 items-center gap-2 rounded-[var(--radius-input)] px-3 text-muted hover:bg-surface-2 hover:text-text"
                >
                  <UserRound className="size-4" /> {t('Your profile')}
                </Link>
              </Popover.Close>
              <button
                type="button"
                onClick={onSignOut}
                className="flex h-9 items-center gap-2 rounded-[var(--radius-input)] px-3 text-muted hover:bg-surface-2 hover:text-text"
              >
                <LogOut className="size-4" /> {t('Sign out')}
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </header>
  );
}
