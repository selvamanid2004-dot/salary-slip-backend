/**
 * @file authMiddleware.js
 * @description JWT Authentication Guard, Active Session Validator, and Role/Permission Enforcement.
 * Enforces single-device session integrity plus Super Admin & per-module CRUD permissions.
 */

const jwt = require('jsonwebtoken');
const { validateSession } = require('../services/sessionService');
const UserModel = require('../models/User');
const { hasPermission, hasAnyViewPermission, normalizePermissions } = require('../utils/permissions');
const logger = require('../utils/logger');

const JWT_SECRET = process.env.JWT_SECRET || 'workpulse_enterprise_secret_key_2026';

/**
 * Middleware to require valid JWT Bearer token, active device session, and live user permissions
 */
async function requireAuth(req, res, next) {
  if (req.method === 'OPTIONS') {
    return next();
  }

  let token = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      code: 'NO_TOKEN',
      message: 'Access denied. You must be logged in to access this resource.'
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    if (decoded.sessionId) {
      const clientDeviceId = req.headers['x-device-id'] || decoded.deviceId;
      const isSessionValid = await validateSession(decoded.username, decoded.sessionId, clientDeviceId);

      if (!isSessionValid) {
        logger.warn(`[AuthMiddleware] Terminated session rejected for user '${decoded.username}'.`);
        return res.status(401).json({
          success: false,
          code: 'SESSION_TERMINATED',
          message: 'Your session has ended because this account was logged into from another device or logged out. Please sign in again.'
        });
      }
    }

    // Load live user role & permissions so changes by Super Admin apply immediately
    const liveUser = decoded.id ? await UserModel.getById(decoded.id).catch(() => null) : null;
    if (liveUser) {
      if (!liveUser.is_active) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_DISABLED',
          message: 'Your account has been disabled by the Super Admin.'
        });
      }
      req.user = {
        ...decoded,
        id: liveUser.id,
        username: liveUser.username,
        name: liveUser.name,
        role: liveUser.role,
        is_active: liveUser.is_active,
        permissions: liveUser.permissions
      };
    } else {
      const fallbackRole = decoded.role === 'super_admin' ? 'super_admin' : 'user';
      req.user = {
        ...decoded,
        role: fallbackRole,
        is_active: true,
        permissions: normalizePermissions(decoded.permissions, fallbackRole)
      };
    }

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      code: 'TOKEN_EXPIRED',
      message: 'Your session has expired or the token is invalid. Please sign in again.'
    });
  }
}

/**
 * Requires Super Admin role.
 */
function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'super_admin') {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_SUPER_ADMIN',
      message: 'Access denied. Only the Super Admin can manage users and permissions.'
    });
  }
  return next();
}

/**
 * Requires a specific action ('view' | 'create' | 'edit' | 'delete') on a module.
 */
function requirePermission(moduleKey, action = 'view') {
  return (req, res, next) => {
    if (hasPermission(req.user, moduleKey, action)) {
      return next();
    }
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PERMISSION',
      message: `Access denied. You do not have "${action}" permission for "${moduleKey}".`
    });
  };
}

/**
 * Allows access if user has 'view' permission on ANY of the given modules (for shared dropdown lookups).
 */
function requireAnyViewPermission(moduleKeys = []) {
  return (req, res, next) => {
    if (hasAnyViewPermission(req.user, moduleKeys)) {
      return next();
    }
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PERMISSION',
      message: 'Access denied. You do not have permission to view this resource.'
    });
  };
}

/**
 * Allows access if user satisfies ANY { module, action } pair.
 */
function requireAnyPermission(checks = []) {
  return (req, res, next) => {
    const allowed = (checks || []).some(c => hasPermission(req.user, c.module, c.action || 'view'));
    if (allowed) return next();
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PERMISSION',
      message: 'Access denied. You do not have permission to perform this action.'
    });
  };
}

module.exports = {
  requireAuth,
  requireSuperAdmin,
  requirePermission,
  requireAnyViewPermission,
  requireAnyPermission
};
