import { t } from '../../lib/i18n';
import { Bus, Phone } from 'lucide-react';
import { VEHICLE_KIND_LABEL, type ChildRide } from '@usms/shared';
import { Card, ErrorState, Skeleton } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { formatDate } from '../../lib/format';
import { useChildTransport } from './api';

/** Parent home card: the child's bus route, stop and times, vehicle and attendant (transport.md §13 (3)). */
export default function ChildTransportCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildTransport(studentId);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const { now, next } = q.data;
  // Nothing to show for a child who doesn't take the school bus.
  if (!now && !next) return null;

  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <Bus className="size-4" aria-hidden /> <span>{t('School bus')}</span>
      </h2>
      {now ? (
        <Ride r={now} />
      ) : (
        <p className="text-sm">
          {t('{name} starts on the school bus on {date}.', {
            name: firstName,
            date: formatDate(next!.startsOn),
          })}
        </p>
      )}
      {now && next ? (
        <p className="rounded-[var(--radius-input)] border border-border p-3 text-sm">
          {t('From {date}: {route} · {stop} (pickup {pickup}, drop {drop}).', {
            date: formatDate(next.startsOn),
            route: next.routeName,
            stop: next.stopName,
            pickup: next.pickupTime,
            drop: next.dropTime,
          })}
        </p>
      ) : null}
      {!now && next ? <Ride r={next} /> : null}
      {now?.endsOn && !next ? (
        <p className="text-sm text-muted">
          {t('Last day on the bus: {date}.', { date: formatDate(now.endsOn) })}
        </p>
      ) : null}
    </Card>
  );
}

function Ride({ r }: { r: ChildRide }) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="font-semibold">{r.stopName}</p>
        <p className="text-sm text-muted">{r.routeName}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">{t('Pickup')}</dt>
          <dd className="text-lg font-semibold tabular-nums">{r.pickupTime}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('Drop')}</dt>
          <dd className="text-lg font-semibold tabular-nums">{r.dropTime}</dd>
        </div>
      </dl>
      {r.vehicleNumber ? (
        <p className="text-sm">
          {r.vehicleKind ? `${t(VEHICLE_KIND_LABEL[r.vehicleKind])} ` : ''}
          <span className="font-medium tabular-nums">{r.vehicleNumber}</span>
        </p>
      ) : null}
      {r.attendantPhone ? (
        <a
          href={`tel:${r.attendantPhone}`}
          className="flex items-center gap-2 self-start text-sm text-brand-text hover:underline"
        >
          <Phone className="size-4" aria-hidden />
          {r.attendantName
            ? t('{name} (attendant)', { name: r.attendantName })
            : t('Attendant')} · {r.attendantPhone}
        </a>
      ) : null}
    </div>
  );
}
