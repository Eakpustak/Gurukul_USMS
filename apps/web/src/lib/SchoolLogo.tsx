import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { cn } from '@usms/ui';
import { api, unwrap } from './api';
import { useBootstrap } from './bootstrap';

export const schoolLogoKey = ['settings', 'logo'] as const;
/** The link works for 5 minutes, so a page opened later asks for a new one. */
export function useSchoolLogo() {
  return useQuery({
    queryKey: schoolLogoKey,
    queryFn: () => unwrap(api.GET('/api/v1/settings/logo')),
    staleTime: 4 * 60_000,
  });
}

/** The school's logo on a document. Nothing when the school has none or it can't load. */
export function SchoolLogo({ className }: { className?: string }) {
  const url = useSchoolLogo().data?.url;
  const [broken, setBroken] = useState<string | null>(null);
  if (!url || broken === url) return null;
  return (
    <img
      src={url}
      alt=""
      onError={() => setBroken(url)}
      className={cn('size-16 shrink-0 object-contain print:[print-color-adjust:exact]', className)}
    />
  );
}

/**
 * Top of a formal paper (issue #59): the logo on the left, the school's details in the middle of
 * the page. An empty space as wide as the logo keeps them there.
 */
export function Letterhead({
  logo = 'size-16',
  className,
  children,
}: {
  logo?: string;
  className?: string;
  children: ReactNode;
}) {
  const has = !!useSchoolLogo().data?.url;
  return (
    <header className={cn('flex items-center gap-4 pb-4', className)}>
      <SchoolLogo className={logo} />
      <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5 text-center">
        {children}
      </div>
      {has ? (
        <div aria-hidden className={cn('hidden shrink-0 sm:block print:block', logo)} />
      ) : null}
    </header>
  );
}

/** Logo and school name above a page that is printed straight from the app. Paper only. */
export function PrintLetterhead() {
  const school = useBootstrap().data?.settings.school.name;
  return (
    <div className="hidden items-center gap-3 border-b border-border pb-3 print:flex">
      <SchoolLogo className="size-12" />
      <p className="text-lg font-semibold">{school}</p>
    </div>
  );
}
