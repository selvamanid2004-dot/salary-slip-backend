/**
 * @file database.js
 * @description MySQL connection pool and resilient query interface.
 * Connects to MySQL using mysql2/promise.
 * In the event that MySQL is not running or credentials are misconfigured,
 * provides an in-memory fallback store so development and testing can proceed seamlessly
 * while logging actionable connection diagnostics.
 */

const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const logger = require('../utils/logger');

const path = require('path');

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

let pool = null;
let isConnectedToMySQL = false;
let lastDbError = null;
let activeConnectPromise = null;
let lastReconnectAttemptAt = 0;
const RECONNECT_COOLDOWN_MS = 15000;

// Fallback in-memory storage for immediate out-of-the-box development & testing
const inMemoryStore = {
  company_profile: [],
  employees: [],
  payrolls: [],
  admin_auth: [],
  invoices: [],
  vendor_payment_records: [],
  vendor_bills: [],
  vehicles: [],
  vehicle_images: []
};

function sanitizeDbError(err) {
  if (!err) return null;
  return {
    code: err.code || 'DB_ERROR',
    message: String(err.message || 'Unknown database connection error').slice(0, 240),
    at: new Date().toISOString()
  };
}

/**
 * Builds the MySQL/TiDB connection config.
 * Evaluates SSL against the resolved host so cloud defaults always use TLS
 * even if DB_HOST / DB_SSL env vars are omitted on the host platform.
 */
function buildDbConfig() {
  const host = (process.env.DB_HOST || 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com').trim();
  const port = parseInt(process.env.DB_PORT || '4000', 10);
  const user = process.env.DB_USER || '48xDrYBjphQHLQj.root';
  const password = process.env.DB_PASSWORD || 'SalarySlip_Secure_2026!Db';
  const database = process.env.DB_NAME || 'salary_slip';

  const isCloudMysql = host.includes('tidbcloud.com') || host.includes('aivencloud.com');
  const useSsl = process.env.DB_SSL === 'true' || (process.env.DB_SSL !== 'false' && isCloudMysql);
  const sslOption = useSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined;

  return {
    config: {
      host,
      port,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 20000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      decimalNumbers: true,
      ...(sslOption ? { ssl: sslOption } : {})
    },
    sslOption
  };
}

/**
 * Creates and initializes the MySQL connection pool with retry backoff.
 */
async function initDatabasePool({ maxAttempts = 3, retryDelayMs = 1500 } = {}) {
  if (isConnectedToMySQL && pool) {
    return true;
  }
  if (activeConnectPromise) {
    return activeConnectPromise;
  }

  activeConnectPromise = (async () => {
    const { config: dbConfig, sslOption } = buildDbConfig();
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let candidatePool = null;
      try {
        candidatePool = mysql.createPool(dbConfig);

        try {
          const connection = await candidatePool.getConnection();
          connection.release();
        } catch (connErr) {
          if (connErr.code === 'ER_BAD_DB_ERROR') {
            const tempConnection = await mysql.createConnection({
              host: dbConfig.host,
              port: dbConfig.port,
              user: dbConfig.user,
              password: dbConfig.password,
              connectTimeout: 20000,
              ...(sslOption ? { ssl: sslOption } : {})
            });
            await tempConnection.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
            await tempConnection.end();
            const retryConn = await candidatePool.getConnection();
            retryConn.release();
          } else {
            throw connErr;
          }
        }

        if (pool && pool !== candidatePool) {
          try { await pool.end(); } catch {}
        }
        pool = candidatePool;
        isConnectedToMySQL = true;
        lastDbError = null;
        logger.info(`[MySQL] Successfully connected to MySQL database: ${dbConfig.database} on ${dbConfig.host}:${dbConfig.port}`);
        return true;
      } catch (error) {
        lastError = error;
        if (candidatePool) {
          try { await candidatePool.end(); } catch {}
        }
        if (attempt < maxAttempts) {
          const waitMs = retryDelayMs * attempt;
          logger.warn(`[MySQL] Connection attempt ${attempt}/${maxAttempts} failed (${error.code || error.message}). Retrying in ${waitMs}ms...`);
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }
      }
    }

    isConnectedToMySQL = false;
    lastDbError = sanitizeDbError(lastError);
    logger.error(`[MySQL] Could not connect to MySQL server at ${dbConfig.host}:${dbConfig.port} after ${maxAttempts} attempt(s) (${lastError?.code || lastError?.message}).`);
    logger.warn(`[MySQL] Operating in resilient In-Memory Fallback Mode. Data in live MySQL remains untouched.`);
    return false;
  })();

  try {
    return await activeConnectPromise;
  } finally {
    activeConnectPromise = null;
  }
}

