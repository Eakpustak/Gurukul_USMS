// Public API of core.rbac.
export {
  assignableRoles,
  createPrincipalLoader,
  grantPortalRole,
  permissionList,
  seedSystemRoles,
  setUserRoles,
  staffRoles,
  usersHolding,
  usersWithPermission,
} from './services/rbac.service.js';
