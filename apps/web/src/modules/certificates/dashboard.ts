import { CERTIFICATES_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { certificatesKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 50,
      permission: P.approve,
      queryKey: [...certificatesKey, 'waiting'],
      load: () =>
        unwrap(api.GET('/api/v1/certificates', { params: { query: { status: 'requested' } } })),
      rows: (d) => [
        {
          count: d.counts.requested,
          label: d.counts.requested === 1 ? 'certificate to approve' : 'certificates to approve',
          to: '/certificates',
        },
      ],
    }),
  ],
  numbers: [],
};