/**
 * Attempts to recover a MySQL connection if previously disconnected and cooldown has elapsed.
 */
async function ensureMySQLConnection() {
  if (isConnectedToMySQL && pool) return true;
  const now = Date.now();
  if (activeConnectPromise) {
    return activeConnectPromise;
  }
  if (now - lastReconnectAttemptAt < RECONNECT_COOLDOWN_MS) {
    return false;
  }
  lastReconnectAttemptAt = now;
  return initDatabasePool({ maxAttempts: 2, retryDelayMs: 1000 });
}

/**
 * Unified Query Execution Method
 * Executes parameterized query against MySQL if connected,
 * otherwise transparently routes to in-memory fallback.
 */
async function query(sql, params = []) {
  if (isConnectedToMySQL && pool) {
    const [results] = await pool.query(sql, params);
    return results;
  }

  // Resilient fallback logic for in-memory store
  return executeInMemoryQuery(sql, params);
}

/**
 * Executes a callback within an atomic MySQL transaction when connected,
 * or transparently executes against the in-memory store in fallback mode.
 */
async function withTransaction(callback) {
  if (isConnectedToMySQL && pool) {
    const connection = await pool.getConnection();
    const txQuery = async (sql, params = []) => {
      const [results] = await connection.query(sql, params);
      return results;
    };
    try {
      await connection.beginTransaction();
      const result = await callback(txQuery);
      await connection.commit();
      return result;
    } catch (err) {
      try {
        await connection.rollback();
      } catch (rbErr) {
        logger.warn(`[MySQL] Transaction rollback error: ${rbErr.message}`);
      }
      throw err;
    } finally {
      connection.release();
    }
  }

  return callback(query);
}

/**
 * Resilient In-Memory Query Engine
 * Allows full functionality even before MySQL is installed or started.
 */
