import { useNavigate } from '@tanstack/react-router';
import { Command, defaultFilter } from 'cmdk';
import { GraduationCap, IdCard, LogOut, Moon, Search, Sun } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, unwrap } from '../../lib/api';
import { Avatar, Kbd, Spinner, useTheme } from '@usms/ui';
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
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    if (!open) setText('');
  }, [open]);
  const people = useQuery({
    queryKey: ['search', q],
    enabled: open && q.length >= 2,
    staleTime: 30_000,
    queryFn: () => unwrap(api.GET('/api/v1/search', { params: { query: { q } } })),
  });
  const hits = q.length >= 2 ? (people.data?.data ?? []) : [];
  // Results arrive after typing: move the highlight to the top person so Enter opens them.
  const [selected, setSelected] = useState('');
  const firstHit = hits[0] ? `person:${hits[0].type}:${hits[0].id}` : '';
  useEffect(() => {
    if (firstHit) setSelected(firstHit);
  }, [firstHit]);
  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };
  const item =
    'flex min-h-10 cursor-pointer items-center gap-3 rounded-[var(--radius-input)] px-3 text-sm text-muted aria-disabled:opacity-50 [&_svg]:size-4';

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search or jump to"
      value={selected}
      onValueChange={setSelected}
      // People were already matched by the server: always keep them, ranked first.
      filter={(value, search, keywords) =>
        value.startsWith('person:') ? 2 : defaultFilter(value, search, keywords)
      }
      overlayClassName="motion-overlay fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[min(92vw,600px)] -translate-x-1/2 overflow-hidden rounded-[var(--radius-dialog)] bg-surface-1 shadow-pop motion-pop"
    >
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-4 text-muted" aria-hidden />
        <Command.Input
          value={text}
          onValueChange={setText}
          placeholder="Search students, staff, pages…"
          className="h-12 flex-1 bg-transparent text-[1.071rem] text-text outline-none placeholder:text-muted/70"
        />
        {people.isFetching ? <Spinner className="size-4 text-muted" /> : null}
        <Kbd>Esc</Kbd>
      </div>
      <Command.List className="max-h-[50vh] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-sm text-muted">
          {people.isFetching ? 'Searching…' : 'Nothing matches. Try a name, admission no. or page.'}
        </Command.Empty>
        {hits.length ? (
          <Command.Group heading="People">
            {hits.map((h) => (
              <Command.Item
                key={`${h.type}:${h.id}`}
                value={`person:${h.type}:${h.id}`}
                onSelect={() => run(() => void navigate({ to: h.path as string }))}
                className={item}
              >
                {h.imageUrl ? (
                  <img src={h.imageUrl} alt="" className="size-6 rounded-full object-cover" />
                ) : (
                  <Avatar name={h.title} className="size-6 text-[0.643rem]" />
                )}
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-text">{h.title}</span>
                  {h.subtitle ? <span className="truncate text-xs">{h.subtitle}</span> : null}
                </span>
                {h.type === 'student' ? (
                  <GraduationCap aria-label="Student" />
                ) : (
                  <IdCard aria-label="Staff" />
                )}
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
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
