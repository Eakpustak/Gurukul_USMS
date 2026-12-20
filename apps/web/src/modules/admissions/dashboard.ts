import { ADMISSIONS_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, type ModuleDashboard } from '../../app/module-kit';
import { admissionsKey } from './api';

/** Counts for the year the admissions page opens on: the coming one, else the current one. */
async function counts() {
  const { years } = await unwrap(api.GET('/api/v1/admissions/options'));
  const i = years.findIndex((y) => y.isCurrent);
  const year = years[i + 1] ?? years[i] ?? years[0];
  if (!year) return null;
  const list = await unwrap(
    api.GET('/api/v1/admissions/applications', { params: { query: { yearId: year.id } } }),
  );
  return { label: year.label, counts: list.counts };
}

export const dashboard: ModuleDashboard = {
  waiting: [],
  numbers: [
    dashboardNumber({
      id: 'admissions.open',
      order: 30,
      title: 'Applications',
      icon: 'user-plus',
      permission: P.read,
      to: '/admissions',
      queryKey: [...admissionsKey, 'counts'],
      load: counts,
      show: (d) =>
        d && {
          value: d.counts.all,
          hint: `for ${d.label}, ${d.counts.offered} offered a seat`,
        },
    }),
  ],
};
