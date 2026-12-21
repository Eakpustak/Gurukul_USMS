import { Outlet } from '@tanstack/react-router';
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { cn, Dialog, DialogContent, ErrorState, Kbd, useTheme } from '@usms/ui';
import { TWO_STEP_SKIP, useAuth } from '../../lib/auth';
import { useLeaveWhenSignedOut } from './leave';
import { useBootstrap, hasPermission } from '../../lib/bootstrap';
import { rememberColours, rememberLight, themeColours } from '../../lib/school-colours';
import { useLiveUpdates } from '../../lib/stream';
import { ApiError } from '../../lib/api';
import { clientModules } from '../../modules/_registry.gen';
import { adminNav, bottomNav, cardNav, coreNav, moduleNav, navGroups } from './nav';
import { t, useLanguage } from '../../lib/i18n';
import { languageOf } from './LanguagePicker';
import { BillingBanner } from './BillingBanner';
import { PhoneNav } from './PhoneNav';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useShortcuts } from './useShortcuts';
import { PageSkeleton } from './ModuleGate';
import { TwoStepScreen } from './TwoStepSetup';
import { SetPasswordScreen } from './SetPasswordScreen';

/** cmdk and the palette are not needed until someone searches (UX-022). */
const CommandPalette = lazy(() =>
  import('./CommandPalette').then((m) => ({ default: m.CommandPalette })),
);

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
  const [palette, setPalette] = useState(false);
  // Fetched the first time it opens, then kept so it can close with its movement.
  const [paletteUsed, setPaletteUsed] = useState(false);
  useEffect(() => {
    if (palette) setPaletteUsed(true);
  }, [palette]);
  const [help, setHelp] = useState(false);

  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed]);

  const mods = useMemo(() => moduleNav(clientModules, boot.data), [boot.data]);
  const admin = useMemo(() => adminNav(boot.data), [boot.data]);
  const core = useMemo(() => coreNav(boot.data), [boot.data]);
  const groups = useMemo(() => navGroups(mods, admin), [mods, admin]);
  const pages = useMemo(() => [...core, ...groups.flatMap((g) => g.items)], [core, groups]);
  const bar = useMemo(
    () => bottomNav(pages, cardNav(clientModules, boot.data), boot.data),
    [pages, boot.data],
  );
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
          groups={groups}
          collapsed={collapsed}
          onToggleCollapsed={toggleSidebar}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {shownUser ? (
          <TopBar
            key={lang}
            user={shownUser}
            live={live}
            onPalette={openPalette}
            onSignOut={() => void signOut()}
          />
        ) : null}
        <main
          id="main"
          className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-24 pt-6 short:pb-16 sm:px-6 lg:px-8 lg:py-8 print:m-0 print:max-w-none print:p-0"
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

      {shownUser ? (
        <PhoneNav key={`${lang}-bar`} bar={bar} core={core} groups={groups} user={shownUser} />
      ) : null}

      {paletteUsed ? (
        <Suspense fallback={null}>
          <CommandPalette
            open={palette}
            onOpenChange={setPalette}
            pages={pages}
            commands={commands}
            onSignOut={() => void signOut()}
          />
        </Suspense>
      ) : null}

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