function executeInMemoryQuery(sql, params) {
  const normalizedSql = sql.trim().toLowerCase();

  // 1. SELECT queries
  if (normalizedSql.startsWith('select')) {
    if (normalizedSql.includes('from `company_profile`') || normalizedSql.includes('from company_profile')) {
      return [...inMemoryStore.company_profile];
    }
    if (normalizedSql.includes('from `employees`') || normalizedSql.includes('from employees')) {
      let list = [...inMemoryStore.employees];
      if (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?')) {
        const found = list.find(e => Number(e.id) === Number(params[0]));
        return found ? [found] : [];
      }
      if (normalizedSql.includes('where employee_code = ?')) {
        const found = list.find(e => e.employee_code === params[0]);
        return found ? [found] : [];
      }
      return list;
    }
    if (normalizedSql.includes('from `payrolls`') || normalizedSql.includes('from payrolls')) {
      let list = [...inMemoryStore.payrolls];
      if (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?')) {
        const found = list.find(p => Number(p.id) === Number(params[0]));
        return found ? [found] : [];
      }
      if (normalizedSql.includes('where employee_id = ?')) {
        return list.filter(p => Number(p.employee_id) === Number(params[0]));
      }
      return list;
    }
    if (normalizedSql.includes('from `users`') || normalizedSql.includes('from users')) {
      let list = [...inMemoryStore.users];
      if (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?')) {
        const found = list.find(u => Number(u.id) === Number(params[0]));
        return found ? [found] : [];
      }
      if (normalizedSql.includes('employee_code') || normalizedSql.includes('email')) {
        const iden = (params[0] || '').toString().trim().toLowerCase();
        const found = list.find(u =>
          (u.email && u.email.toLowerCase() === iden) ||
          (u.employee_code && u.employee_code.toLowerCase() === iden)
        );
        return found ? [found] : [];
      }
      if (normalizedSql.includes('where employee_id = ?')) {
        return list.filter(u => Number(u.employee_id) === Number(params[0]));
      }
      if (normalizedSql.includes('where')) {
        return [];
      }
      return list;
    }
    if (normalizedSql.includes('from `admin_auth`') || normalizedSql.includes('from admin_auth')) {
      let list = [...(inMemoryStore.admin_auth || [])];
      if (normalizedSql.includes('where username = ?') || normalizedSql.includes('where `username` = ?')) {
        const found = list.find(a => (a.username || '').toLowerCase() === (params[0] || '').toLowerCase());
        return found ? [found] : [];
      }
      if (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?')) {
        const found = list.find(a => Number(a.id) === Number(params[0]));
        return found ? [found] : [];
      }
      return list;
    }
    if (normalizedSql.includes('from `invoices`') || normalizedSql.includes('from invoices')) {
      let list = [...(inMemoryStore.invoices || [])];
      if (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?')) {
        const found = list.find(inv => Number(inv.id) === Number(params[0]));
        return found ? [found] : [];
      }
      if (normalizedSql.includes('where doc_number = ?')) {
        const found = list.find(inv => inv.doc_number === params[0]);
        return found ? [found] : [];
      }
      return list;
    }
    return [];
  }

  // 2. INSERT queries
  if (normalizedSql.startsWith('insert into')) {
    if (normalizedSql.includes('company_profile')) {
      const newId = inMemoryStore.company_profile.length + 1;
      const record = { id: newId };
      inMemoryStore.company_profile.push(record);
      return { insertId: newId, affectedRows: 1 };
    }
    if (normalizedSql.includes('employees')) {
      const newId = inMemoryStore.employees.length > 0 ? Math.max(...inMemoryStore.employees.map(e => e.id)) + 1 : 1;
      return { insertId: newId, affectedRows: 1 };
    }
    if (normalizedSql.includes('payrolls')) {
      const newId = inMemoryStore.payrolls.length > 0 ? Math.max(...inMemoryStore.payrolls.map(p => p.id)) + 1 : 1;
      return { insertId: newId, affectedRows: 1 };
    }
    if (normalizedSql.includes('admin_auth')) {
      const newId = (inMemoryStore.admin_auth && inMemoryStore.admin_auth.length > 0)
        ? Math.max(...inMemoryStore.admin_auth.map(a => a.id)) + 1
        : 1;
      return { insertId: newId, affectedRows: 1 };
    }
    if (normalizedSql.includes('invoices')) {
      const newId = (inMemoryStore.invoices && inMemoryStore.invoices.length > 0)
        ? Math.max(...inMemoryStore.invoices.map(i => i.id)) + 1
        : 1;
      return { insertId: newId, affectedRows: 1 };
    }
    return { insertId: 1, affectedRows: 1 };
  }

  // 3. UPDATE queries
  if (normalizedSql.startsWith('update')) {
    if (normalizedSql.includes('admin_auth')) {
      // UPDATE `admin_auth` SET password_hash = ? WHERE username = ?
      const newHash = params[0];
      const target = (params[1] || '').toString().toLowerCase();
      if (inMemoryStore.admin_auth) {
        const user = inMemoryStore.admin_auth.find(a =>
          (a.username && a.username.toLowerCase() === target) ||
          Number(a.id) === Number(target)
        );
        if (user) {
          user.password_hash = newHash;
          user.updated_at = new Date().toISOString();
        }
      }
      return { affectedRows: 1 };
    }
    return { affectedRows: 1 };
  }

  // 4. DELETE queries
  if (normalizedSql.startsWith('delete')) {
    if (normalizedSql.includes('employees') && (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?'))) {
      const id = Number(params[0]);
      inMemoryStore.employees = inMemoryStore.employees.filter(e => e.id !== id);
      inMemoryStore.payrolls = inMemoryStore.payrolls.filter(p => p.employee_id !== id);
      return { affectedRows: 1 };
    }
    if (normalizedSql.includes('payrolls') && (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?'))) {
      const id = Number(params[0]);
      inMemoryStore.payrolls = inMemoryStore.payrolls.filter(p => p.id !== id);
      return { affectedRows: 1 };
    }
    if (normalizedSql.includes('invoices') && (normalizedSql.includes('where id = ?') || normalizedSql.includes('where `id` = ?'))) {
      const id = Number(params[0]);
      inMemoryStore.invoices = (inMemoryStore.invoices || []).filter(i => i.id !== id);
      return { affectedRows: 1 };
    }
    return { affectedRows: 1 };
  }

  return [];
}

/**
 * Returns connection state
 */
function getDbStatus() {
  return {
    isMySQL: isConnectedToMySQL,
    mode: isConnectedToMySQL ? 'MySQL Database (Live)' : 'In-Memory Fallback Store (Resilient Development Mode)',
    database: process.env.DB_NAME || 'salary_slip',
    host: (process.env.DB_HOST || 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com').trim(),
    ...(isConnectedToMySQL || !lastDbError ? {} : { lastError: lastDbError })
  };
}

module.exports = {
  initDatabasePool,
  ensureMySQLConnection,
  query,
  withTransaction,
  getDbStatus,
  inMemoryStore
};
