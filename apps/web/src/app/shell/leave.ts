import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useAuth } from '../../lib/auth';

/** Signed out, here or in another tab: to the sign-in page. Route guards only run on navigation. */
export function useLeaveWhenSignedOut() {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'signed-out') void router.navigate({ to: '/login', replace: true });
  }, [status, router]);
}
