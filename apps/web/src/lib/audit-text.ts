const name = (v: unknown) => (v as { name?: string } | null)?.name ?? '';
const label = (v: unknown) => (v as { label?: string } | null)?.label ?? '';

/** Turns an audit row into a sentence a school admin understands (no system jargon). */
export function describeAudit(
  e: { action: string; entity: string; entityId: string | null; after: unknown; before?: unknown },
  moduleName: (key: string) => string,
): string {
  const id = e.entityId ?? '';
  switch (e.action) {
    case 'module.enable':
      return `turned on ${moduleName(id)}`;
    case 'module.disable':
      return `turned off ${moduleName(id)}`;
    case 'flag.update': {
      const on = (e.after as { enabled?: boolean } | null)?.enabled;
      return `${on ? 'turned on' : 'turned off'} the ${id} flag`;
    }
    case 'auth.login':
      switch ((e.after as { method?: string } | null)?.method) {
        case 'phone_otp':
          return 'signed in with a mobile code';
        case 'email_otp':
          return 'signed in with an email code';
        default:
          return 'signed in';
      }
    case 'auth.sign-in.update':
      return 'changed how parents sign in';
    case 'students.guardian.access.password':
      return 'gave a parent a new one-time password';
    case 'students.guardian.access.grant':
      return 'turned on the parent app for a guardian';
    case 'students.guardian.access.revoke':
      return 'turned off the parent app for a guardian';
    case 'health.profile.view':
      return 'Opened a health record';
    case 'health.visits.view':
      return 'Opened sick-room visits';
    case 'privacy.copy.view':
      return 'Opened a copy of a child’s data';
    case 'payroll.run.bank_file':
      return 'Downloaded the salary bank file';
    case 'auth.locked':
      return 'Sign-in locked after too many wrong tries';
    case 'auth.new-device':
      return 'Signed in from a new device';
    case 'auth.logout':
      return 'signed out';
    case 'rbac.role.permissions.update':
      return "changed a role's permissions";
    case 'user.prefs.update':
      return 'updated their preferences';
    case 'academics.class.quick_setup': {
      const a = e.after as { classes?: string[]; year?: string } | null;
      return `set up ${a?.classes?.length ?? 0} classes for ${a?.year ?? 'the year'}`;
    }
    case 'academics.class.create':
      return `added ${label(e.after)}`;
    case 'academics.class.update':
      return `edited ${label(e.after)}`;
    case 'academics.class.delete':
      return `deleted ${label(e.before)}`;
    case 'academics.section.create':
      return `added section ${label(e.after)}`;
    case 'academics.section.update':
      return 'edited a section';
    case 'academics.section.delete':
      return `deleted section ${label(e.before)}`;
    case 'academics.subject.starter': {
      const a = e.after as { board?: string; subjectsCreated?: number; links?: number } | null;
      return `added ${(a?.board ?? '').toUpperCase()} starter subjects (${a?.subjectsCreated ?? 0} new, ${a?.links ?? 0} class links)`;
    }
    case 'academics.subject.create':
      return `added subject ${name(e.after)}`;
    case 'academics.subject.update':
      return `edited subject ${name(e.after)}`;
    case 'academics.subject.delete':
      return `deleted subject ${name(e.before)}`;
    case 'academics.class.subjects':
      return `changed the subjects of ${label(e.after)}`;
    case 'students.student.admit': {
      const a = e.after as { name?: string; placement?: string } | null;
      return `admitted ${a?.name ?? 'a student'}${a?.placement ? ` to ${a.placement}` : ''}`;
    }
    case 'students.student.update': {
      const a = e.after as { status?: string } | null;
      const b = e.before as { status?: string } | null;
      if (a?.status && b?.status && a.status !== b.status) {
        return a.status === 'active' ? 're-admitted a student' : `marked a student as ${a.status}`;
      }
      return "edited a student's details";
    }
    case 'students.correction.create': {
      const a = e.after as { fields?: string[]; fromGuardian?: boolean } | null;
      const n = a?.fields?.length ?? 0;
      return `asked for ${n} ${n === 1 ? 'correction' : 'corrections'} to a student${a?.fromGuardian ? ' for a parent' : ''}`;
    }
    case 'students.correction.approve':
      return 'approved a correction request';
    case 'students.correction.reject':
      return 'rejected a correction request';
    case 'students.correction.withdraw':
      return 'withdrew a correction request';
    case 'communication.notice.create':
      return 'saved a notice draft';
    case 'communication.notice.update': {
      const f = (e.after as { fields?: string[] } | null)?.fields ?? [];
      if (f.length === 1 && f[0] === 'pinned') {
        return (e.after as { pinned?: boolean }).pinned ? 'pinned a notice' : 'unpinned a notice';
      }
      if (f.length === 1 && f[0] === 'expiresOn') return "changed a notice's last day";
      return 'edited a notice';
    }
    case 'communication.notice.publish': {
      const a = e.after as {
        audience?: string;
        audienceRoles?: string[];
        audienceSections?: string[];
      } | null;
      const n = (k: number | undefined, one: string) => `${k ?? 0} ${one}${k === 1 ? '' : 's'}`;
      return a?.audience === 'roles'
        ? `published a notice to ${n(a.audienceRoles?.length, 'role')}`
        : a?.audience === 'parents'
          ? 'published a notice to all parents'
          : a?.audience === 'sections'
            ? `published a notice to parents of ${n(a.audienceSections?.length, 'section')}`
            : 'published a notice to all staff';
    }
    case 'attendance.leave.request':
      return 'asked for leave for a child';
    case 'attendance.leave.approve':
      return 'approved a leave request';
    case 'attendance.leave.reject':
      return "didn't approve a leave request";
    case 'attendance.leave.withdraw':
      return 'withdrew a leave request';
    case 'attendance.correction.request': {
      const n = (e.after as { changes?: unknown[] } | null)?.changes?.length ?? 0;
      return `asked to correct ${n} attendance mark${n === 1 ? '' : 's'}`;
    }
    case 'attendance.correction.approve':
      return 'approved an attendance correction';
    case 'attendance.correction.reject':
      return "didn't approve an attendance correction";
    case 'attendance.correction.withdraw':
      return 'withdrew an attendance correction';
    case 'communication.notice.archive':
      return 'archived a notice';
    case 'communication.notice.delete':
      return 'deleted a notice draft';
    case 'students.student.import': {
      const a = e.after as { created?: number; skipped?: number } | null;
      return `imported ${a?.created ?? 0} students${a?.skipped ? ` (${a.skipped} skipped)` : ''}`;
    }
    case 'students.promotion': {
      const a = e.after as {
        from?: string;
        to?: string;
        promoted?: number;
        detained?: number;
        left?: number;
        graduated?: number;
      } | null;
      const n = (a?.promoted ?? 0) + (a?.detained ?? 0) + (a?.left ?? 0) + (a?.graduated ?? 0);
      return `moved ${n} students from ${a?.from ?? ''} to ${a?.to ?? ''}`;
    }
    case 'academics.class.rollover': {
      const a = e.after as { to?: string; classesCreated?: number } | null;
      return `copied ${a?.classesCreated ?? 0} classes to ${a?.to ?? 'next year'}`;
    }
    case 'students.photo.set':
      return "updated a student's photo";
    case 'students.photo.remove':
      return "removed a student's photo";
    case 'students.document.add':
      return 'added a document to a student';
    case 'students.document.remove':
      return "removed a student's document";
    case 'students.enrollment.set': {
      const a = e.after as { placement?: string } | null;
      return `moved a student to ${a?.placement ?? 'a section'}`;
    }
    case 'students.guardian.link':
      return 'added a guardian to a student';
    case 'students.guardian.update':
      return "updated a student's guardian";
    case 'students.guardian.unlink':
      return 'removed a guardian from a student';
    case 'staff.create':
      return `added staff member ${name(e.after)}`;
    case 'staff.update': {
      const a = e.after as { status?: string } | null;
      const b = e.before as { status?: string } | null;
      if (a?.status && b?.status && a.status !== b.status) {
        return a.status === 'left'
          ? 'marked a staff member as left'
          : 'brought a staff member back';
      }
      return "edited a staff member's details";
    }
    case 'staff.class_teacher.set': {
      const a = e.after as { sections?: string[] } | null;
      return a?.sections?.length
        ? `made a teacher class teacher of ${a.sections.join(', ')}`
        : 'removed a class teacher';
    }
    case 'staff.teaching.set': {
      const a = e.after as { teaches?: string[] } | null;
      return a?.teaches?.length
        ? `set a teacher's subjects: ${a.teaches.join(', ')}`
        : "cleared a teacher's subjects";
    }
    case 'data-tools.import.check': {
      const a = e.after as { entity?: string; total?: number; error?: number } | null;
      return `checked a ${a?.entity === 'staff' ? 'staff' : 'student'} import file (${a?.total ?? 0} rows${a?.error ? `, ${a.error} with errors` : ''})`;
    }
    case 'data-tools.import.cancel': {
      const a = e.after as { entity?: string } | null;
      return `discarded a ${a?.entity === 'staff' ? 'staff' : 'student'} import`;
    }
    case 'staff.import': {
      const a = e.after as { created?: number; skipped?: number } | null;
      return `imported ${a?.created ?? 0} staff${a?.skipped ? ` (${a.skipped} skipped)` : ''}`;
    }
    case 'staff.access.grant':
      return 'gave a staff member a login';
    case 'staff.access.roles':
      return "changed a staff member's roles";
    case 'staff.access.reset':
      return "reset a staff member's password";
    case 'staff.access.revoke':
      return "switched off a staff member's login";
    case 'auth.password.change':
      return 'changed their password';
    case 'rbac.role.defaults': {
      const a = e.after as { role?: string; added?: string[] } | null;
      return `gave the ${a?.role?.replace(/_/g, ' ') ?? ''} role access to new features (${a?.added?.length ?? 0} permissions)`;
    }
    case 'settings.calendar.week': {
      const a = e.after as { year?: string } | null;
      return `changed the working week for ${a?.year ?? 'a year'}`;
    }
    case 'settings.calendar.terms': {
      const a = e.after as { year?: string; terms?: string[] } | null;
      return `set ${a?.terms?.length ?? 0} terms for ${a?.year ?? 'a year'}`;
    }
    case 'settings.holiday.create': {
      const a = e.after as { title?: string } | null;
      return `added the holiday ${a?.title ?? ''}`.trim();
    }
    case 'settings.holiday.national': {
      const a = e.after as { added?: string[] } | null;
      return `added ${a?.added?.length ?? 0} national holidays`;
    }
    case 'settings.holiday.update': {
      const a = e.after as { title?: string } | null;
      return `changed the holiday ${a?.title ?? ''}`.trim();
    }
    case 'settings.holiday.delete': {
      const b = e.before as { title?: string } | null;
      return `removed the holiday ${b?.title ?? ''}`.trim();
    }
    case 'settings.numbering.update': {
      const a = e.after as { pattern?: string } | null;
      return `changed the admission number format to ${a?.pattern ?? ''}`;
    }
    case 'settings.profile.update':
      return 'updated the school profile';
    case 'settings.year.create':
      return `added academic year ${label(e.after)}`;
    case 'settings.year.update':
      return `edited academic year ${label(e.after)}`;
    case 'settings.year.current': {
      const cur = (e.after as { current?: string } | null)?.current;
      return `made ${cur ?? 'a year'} the current academic year`;
    }
    default:
      return e.action.replaceAll('.', ' ');
  }
}
