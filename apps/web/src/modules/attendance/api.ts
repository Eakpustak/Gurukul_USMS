import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AttendanceCorrectionCreate,
  AttendanceSave,
  CorrectionStatus,
  LeaveRequestCreate,
  LeaveStatus,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const attendanceKey = ['attendance'] as const;

export function useAttendanceDay(date: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'day', date ?? 'today'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/attendance/day', { params: { query: date ? { date } : {} } })),
  });
}

export function useAttendanceSheet(sectionId: string | undefined, date: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'sheet', sectionId, date],
    enabled: Boolean(sectionId && date),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/attendance/sections/{sectionId}/{date}', {
          params: { path: { sectionId: sectionId!, date: date! } },
        }),
      ),
  });
}

export function useSaveAttendance(sectionId: string, date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AttendanceSave) =>
      unwrap(
        api.PUT('/api/v1/attendance/sections/{sectionId}/{date}', {
          params: { path: { sectionId, date } },
          body: body as never,
        }),
      ),
    onSuccess: (sheet) => {
      qc.setQueryData([...attendanceKey, 'sheet', sectionId, date], sheet);
      void qc.invalidateQueries({ queryKey: [...attendanceKey, 'day'] });
    },
  });
}

/** Parent view of one child (month = YYYY-MM, default this month). */
export function useChildAttendance(studentId: string, month: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'child', studentId, month ?? 'now'],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/attendance/children/{studentId}', {
          params: { path: { studentId }, query: month ? { month } : {} },
        }),
      ),
  });
}

/** One student's academic year (staff; default: current year, else their latest). */
export function useStudentYear(studentId: string, yearId: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'student-year', studentId, yearId ?? 'current'],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/attendance/students/{studentId}/year', {
          params: { path: { studentId }, query: yearId ? { yearId } : {} },
        }),
      ),
  });
}

/* --------------------------------------------------------- leave requests */

const leaveKey = [...attendanceKey, 'leave'] as const;

/** Reviewer queue (own sections; all for the office). */
export function useLeaveReview(status: LeaveStatus, enabled = true) {
  return useQuery({
    queryKey: [...leaveKey, 'review', status],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/api/v1/attendance/leave-requests', { params: { query: { status } } })),
  });
}

export function useDecideLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      note,
    }: {
      id: string;
      action: 'approve' | 'reject';
      note?: string;
    }) =>
      unwrap(
        action === 'approve'
          ? api.POST('/api/v1/attendance/leave-requests/{id}/approve', {
              params: { path: { id } },
              body: note ? { note } : {},
            })
          : api.POST('/api/v1/attendance/leave-requests/{id}/reject', {
              params: { path: { id } },
              body: note ? { note } : {},
            }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: attendanceKey }),
  });
}

/** A parent's requests for one child. */
export function useMyLeave(studentId: string) {
  return useQuery({
    queryKey: [...leaveKey, 'mine', studentId],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/attendance/leave-requests/mine', { params: { query: { studentId } } }),
      ),
  });
}

export function useAskLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LeaveRequestCreate) =>
      unwrap(api.POST('/api/v1/attendance/leave-requests', { body })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: leaveKey }),
  });
}

export function useWithdrawLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/api/v1/attendance/leave-requests/{id}/withdraw', { params: { path: { id } } }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: leaveKey }),
  });
}

/** Monthly register of a section (month = YYYY-MM, default this month). */
export function useAttendanceRegister(sectionId: string | undefined, month: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'register', sectionId, month ?? 'now'],
    enabled: Boolean(sectionId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/attendance/register/{sectionId}', {
          params: { path: { sectionId: sectionId! }, query: month ? { month } : {} },
        }),
      ),
  });
}

/* ---------------------------------------------------- correction requests */

const correctionKey = [...attendanceKey, 'corrections'] as const;

/** Reviewers: their sections; teachers: their own requests. */
export function useCorrections(status: CorrectionStatus, enabled = true) {
  return useQuery({
    queryKey: [...correctionKey, status],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/api/v1/attendance/corrections', { params: { query: { status } } })),
  });
}

export function useAskCorrection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AttendanceCorrectionCreate) =>
      unwrap(api.POST('/api/v1/attendance/corrections', { body })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: attendanceKey }),
  });
}

export function useSettleCorrection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      note,
    }: {
      id: string;
      action: 'approve' | 'reject' | 'withdraw';
      note?: string;
    }) => {
      const params = { path: { id } };
      const body = note ? { note } : {};
      return unwrap(
        action === 'approve'
          ? api.POST('/api/v1/attendance/corrections/{id}/approve', { params, body })
          : action === 'reject'
            ? api.POST('/api/v1/attendance/corrections/{id}/reject', { params, body })
            : api.POST('/api/v1/attendance/corrections/{id}/withdraw', { params }),
      );
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: attendanceKey }),
  });
}

/** The school's month (teachers: their sections). */
export function useAttendanceSummary(month: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'summary', month ?? 'now'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/attendance/summary', { params: { query: month ? { month } : {} } })),
  });
}

/** Class-teacher view: sections the caller is class teacher of (today, leave, year so far). */
export function useMyClass() {
  return useQuery({
    queryKey: [...attendanceKey, 'my-class'],
    queryFn: () => unwrap(api.GET('/api/v1/attendance/my-class')),
  });
}
