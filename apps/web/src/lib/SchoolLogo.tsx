import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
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
