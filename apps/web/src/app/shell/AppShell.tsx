import { Outlet } from '@tanstack/react-router';
import { Dialog as RDialog } from 'radix-ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { cn, Dialog, DialogContent, ErrorState, Kbd } from '@usms/ui';
import { useAuth } from '../../lib/auth';
import { useBootstrap, hasPermission } from '../../lib/bootstrap';
import { useLiveUpdates } from '../../lib/stream';
import { ApiError } from '../../lib/api';
import { clientModules } from '../../modules/_registry.gen';
import { adminNav, CORE_NAV, moduleNav } from './nav';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { useShortcuts } from './useShortcuts';
import { PageSkeleton } from './ModuleGate';

const COLLAPSE_KEY = 'usms.sidebar.collapsed';

export function AppShell() {
  const { user, signOut } = useAuth();
  const boot = useBootstrap();
  const live = useLiveUpdates();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed]);

  const mods = useMemo(() => moduleNav(clientModules, boot.data), [boot.data]);
  const admin = useMemo(() => adminNav(boot.data), [boot.data]);
  const pages = useMemo(() => [...CORE_NAV, ...mods, ...admin], [mods, admin]);
  const commands = useMemo(() => {
    const on = new Set(boot.data?.modules.filter((m) => m.enabled).map((m) => m.key));
    return clientModules
      .filter((m) => on.has(m.key))
      .flatMap((m) => m.commands ?? [])
      .filter((c) => !c.permission || hasPermission(boot.data?.permissions, c.permission));
  }, [boot.data]);

  const openPalette = useCallback(() => setPalette((v) => !v), []);
  const openHelp = useCallback(() => setHelp(true), []);
  useShortcuts({ pages, onPalette: openPalette, onHelp: openHelp });

  const schoolName = boot.data?.settings.school.name ?? 'EakPusta Gurukul';
  const shownUser = boot.data?.user ?? user;

  return (
    <div className="flex min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-surface-1 focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 border-r border-border bg-surface-1 transition-[width] duration-200 lg:block',
          collapsed ? 'w-[72px]' : 'w-64',
        )}
      >
        <Sidebar
          schoolName={schoolName}
          core={CORE_NAV}
          modules={mods}
          admin={admin}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((v) => !v)}
        />
      </aside>

      {/* Mobile drawer */}
      <RDialog.Root open={drawer} onOpenChange={setDrawer}>
        <RDialog.Portal>
          <RDialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm lg:hidden" />
          <RDialog.Content className="fixed inset-y-0 left-0 z-50 w-[min(86vw,300px)] border-r border-border bg-surface-1 shadow-card animate-rise lg:hidden">
            <RDialog.Title className="sr-only">Navigation</RDialog.Title>
            <RDialog.Description className="sr-only">Main navigation</RDialog.Description>
            <Sidebar
              schoolName={schoolName}
              core={CORE_NAV}
              modules={mods}
              admin={admin}
              collapsed={false}
              onNavigate={() => setDrawer(false)}
            />
          </RDialog.Content>
        </RDialog.Portal>
      </RDialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        {shownUser ? (
          <TopBar
            user={shownUser}
            live={live}
            onMenu={() => setDrawer(true)}
            onPalette={openPalette}
            onSignOut={() => void signOut()}
          />
        ) : null}
        <main
          id="main"
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {boot.isLoading ? (
            <PageSkeleton />
          ) : boot.error ? (
            <ErrorState
              title="The app couldn't start"
              detail={boot.error.message}
              requestId={boot.error instanceof ApiError ? boot.error.requestId : undefined}
              onRetry={() => void boot.refetch()}
            />
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      <CommandPalette
        open={palette}
        onOpenChange={setPalette}
        pages={pages}
        commands={commands}
        onSignOut={() => void signOut()}
      />

      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent
          title="Keyboard shortcuts"
          description="Work faster without leaving the keyboard."
        >
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-3 text-sm">
            <dt>Search or jump anywhere</dt>
            <dd className="flex gap-1">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </dd>
            {pages
              .filter((p) => p.shortcut)
              .map((p) => (
                <div key={p.to} className="contents">
                  <dt>Go to {p.label}</dt>
                  <dd className="flex gap-1">
                    {p.shortcut!.split(' ').map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            <dt>Show this list</dt>
            <dd>
              <Kbd>?</Kbd>
            </dd>
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
