const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin',
  principal: 'Principal',
  admin_staff: 'Admin Staff',
  accountant: 'Accountant',
  teacher: 'Teacher',
  class_teacher: 'Class Teacher',
  transport_incharge: 'Transport in-charge',
  gate_security: 'Gate security',
  school_nurse: 'School nurse',
  librarian: 'Librarian',
  warden: 'Warden',
  store_keeper: 'Store keeper',
  parent: 'Parent',
  student: 'Student',
};

/** A role as people say it, never its key (UX-021). */
export const roleLabel = (key: string) => {
  const words = key.replace(/_/g, ' ');
  return ROLE_LABEL[key] ?? words.charAt(0).toUpperCase() + words.slice(1);
};
