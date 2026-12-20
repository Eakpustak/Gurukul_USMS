import { HEALTH_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { healthKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 15,
      permission: P.suggestionReview,
      queryKey: [...healthKey, 'suggestions'],
      load: () => unwrap(api.GET('/api/v1/health/suggestions')),
      rows: (d) => [
        {
          count: d.pending.length,
          label:
            d.pending.length === 1 ? 'health change from a parent' : 'health changes from parents',
          to: '/student-health/suggestions',
        },
      ],
    }),
  ],
  numbers: [],
};
