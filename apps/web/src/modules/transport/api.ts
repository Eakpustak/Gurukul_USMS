import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../../lib/api';

export const transportKey = ['transport'] as const;

export function useTransport() {
  return useQuery({
    queryKey: [...transportKey, 'overview'],
    queryFn: () => unwrap(api.GET('/api/v1/transport')),
  });
}

type VehicleBody = {
  number: string;
  kind: 'bus' | 'van' | 'other';
  seats: number;
  driverName?: string | null;
  driverPhone?: string | null;
  attendantName?: string | null;
  attendantPhone?: string | null;
  note?: string | null;
};

export function useTransportActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: transportKey });
  return {
    settings: useMutation({
      mutationFn: (body: { fareBasis: 'stop' | 'route' | 'flat'; flatFarePaise?: number | null }) =>
        unwrap(api.PUT('/api/v1/transport/settings', { body })),
      onSuccess: done,
    }),
    fares: useMutation({
      mutationFn: (body: {
        routes: Array<{ routeId: string; farePaise: number | null }>;
        stops: Array<{ stopId: string; farePaise: number | null }>;
      }) => unwrap(api.PUT('/api/v1/transport/fares', { body })),
      onSuccess: done,
    }),
    createVehicle: useMutation({
      mutationFn: (body: VehicleBody) => unwrap(api.POST('/api/v1/transport/vehicles', { body })),
      onSuccess: done,
    }),
    updateVehicle: useMutation({
      mutationFn: ({ id, ...body }: Partial<VehicleBody> & { id: string; active?: boolean }) =>
        unwrap(api.PATCH('/api/v1/transport/vehicles/{id}', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    createRoute: useMutation({
      mutationFn: (body: { name: string; vehicleId?: string | null; note?: string | null }) =>
        unwrap(api.POST('/api/v1/transport/routes', { body })),
      onSuccess: done,
    }),
    updateRoute: useMutation({
      mutationFn: ({
        id,
        ...body
      }: {
        id: string;
        name?: string;
        vehicleId?: string | null;
        note?: string | null;
        active?: boolean;
      }) => unwrap(api.PATCH('/api/v1/transport/routes/{id}', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    stops: useMutation({
      mutationFn: ({
        id,
        stops,
      }: {
        id: string;
        stops: Array<{ id?: string; name: string; pickupTime: string; dropTime: string }>;
      }) =>
        unwrap(
          api.PUT('/api/v1/transport/routes/{id}/stops', {
            params: { path: { id } },
            body: { stops },
          }),
        ),
      onSuccess: done,
    }),
  };
}
