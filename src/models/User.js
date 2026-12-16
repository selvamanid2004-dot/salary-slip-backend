/**
 * @file User.js
 * @description Data access layer for Super Admin User Management & granular permissions.
 * Manages accounts in `admin_auth` across MySQL and the in-memory fallback store.
 */

const bcrypt = require('bcryptjs');
const { query, inMemoryStore, getDbStatus } = require('../config/database');
const { waitForDatabaseReady } = require('../config/initDb');
const { normalizePermissions } = require('../utils/permissions');

function formatUserRow(row) {
  if (!row) return null;
  const role = row.role === 'super_admin' ? 'super_admin' : 'user';
  const is_active = row.is_active === undefined || row.is_active === null ? true : Boolean(Number(row.is_active));
  return {
    id: Number(row.id),
    username: row.username,
    name: row.name || row.username,
    role,
    is_active,
    permissions: normalizePermissions(row.permissions, role),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

class UserModel {
  static async ensureReady() {
    await waitForDatabaseReady();
  }

  static async getAll() {
    await this.ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      return (inMemoryStore.admin_auth || [])
        .map(formatUserRow)
        .sort((a, b) => (a.role === 'super_admin' ? -1 : 1) - (b.role === 'super_admin' ? -1 : 1) || a.id - b.id);
    }

    const rows = await query(
      'SELECT id, username, name, role, is_active, permissions, created_at, updated_at FROM `admin_auth` ORDER BY (role = "super_admin") DESC, id ASC'
    );
    return (rows || []).map(formatUserRow);
  }

  static async getById(id) {
    await this.ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const found = (inMemoryStore.admin_auth || []).find(u => Number(u.id) === Number(id));
      return formatUserRow(found);
    }

    const rows = await query(
      'SELECT id, username, name, role, is_active, permissions, created_at, updated_at FROM `admin_auth` WHERE id = ? LIMIT 1',
      [Number(id)]
    );
    return rows && rows[0] ? formatUserRow(rows[0]) : null;
  }

  static async getByUsername(username) {
    await this.ensureReady();
    const clean = String(username || '').trim();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const found = (inMemoryStore.admin_auth || []).find(
        u => String(u.username || '').toLowerCase() === clean.toLowerCase()
      );
      return found ? { ...found, formatted: formatUserRow(found) } : null;
    }

    const rows = await query('SELECT * FROM `admin_auth` WHERE username = ? LIMIT 1', [clean]);
    return rows && rows[0] ? { ...rows[0], formatted: formatUserRow(rows[0]) } : null;
  }

  static async create(data) {
    await this.ensureReady();
    const username = String(data.username || '').trim();
    const name = String(data.name || username).trim() || username;
    const password = String(data.password || '');
    const role = data.role === 'super_admin' ? 'super_admin' : 'user';
    const is_active = data.is_active === undefined ? true : Boolean(data.is_active);
    const permissions = normalizePermissions(data.permissions, role);

    if (!username || username.length < 3) {
      const err = new Error('Username must be at least 3 characters long.');
      err.statusCode = 400;
      throw err;
    }
    if (/\s/.test(username)) {
      const err = new Error('Username cannot contain spaces.');
      err.statusCode = 400;
      throw err;
    }
    if (!password || password.length < 6) {
      const err = new Error('Password must be at least 6 characters long.');
      err.statusCode = 400;
      throw err;
    }

    const existing = await this.getByUsername(username);
    if (existing) {
      const err = new Error(`Username "${username}" is already taken.`);
      err.statusCode = 400;
      throw err;
    }

    const password_hash = await bcrypt.hash(password, 10);
    const permsJson = JSON.stringify(permissions);
    const now = new Date().toISOString();
    const isMock = !getDbStatus().isMySQL;

    if (isMock) {
      if (!inMemoryStore.admin_auth) inMemoryStore.admin_auth = [];
      const nextId = inMemoryStore.admin_auth.length > 0
        ? Math.max(...inMemoryStore.admin_auth.map(u => Number(u.id) || 0)) + 1
        : 1;
      inMemoryStore.admin_auth.push({
        id: nextId,
        username,
        password_hash,
        name,
        role,
        is_active: is_active ? 1 : 0,
        permissions: permsJson,
        created_at: now,
        updated_at: now
      });
      return this.getById(nextId);
    }

    const res = await query(
      `INSERT INTO \`admin_auth\` (username, password_hash, name, role, is_active, permissions)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [username, password_hash, name, role, is_active ? 1 : 0, permsJson]
    );
    return this.getById(res.insertId);
  }

  static async update(id, data, actorUserId = null) {
    await this.ensureReady();
    const numId = Number(id);
    const existing = await this.getById(numId);
    if (!existing) return null;

    const username = data.username !== undefined ? String(data.username).trim() : existing.username;
    const name = data.name !== undefined ? String(data.name).trim() || username : existing.name;
    const role = data.role !== undefined
      ? (data.role === 'super_admin' ? 'super_admin' : 'user')
      : existing.role;
    const is_active = data.is_active !== undefined ? Boolean(data.is_active) : existing.is_active;
    const permissions = data.permissions !== undefined
      ? normalizePermissions(data.permissions, role)
      : normalizePermissions(existing.permissions, role);

    if (!username || username.length < 3 || /\s/.test(username)) {
      const err = new Error('Username must be at least 3 characters without spaces.');
      err.statusCode = 400;
      throw err;
    }

    // Prevent disabling yourself or demoting the only active Super Admin
    if (existing.role === 'super_admin' && (role !== 'super_admin' || !is_active)) {
      const allUsers = await this.getAll();
      const otherActiveSupers = allUsers.filter(
        u => u.id !== numId && u.role === 'super_admin' && u.is_active
      );
      if (otherActiveSupers.length === 0) {
        const err = new Error('Cannot disable or demote the last active Super Admin account.');
        err.statusCode = 400;
        throw err;
      }
      if (actorUserId && Number(actorUserId) === numId && !is_active) {
        const err = new Error('You cannot disable your own currently logged-in Super Admin account.');
        err.statusCode = 400;
        throw err;
      }
    }

    const dup = await this.getByUsername(username);
    if (dup && Number(dup.id) !== numId) {
      const err = new Error(`Username "${username}" is already assigned to another user.`);
      err.statusCode = 400;
      throw err;
    }

    let password_hash = null;
    if (data.password !== undefined && String(data.password).trim() !== '') {
      if (String(data.password).length < 6) {
        const err = new Error('New password must be at least 6 characters long.');
        err.statusCode = 400;
        throw err;
      }
      password_hash = await bcrypt.hash(String(data.password), 10);
    }

    const permsJson = JSON.stringify(permissions);
    const isMock = !getDbStatus().isMySQL;

    if (isMock) {
      const target = (inMemoryStore.admin_auth || []).find(u => Number(u.id) === numId);
      if (!target) return null;
      target.username = username;
      target.name = name;
      target.role = role;
      target.is_active = is_active ? 1 : 0;
      target.permissions = permsJson;
      if (password_hash) target.password_hash = password_hash;
      target.updated_at = new Date().toISOString();
      return this.getById(numId);
    }

    if (password_hash) {
      await query(
        `UPDATE \`admin_auth\`
         SET username = ?, name = ?, role = ?, is_active = ?, permissions = ?, password_hash = ?
         WHERE id = ?`,
        [username, name, role, is_active ? 1 : 0, permsJson, password_hash, numId]
      );
    } else {
      await query(
        `UPDATE \`admin_auth\`
         SET username = ?, name = ?, role = ?, is_active = ?, permissions = ?
         WHERE id = ?`,
        [username, name, role, is_active ? 1 : 0, permsJson, numId]
      );
    }

    return this.getById(numId);
  }

  static async remove(id, actorUserId = null) {
    await this.ensureReady();
    const numId = Number(id);
    const existing = await this.getById(numId);
    if (!existing) return false;

    if (actorUserId && Number(actorUserId) === numId) {
      const err = new Error('You cannot delete your own active Super Admin account.');
      err.statusCode = 400;
      throw err;
    }

    if (existing.role === 'super_admin') {
      const allUsers = await this.getAll();
      const otherSupers = allUsers.filter(u => u.id !== numId && u.role === 'super_admin');
      if (otherSupers.length === 0) {
        const err = new Error('Cannot delete the last Super Admin account.');
        err.statusCode = 400;
        throw err;
      }
    }

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const before = (inMemoryStore.admin_auth || []).length;
      inMemoryStore.admin_auth = (inMemoryStore.admin_auth || []).filter(u => Number(u.id) !== numId);
      return (inMemoryStore.admin_auth || []).length < before;
    }

    const res = await query('DELETE FROM `admin_auth` WHERE id = ?', [numId]);
    return (res.affectedRows || 0) > 0;
  }
}

module.exports = UserModel;
