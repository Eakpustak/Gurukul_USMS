import { Navigate } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { useAuth } from '../../lib/auth';
import { PageSkeleton } from '../shell/ModuleGate';
import { isPortal } from '../shell/nav';

/** Its own chunk: parents and anyone opening another page never load it (UX-022). */
const StaffDashboard = lazy(() =>
  import('./DashboardPage').then((m) => ({ default: m.StaffDashboard })),
);

/** `/`: parents (portal roles only) land on their family home, staff on the dashboard. */
export function HomePage() {
  const { user } = useAuth();
  if (isPortal(user?.roles)) return <Navigate to={'/family' as string} replace />;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StaffDashboard />
    </Suspense>
  );
}
