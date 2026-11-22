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
      return 'signed in';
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
