// Roles: "Admin", "Programme Admin", "Facilitator" and "Audit Facilitator".
//
// - An Audit Facilitator can do everything a Facilitator can, plus record audit
//   visits, so most code asks isFacilitatorRole() ("is this a field resource?")
//   and only the Audit tab asks isAuditFacilitator().
// - A Programme Admin gets the admin screens (Masters, Override, Leave, Content,
//   Dashboard, Search) with a few limits: Resources, Geo and Beneficiaries are
//   view-only; Allocations, Attendance, DSRs and Audits can't be deleted;
//   there is no System Parameters tab; and Search has no "Delete all".
//   The backend enforces the same limits (see routes/tables.js), so they hold
//   even if someone calls the API directly.
export const ROLES = ['Facilitator', 'Audit Facilitator', 'Programme Admin', 'Admin'];

export const isFacilitatorRole = (role) => role === 'Facilitator' || role === 'Audit Facilitator';

export const isAuditFacilitator = (role) => role === 'Audit Facilitator';

// Gets the admin screens: the Admin and the Programme Admin.
export const isAdminRole = (role) => role === 'Admin' || role === 'Programme Admin';

export const isProgrammeAdmin = (role) => role === 'Programme Admin';

// Tables a Programme Admin can look at but not change, and tables whose records
// a Programme Admin can add and edit but not delete. (Table names are the ones
// used by the store: db.resources, db.allocations, ...)
const PROGRAMME_ADMIN_VIEW_ONLY = new Set(['resources', 'geo', 'beneficiaries']);
const PROGRAMME_ADMIN_NO_DELETE = new Set(['allocations', 'attendance', 'dsr', 'audits']);

export const canEditTable = (role, table) => !(isProgrammeAdmin(role) && PROGRAMME_ADMIN_VIEW_ONLY.has(table));

export const canDeleteFrom = (role, table) =>
  canEditTable(role, table) && !(isProgrammeAdmin(role) && PROGRAMME_ADMIN_NO_DELETE.has(table));
