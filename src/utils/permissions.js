/**
 * @file permissions.js
 * @description Canonical definition of application modules, CRUD action keys,
 * and role-based permission evaluation helpers shared across auth and routes.
 */

const APP_MODULES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'employees', label: 'Employees' },
  { key: 'occasions', label: 'Occasions Calendar' },
  { key: 'payroll', label: 'Payroll & Payslips' },
  { key: 'billing', label: 'Quotations & Billing' },
  { key: 'vendors', label: 'Vendor Payment Record' },
  { key: 'vehicles', label: 'Vehicle Management' },
  { key: 'settings', label: 'Company & Settings' }
];

const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'delete'];

function createFullPermissions() {
  const map = {};
  for (const mod of APP_MODULES) {
    map[mod.key] = { view: true, create: true, edit: true, delete: true };
  }
  return map;
}

function createEmptyPermissions() {
  const map = {};
  for (const mod of APP_MODULES) {
    map[mod.key] = { view: false, create: false, edit: false, delete: false };
  }
  return map;
}

function normalizePermissions(rawPermissions, role = 'user') {
  if (role === 'super_admin') {
    return createFullPermissions();
  }

  let parsed = rawPermissions;
  if (typeof rawPermissions === 'string' && rawPermissions.trim()) {
    try {
      parsed = JSON.parse(rawPermissions);
    } catch {
      parsed = {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    parsed = {};
  }

  const normalized = {};
  for (const mod of APP_MODULES) {
    const src = parsed[mod.key] && typeof parsed[mod.key] === 'object' ? parsed[mod.key] : {};
    const create = Boolean(src.create);
    const edit = Boolean(src.edit);
    const del = Boolean(src.delete);
    // Any write capability implies view capability for the module
    const view = Boolean(src.view) || create || edit || del;
    normalized[mod.key] = {
      view,
      create,
      edit,
      delete: del
    };
  }
  return normalized;
}

function hasPermission(user, moduleKey, action = 'view') {
  if (!user) return false;
  if (user.is_active === 0 || user.is_active === false) return false;
  if (user.role === 'super_admin') return true;
  const perms = normalizePermissions(user.permissions, user.role);
  return Boolean(perms[moduleKey]?.[action]);
}

function hasAnyViewPermission(user, moduleKeys = []) {
  if (!user) return false;
  if (user.is_active === 0 || user.is_active === false) return false;
  if (user.role === 'super_admin') return true;
  return (moduleKeys || []).some(key => hasPermission(user, key, 'view'));
}

module.exports = {
  APP_MODULES,
  PERMISSION_ACTIONS,
  createFullPermissions,
  createEmptyPermissions,
  normalizePermissions,
  hasPermission,
  hasAnyViewPermission
};
