// Public API of core.rbac.
export {
  assignableRoles,
  createPrincipalLoader,
  grantPortalRole,
  grantSchoolOwner,
  permissionList,
  schoolOwners,
  seedSystemRoles,
  setUserRoles,
  staffRoles,
  usersHolding,
  usersWithPermission,
} from './services/rbac.service.js';
