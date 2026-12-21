import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { authSnapshot } from '../lib/auth';
import { clientModules } from '../modules/_registry.gen';
import { AppShell } from './shell/AppShell';
import { ModuleGate } from './shell/ModuleGate';
import { HomePage } from './pages/HomePage';
import { NotFoundPage, RouteErrorPage } from './pages/StatusPages';

interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFoundPage,
  errorComponent: RouteErrorPage,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (s: Record<string, unknown>): { redirect?: string } =>
    typeof s.redirect === 'string' ? { redirect: s.redirect } : {},
  beforeLoad: async () => {
    await authSnapshot.ready;
    if (authSnapshot.status === 'signed-in') throw redirect({ to: '/' });
  },
  // Its own chunk: signed-in people never need it, and it brings the form schemas (UX-022).
  component: lazyRouteComponent(() => import('./pages/LoginPage'), 'LoginPage'),
});

// Outside the shell and open to everyone: Google Play links here (ADR-030 (9)).
const deleteAccountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/delete-account',
  component: lazyRouteComponent(() => import('./pages/DeleteAccountPage'), 'DeleteAccountPage'),
});

// Public too: the privacy policy Google Play and the app's first screen link to.
const privacyPolicyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy-policy',
  component: lazyRouteComponent(() => import('./pages/PrivacyPolicyPage'), 'PrivacyPolicyPage'),
});

// Public too: the terms of service, beside the privacy policy.
const termsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms',
  component: lazyRouteComponent(() => import('./pages/TermsPage'), 'TermsPage'),
});

// Platform console (ADR-025): its own sign-in and session, outside the school app and its shell.
const platformRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform',
  component: lazyRouteComponent(() => import('../platform/PlatformPage'), 'PlatformPage'),
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ location }) => {
    await authSnapshot.ready;
    if (authSnapshot.status !== 'signed-in') {
      throw redirect({
        to: '/login',
        search: { redirect: location.href === '/' ? undefined : location.href },
      });
    }
  },
  component: AppShell,
});

const dashboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: HomePage,
});
// Admin pages are split out of the shell chunk (DESIGN §12 budget: shell ≤ 180 kB gz).
const modulesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/modules',
  component: lazyRouteComponent(() => import('./pages/ModulesPage'), 'ModulesPage'),
});
const rolesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/roles',
  component: lazyRouteComponent(() => import('./pages/RolesPage'), 'RolesPage'),
});
const auditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/audit',
  component: lazyRouteComponent(() => import('./pages/AuditPage'), 'AuditPage'),
});
const calendarRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/calendar',
  component: lazyRouteComponent(() => import('./pages/CalendarPage'), 'CalendarPage'),
});
const profileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/profile',
  component: lazyRouteComponent(() => import('./pages/ProfilePage'), 'ProfilePage'),
});
const notificationsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/notifications',
  component: lazyRouteComponent(() => import('./pages/NotificationsPage'), 'NotificationsPage'),
});
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: lazyRouteComponent(() => import('./pages/SettingsPage'), 'SettingsPage'),
});
const appPosterRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/app-poster',
  component: lazyRouteComponent(() => import('./pages/AppPosterPage'), 'AppPosterPage'),
});

// Module routes are always registered so deep links resolve; ModuleGate shows "module is off"
// and only downloads the chunk when the module is enabled (MODULES.md §3).
const moduleRoutes = clientModules.flatMap((m) =>
  (m.routes ?? []).map((r) =>
    createRoute({
      getParentRoute: () => appRoute,
      path: r.path,
      component: () => <ModuleGate moduleKey={m.key} route={r} />,
    }),
  ),
);

// Public module pages (no sign-in, no shell): the page checks with its API that it is open.
const publicModuleRoutes = clientModules.flatMap((m) =>
  (m.publicRoutes ?? []).map((r) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: r.path,
      component: lazyRouteComponent(r.component),
    }),
  ),
);

const routeTree = rootRoute.addChildren([
  loginRoute,
  platformRoute,
  deleteAccountRoute,
  privacyPolicyRoute,
  termsRoute,
  ...publicModuleRoutes,
  appRoute.addChildren([
    dashboardRoute,
    modulesRoute,
    rolesRoute,
    auditRoute,
    calendarRoute,
    profileRoute,
    notificationsRoute,
    settingsRoute,
    appPosterRoute,
    ...moduleRoutes,
  ]),
]);

export function makeRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: 'intent',
    scrollRestoration: true,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
