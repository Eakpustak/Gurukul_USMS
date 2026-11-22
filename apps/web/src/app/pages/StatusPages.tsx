import { Link } from '@tanstack/react-router';
import { Compass, Lock, PowerOff } from 'lucide-react';
import { CORE_PERMISSIONS } from '@usms/shared';
import { Button, EmptyState, ErrorState } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useCan } from '../../lib/bootstrap';

export function ModuleOffPage({ name }: { name: string }) {
  const isAdmin = useCan(CORE_PERMISSIONS.moduleManage);
  return (
    <EmptyState
      className="min-h-[60vh]"
      icon={<PowerOff />}
      title={`${name} is switched off`}
      action={
        isAdmin ? (
          <Button asChild variant="primary">
            <Link to="/modules">Turn it on in Modules</Link>
          </Button>
        ) : null
      }
    >
      {isAdmin
        ? 'Everything is kept. Switch it back on and it picks up where it left off.'
        : 'Admins can turn it on in Modules.'}
    </EmptyState>
  );
}

export function NoAccessPage() {
  return (
    <EmptyState className="min-h-[60vh]" icon={<Lock />} title="This area isn't part of your role">
      Ask your school admin if you need access.
    </EmptyState>
  );
}

export function NotFoundPage() {
  return (
    <EmptyState
      className="min-h-[70vh]"
      icon={<Compass />}
      title="This page doesn't exist"
      action={
        <Button asChild variant="outline">
          <Link to="/">Back to dashboard</Link>
        </Button>
      }
    >
      The link may be old, or the page moved.
    </EmptyState>
  );
}

export function RouteErrorPage({ error, reset }: { error: unknown; reset: () => void }) {
  return (
    <ErrorState
      className="min-h-[70vh] justify-center"
      title="Something broke on this page"
      detail={
        error instanceof ApiError
          ? error.message
          : 'Reload to try again. If it keeps happening, tell your admin.'
      }
      requestId={error instanceof ApiError ? error.requestId : undefined}
      onRetry={reset}
    />
  );
}
