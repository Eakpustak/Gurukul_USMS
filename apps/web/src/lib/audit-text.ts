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
    default:
      return e.action.replaceAll('.', ' ');
  }
}
