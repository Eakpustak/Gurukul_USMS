import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../../lib/api';

export function useThought() {
  return useQuery({
    queryKey: ['demo', 'thought'],
    queryFn: () => unwrap(api.GET('/api/v1/demo/thought')),
    staleTime: 5 * 60_000,
  });
}
