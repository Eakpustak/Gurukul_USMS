import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  HostelBlockInput,
  HostelOutingCreate,
  HostelRollCallSave,
  HostelRoomInput,
  HostelRoomPatch,
  HostelStayCreate,
  HostelStayEnd,
  HostelStayMove,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const hostelKey = ['hostel'] as const;

export function useHostelSetup() {
  return useQuery({
    queryKey: [...hostelKey, 'setup'],
    queryFn: () => unwrap(api.GET('/api/v1/hostel/setup')),
  });
}

export function useStudentSearch(q: string) {
  return useQuery({
    queryKey: ['students', 'search', q],
    enabled: q.length >= 2,
    queryFn: () => unwrap(api.GET('/api/v1/students', { params: { query: { q, pageSize: 8 } } })),
  });
}

export function useStays(view: 'now' | 'all') {
  return useQuery({
    queryKey: [...hostelKey, 'stays', view],
    queryFn: () => unwrap(api.GET('/api/v1/hostel/stays', { params: { query: { view } } })),
  });
}

export function useRollCall(blockId: string | null, date: string) {
  return useQuery({
    queryKey: [...hostelKey, 'roll-call', blockId, date],
    enabled: !!blockId,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/hostel/roll-call', { params: { query: { blockId: blockId!, date } } }),
      ),
  });
}

export function useOutings(view: 'waiting' | 'today' | 'out' | 'all') {
  return useQuery({
    queryKey: [...hostelKey, 'outings', view],
    queryFn: () => unwrap(api.GET('/api/v1/hostel/outings', { params: { query: { view } } })),
  });
}

export function useChildHostel(studentId: string) {
  return useQuery({
    queryKey: [...hostelKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/hostel/children/{studentId}', { params: { path: { studentId } } })),
  });
}

/** A hostel change: refresh all hostel data after it. */
function useM<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: hostelKey }),
  });
}

export function useHostelActions() {
  return {
    addRoomType: useM((name: string) =>
      unwrap(api.POST('/api/v1/hostel/room-types', { body: { name } })),
    ),
    setFee: useM(({ id, monthlyFeePaise }: { id: string; monthlyFeePaise: number | null }) =>
      unwrap(
        api.PUT('/api/v1/hostel/room-types/{id}/fee', {
          params: { path: { id } },
          body: { monthlyFeePaise },
        }),
      ),
    ),
    addBlock: useM((body: HostelBlockInput) => unwrap(api.POST('/api/v1/hostel/blocks', { body }))),
    addRoom: useM((body: HostelRoomInput) => unwrap(api.POST('/api/v1/hostel/rooms', { body }))),
    updateRoom: useM(({ id, body }: { id: string; body: HostelRoomPatch }) =>
      unwrap(api.PUT('/api/v1/hostel/rooms/{id}', { params: { path: { id } }, body })),
    ),
    addBed: useM((id: string) =>
      unwrap(api.POST('/api/v1/hostel/rooms/{id}/beds', { params: { path: { id } } })),
    ),
    setBed: useM(({ id, active }: { id: string; active: boolean }) =>
      unwrap(api.PUT('/api/v1/hostel/beds/{id}', { params: { path: { id } }, body: { active } })),
    ),
    allot: useM((body: HostelStayCreate) => unwrap(api.POST('/api/v1/hostel/stays', { body }))),
    move: useM(({ id, body }: { id: string; body: HostelStayMove }) =>
      unwrap(api.POST('/api/v1/hostel/stays/{id}/move', { params: { path: { id } }, body })),
    ),
    end: useM(({ id, body }: { id: string; body: HostelStayEnd }) =>
      unwrap(api.POST('/api/v1/hostel/stays/{id}/end', { params: { path: { id } }, body })),
    ),
    saveRollCall: useM((body: HostelRollCallSave) =>
      unwrap(api.PUT('/api/v1/hostel/roll-call', { body })),
    ),
    askOuting: useM((body: HostelOutingCreate) =>
      unwrap(api.POST('/api/v1/hostel/outings', { body })),
    ),
    decide: useM(
      ({
        id,
        decision,
        note,
      }: {
        id: string;
        decision: 'approve' | 'reject';
        note?: string | null;
      }) =>
        unwrap(
          api.POST('/api/v1/hostel/outings/{id}/decide', {
            params: { path: { id } },
            body: { decision, note },
          }),
        ),
    ),
    cancel: useM((id: string) =>
      unwrap(api.POST('/api/v1/hostel/outings/{id}/cancel', { params: { path: { id } } })),
    ),
    handOver: useM(({ id, handedTo }: { id: string; handedTo: string }) =>
      unwrap(
        api.POST('/api/v1/hostel/outings/{id}/out', {
          params: { path: { id } },
          body: { handedTo },
        }),
      ),
    ),
    back: useM((id: string) =>
      unwrap(api.POST('/api/v1/hostel/outings/{id}/back', { params: { path: { id } } })),
    ),
  };
}
