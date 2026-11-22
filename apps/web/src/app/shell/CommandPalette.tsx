import { useNavigate } from '@tanstack/react-router';
import { Command } from 'cmdk';
import { LogOut, Moon, Search, Sun } from 'lucide-react';
import { Kbd, useTheme } from '@usms/ui';
import { iconFor } from '../../lib/icons';
import type { NavEntry } from './nav';
import type { ClientCommand } from '../module-kit';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pages: NavEntry[];
  commands: ClientCommand[];
  onSignOut: () => void;
}

/** ⌘K — module-aware: disabled modules' pages and commands simply aren't here. */
export function CommandPalette({ open, onOpenChange, pages, commands, onSignOut }: Props) {
  const navigate = useNavigate();
  const { resolved, setPref } = useTheme();
  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };
  const item =
    'flex h-11 cursor-pointer items-center gap-3 rounded-[var(--radius-input)] px-3 text-sm text-muted aria-disabled:opacity-50 [&_svg]:size-4';

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search or jump to"
      overlayClassName="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[min(92vw,600px)] -translate-x-1/2 overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-surface-1 shadow-card animate-rise"
    >
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-4 text-muted" aria-hidden />
        <Command.Input
          placeholder="Search pages and actions…"
          className="h-14 flex-1 bg-transparent text-[15px] text-text outline-none placeholder:text-muted/70"
        />
        <Kbd>Esc</Kbd>
      </div>
      <Command.List className="max-h-[50vh] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-sm text-muted">
          Nothing matches. Try a page name.
        </Command.Empty>
        <Command.Group heading="Go to">
          {pages.map((p) => {
            const Icon = iconFor(p.icon);
            return (
              <Command.Item
                key={p.to}
                value={`go ${p.label}`}
                onSelect={() => run(() => void navigate({ to: p.to }))}
                className={item}
              >
                <Icon />
                <span className="flex-1 text-text">{p.label}</span>
                {p.shortcut ? <Kbd>{p.shortcut}</Kbd> : null}
              </Command.Item>
            );
          })}
        </Command.Group>
        {commands.length ? (
          <Command.Group heading="Actions">
            {commands.map((c) => (
              <Command.Item
                key={c.id}
                value={c.label}
                onSelect={() => run(() => void navigate({ to: c.to }))}
                className={item}
              >
                <span className="flex-1 text-text">{c.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
        <Command.Group heading="Preferences">
          <Command.Item
            value="switch theme dark light"
            onSelect={() => run(() => setPref(resolved === 'dark' ? 'light' : 'dark'))}
            className={item}
          >
            {resolved === 'dark' ? <Sun /> : <Moon />}
            <span className="flex-1 text-text">
              Switch to {resolved === 'dark' ? 'light' : 'dark'} theme
            </span>
          </Command.Item>
          <Command.Item value="sign out log out" onSelect={() => run(onSignOut)} className={item}>
            <LogOut />
            <span className="flex-1 text-text">Sign out</span>
          </Command.Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
