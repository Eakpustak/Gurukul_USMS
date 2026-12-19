import { Popover } from 'radix-ui';
import { KeyRound, LogOut, Menu, Moon, Search, ShieldCheck, Sun, UserX } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import {
  Avatar,
  Button,
  Dialog,
  DialogContent,
  Kbd,
  ThemePicker,
  Tooltip,
  cn,
  useTheme,
} from '@usms/ui';
import { t } from '../../lib/i18n';
import { TwoStepPanel } from './TwoStepSetup';
import { PasswordForm } from './PasswordForm';
import { NotificationCenter } from './NotificationCenter';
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
  const { resolved, setPref } = useTheme();
  const [pwOpen, setPwOpen] = useState(false);
  const [twoStepOpen, setTwoStepOpen] = useState(false);
  const isStaff = user.roles.some((r) => r !== 'parent' && r !== 'student');
  const liveText =
    live === 'live'
      ? 'Live — changes appear instantly'
      : live === 'connecting'
        ? 'Connecting…'
        : 'Reconnecting — showing saved data';

  return (
    <header className="sticky top-0 z-30 flex h-14 print:hidden items-center gap-2 border-b border-border bg-glass px-3 backdrop-blur-md sm:gap-3 sm:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={onMenu}
        aria-label={t('Open navigation')}
      >
        <Menu />
      </Button>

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

        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="ml-1 grid size-9 place-items-center rounded-full transition-opacity hover:opacity-80"
              aria-label={t('Account')}
            >
              <Avatar name={user.name} />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="z-50 flex w-72 flex-col rounded-[var(--radius-card)] bg-surface-1 p-1 text-sm shadow-pop animate-rise"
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
              <button
                type="button"
                onClick={() => setPwOpen(true)}
                className="flex h-9 items-center gap-2 rounded-[var(--radius-input)] px-3 text-muted hover:bg-surface-2 hover:text-text"
              >
                <KeyRound className="size-4" /> {t('Change password')}
              </button>
              {isStaff ? (
                <button
                  type="button"
                  onClick={() => setTwoStepOpen(true)}
                  className="flex h-9 items-center gap-2 rounded-[var(--radius-input)] px-3 text-muted hover:bg-surface-2 hover:text-text"
                >
                  <ShieldCheck className="size-4" /> Two-step sign-in
                </button>
              ) : (
                <Link
                  to="/delete-account"
                  className="flex h-9 items-center gap-2 rounded-[var(--radius-input)] px-3 text-muted hover:bg-surface-2 hover:text-text"
                >
                  <UserX className="size-4" /> {t('Delete account')}
                </Link>
              )}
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
        <Dialog open={twoStepOpen} onOpenChange={setTwoStepOpen}>
          <DialogContent
            title="Two-step sign-in"
            description="A code from your phone as well as your password, so a stolen password isn’t enough."
          >
            <TwoStepPanel onClose={() => setTwoStepOpen(false)} />
          </DialogContent>
        </Dialog>
        <Dialog open={pwOpen} onOpenChange={setPwOpen}>
          <DialogContent
            title={t('Change password')}
            description="Your other devices will be signed out."
          >
            <PasswordForm onDone={() => setPwOpen(false)} onCancel={() => setPwOpen(false)} />
          </DialogContent>
        </Dialog>
      </div>
    </header>
  );
}
