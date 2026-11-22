const label = (v: unknown) => (v as { label?: string } | null)?.label ?? '';

/** Turns an audit row into a sentence a school admin understands (no system jargon). */
export function describeAudit(
  e: { action: string; entity: string; entityId: string | null; after: unknown },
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
