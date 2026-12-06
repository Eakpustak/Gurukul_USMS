// Public API of core.rbac.
export {
  assignableRoles,
  createPrincipalLoader,
  grantPortalRole,
  grantSchoolOwner,
  permissionList,
  seedSystemRoles,
  setUserRoles,
  staffRoles,
  usersHolding,
  usersWithPermission,
} from './services/rbac.service.js';
