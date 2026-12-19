import { Link, Outlet } from '@tanstack/react-router';
import { Menu } from 'lucide-react';
import { Dialog as RDialog } from 'radix-ui';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { cn, Dialog, DialogContent, ErrorState, Kbd, useTheme } from '@usms/ui';
import { TWO_STEP_SKIP, useAuth } from '../../lib/auth';
import { useLeaveWhenSignedOut } from './leave';
import { useBootstrap, hasPermission } from '../../lib/bootstrap';
import { iconFor } from '../../lib/icons';
import { rememberColours, rememberLight, themeColours } from '../../lib/school-colours';
import { useLiveUpdates } from '../../lib/stream';
import { ApiError } from '../../lib/api';
import { clientModules } from '../../modules/_registry.gen';
import { adminNav, coreNav, moduleNav, type NavEntry } from './nav';
import { t, useLanguage } from '../../lib/i18n';
import { languageOf } from './LanguagePicker';
import { BillingBanner } from './BillingBanner';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { useShortcuts } from './useShortcuts';
import { PageSkeleton } from './ModuleGate';
import { TwoStepScreen } from './TwoStepSetup';
import { SetPasswordScreen } from './SetPasswordScreen';

const COLLAPSE_KEY = 'usms.sidebar.collapsed';

export function AppShell() {
  const { user, signOut } = useAuth();
  useLeaveWhenSignedOut();
  const boot = useBootstrap();
  const live = useLiveUpdates();
  const lang = useLanguage(languageOf(boot.data));
  const { setColours, setLight } = useTheme();
  const colours = boot.data?.settings.colours;
  useEffect(() => {
    if (colours === undefined) return;
    setColours(themeColours(colours));
    rememberColours(colours);
  }, [colours, setColours]);
  const lightShade = boot.data?.settings.lightShade;
  useEffect(() => {
    if (!lightShade) return;
    setLight(lightShade);
    rememberLight(lightShade);
  }, [lightShade, setLight]);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed]);

  const mods = useMemo(() => moduleNav(clientModules, boot.data), [boot.data]);
  const admin = useMemo(() => adminNav(boot.data), [boot.data]);
  const core = useMemo(() => coreNav(boot.data), [boot.data]);
  const pages = useMemo(() => [...core, ...mods, ...admin], [core, mods, admin]);
  const commands = useMemo(() => {
    const on = new Set(boot.data?.modules.filter((m) => m.enabled).map((m) => m.key));
    return clientModules
      .filter((m) => on.has(m.key))
      .flatMap((m) => m.commands ?? [])
      .filter((c) => !c.permission || hasPermission(boot.data?.permissions, c.permission));
  }, [boot.data]);

  const openPalette = useCallback(() => setPalette((v) => !v), []);
  const openHelp = useCallback(() => setHelp(true), []);
  const toggleSidebar = useCallback(() => setCollapsed((v) => !v), []);
  useShortcuts({ pages, onPalette: openPalette, onHelp: openHelp, onToggleSidebar: toggleSidebar });

  const schoolName = boot.data?.settings.school.name ?? 'EakPustak Gurukul';
  const shownUser = boot.data?.user ?? user;

  // Kept in state, not read from the user, so a refetch can't close it over unsaved codes.
  const [askTwoStep, setAskTwoStep] = useState<string | null>(null);
  const dueAt = shownUser?.mustChangePassword ? null : (shownUser?.twoStep.dueAt ?? null);
  useEffect(() => {
    if (dueAt && sessionStorage.getItem(TWO_STEP_SKIP) !== 'yes') setAskTwoStep(dueAt);
  }, [dueAt]);
  const skipTwoStep = useCallback(() => {
    sessionStorage.setItem(TWO_STEP_SKIP, 'yes');
    setAskTwoStep(null);
  }, []);

  if (shownUser?.mustChangePassword) {
    return <SetPasswordScreen name={shownUser.name} onSignOut={() => void signOut()} />;
  }

  if (shownUser && askTwoStep) {
    return (
      <TwoStepScreen
        dueAt={askTwoStep}
        onDone={() => setAskTwoStep(null)}
        onSkip={skipTwoStep}
        onSignOut={() => void signOut()}
      />
    );
  }

  return (
    <div className="flex min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-surface-1 focus:px-4 focus:py-2"
      >
        {t('Skip to content')}
      </a>
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 border-r border-border bg-surface-1 transition-[width] duration-200 lg:block print:hidden',
          collapsed ? 'w-[60px]' : 'w-60',
        )}
      >
        <Sidebar
          schoolName={schoolName}
          core={core}
          modules={mods}
          admin={admin}
          collapsed={collapsed}
          onToggleCollapsed={toggleSidebar}
        />
      </aside>

      {/* Mobile drawer */}
      <RDialog.Root open={drawer} onOpenChange={setDrawer}>
        <RDialog.Portal>
          <RDialog.Overlay className="fixed inset-0 z-50 bg-black/60 lg:hidden" />
          <RDialog.Content className="fixed inset-y-0 left-0 z-50 w-[min(86vw,288px)] border-r border-border bg-surface-1 shadow-pop animate-rise lg:hidden">
            <RDialog.Title className="sr-only">Navigation</RDialog.Title>
            <RDialog.Description className="sr-only">Main navigation</RDialog.Description>
            <Sidebar
              schoolName={schoolName}
              core={core}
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
            key={lang}
            user={shownUser}
            live={live}
            onMenu={() => setDrawer(true)}
            onPalette={openPalette}
            onSignOut={() => void signOut()}
          />
        ) : null}
        <main
          id="main"
          className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:py-8 print:m-0 print:max-w-none print:p-0"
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
            <>
              <BillingBanner />
              <Fragment key={lang}>
                <Outlet />
              </Fragment>
            </>
          )}
        </main>
      </div>

      <BottomNav items={pages.slice(0, 4)} onMore={() => setDrawer(true)} />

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
            <dt>Collapse or expand the sidebar</dt>
            <dd className="flex gap-1">
              <Kbd>⌘</Kbd>
              <Kbd>B</Kbd>
            </dd>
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

/** Phone navigation: the first four pages as tabs, the rest behind "More" (DESIGN §4). */
function BottomNav({ items, onMore }: { items: NavEntry[]; onMore: () => void }) {
  const tab =
    'flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[0.786rem] text-muted transition-colors data-[status=active]:text-nav-active-text';
  return (
    <nav
      aria-label="Quick"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-glass pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden print:hidden"
    >
      {items.map((p) => {
        const Icon = iconFor(p.icon);
        return (
          <Link key={p.to} to={p.to} activeOptions={{ exact: p.to === '/' }} className={tab}>
            <Icon className="size-5" strokeWidth={1.75} aria-hidden />
            <span className="max-w-full truncate px-1">{t(p.label)}</span>
          </Link>
        );
      })}
      <button type="button" onClick={onMore} className={tab}>
        <Menu className="size-5" strokeWidth={1.75} aria-hidden />
        {t('More')}
      </button>
    </nav>
  );
}
