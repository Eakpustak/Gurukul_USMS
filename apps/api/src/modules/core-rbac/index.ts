// Public API of core.rbac.
export {
  assignableRoles,
  createPrincipalLoader,
  permissionList,
  seedSystemRoles,
  setUserRoles,
  staffRoles,
  usersHolding,
  usersWithPermission,
} from './services/rbac.service.js';
