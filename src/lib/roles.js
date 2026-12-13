/**
 * Roles are Appwrite user LABELS (no extra table). Owner and Admin are the two "manager" roles with full
 * control; the server function and the Appwrite table permissions enforce this, the UI only mirrors it.
 */
export const ROLES = {
  owner: { label: 'Owner' },
  admin: { label: 'Admin' },
  sales: { label: 'Sales Executive' },
  outreach: { label: 'Outreach Executive' },
  developer: { label: 'Web Developer' },
};

const ORDER = ['owner', 'admin', 'sales', 'outreach', 'developer'];
export const roleFromLabels = (labels = []) => ORDER.find((r) => labels.includes(r)) || null;

/** Owner + Admin: full control of employees, clients, money, closings, corrections and settings. */
export const MANAGER_ROLES = ['owner', 'admin'];
export const isManager = (role) => MANAGER_ROLES.includes(role);

/** Roles that can record paid closings (everyone except developers). */
export const CLOSER_ROLES = ['owner', 'admin', 'sales', 'outreach'];
export const canClose = (role) => CLOSER_ROLES.includes(role);

const ALL = ORDER;
const STAFF = ['owner', 'admin', 'sales', 'outreach'];

/**
 * Sidebar sections visible per role (backend permissions are enforced by Appwrite regardless).
 * `key` is the second key of the two-step "G then <key>" navigation shortcut.
 */
export const NAV = [
  { group: 'Overview', to: '/', label: 'Dashboard', icon: 'LayoutDashboard', key: 'd', roles: ALL },
  { group: 'Sales', to: '/clients', label: 'Clients', icon: 'Users', key: 'c', roles: STAFF },
  { group: 'Sales', to: '/closings', label: 'Paid Closings', icon: 'BadgeDollarSign', key: 'p', roles: STAFF },
  { group: 'Sales', to: '/performance', label: 'Performance', icon: 'Trophy', key: 'l', roles: ALL },
  { group: 'Workspace', to: '/team-chat', label: 'Messages', icon: 'MessageCircle', key: 'i', roles: ALL },
  { group: 'Workspace', to: '/materials', label: 'Material Library', icon: 'Library', key: 'm', roles: ALL },
  { group: 'Workspace', to: '/tools', label: 'Tools', icon: 'Wrench', key: 'o', roles: ALL },
  { group: 'Money', to: '/finance', label: 'Finance', icon: 'Wallet', key: 'f', roles: MANAGER_ROLES },
  { group: 'Money', to: '/expenses', label: 'Expenses', icon: 'Receipt', key: 'e', roles: MANAGER_ROLES },
  { group: 'Money', to: '/pending-payments', label: 'Pending Payments', icon: 'Clock', key: 'n', roles: MANAGER_ROLES },
  { group: 'Manage', to: '/team', label: 'Team', icon: 'UserCog', key: 't', roles: MANAGER_ROLES },
  { group: 'Manage', to: '/reports', label: 'Reports', icon: 'BarChart3', key: 'r', roles: STAFF },
  { group: 'Manage', to: '/settings', label: 'Settings', icon: 'Settings', key: 's', roles: ALL },
];
