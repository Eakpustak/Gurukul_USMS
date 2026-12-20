import { PRIVACY_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { privacyKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 65,
      permission: P.decide,
      queryKey: [...privacyKey, 'requests'],
      load: () => unwrap(api.GET('/api/v1/privacy/requests')),
      rows: (d) => {
        const n = d.data.filter((r) => r.status === 'pending').length;
        return [
          {
            count: n,
            label: n === 1 ? 'privacy request to decide' : 'privacy requests to decide',
            to: '/privacy/requests',
          },
        ];
      },
    }),
  ],
  numbers: [],
};
