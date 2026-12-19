import { t } from '../../lib/i18n';
import { Download, LibraryBig } from 'lucide-react';
import { useState } from 'react';
import { LIBRARY_CATEGORY_LABEL } from '@usms/shared';
import { Button, Card, ErrorState, Skeleton } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useChildLibrary } from './api';
import { ResourceIcon } from './routes/LibraryPage';

const SHOWN = 5;

/** Parent home card: material published for the child's class and section, and the whole school. */
export default function ChildLibraryCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildLibrary(studentId);
  const [all, setAll] = useState(false);

  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const data = q.data.data;
  const items = all ? data : data.slice(0, SHOWN);

  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <LibraryBig className="size-4" aria-hidden /> {t('Study material')}
      </h2>
      {items.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {items.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <ResourceIcon r={r} />
              <a
                href={r.kind === 'link' ? r.url! : r.file!.viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1"
              >
                <span className="block truncate hover:underline">{r.title}</span>
                <span className="text-xs text-muted">
                  {[t(LIBRARY_CATEGORY_LABEL[r.category]), r.subjectName]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </a>
              {r.file?.downloadUrl ? (
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  aria-label={t('Download {title}', { title: r.title })}
                >
                  <a href={r.file.downloadUrl}>
                    <Download />
                  </a>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {t('No study material for {name}’s class yet.', { name: firstName })}
        </p>
      )}
      {data.length > SHOWN ? (
        <button
          type="button"
          className="self-start text-[0.929rem] text-brand-text hover:underline"
          onClick={() => setAll((x) => !x)}
        >
          {all ? t('Show less') : t('Show all {n}', { n: data.length })}
        </button>
      ) : null}
    </Card>
  );
}
