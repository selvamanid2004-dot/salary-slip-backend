/**
 * @file backupDb.js
 * @description Exports every table from the live MySQL/TiDB Cloud database into
 * a timestamped local backup folder under `<project-root>/backups/`.
 * Preserves binary LONGBLOB columns (e.g., vendor_bills) via Base64 encoding.
 */

const fs = require('fs');
const path = require('path');
const { initializeDatabase } = require('../src/config/initDb');
const { query, getDbStatus } = require('../src/config/database');

const TABLES = [
  'company_profile',
  'employees',
  'payrolls',
  'invoices',
  'vendor_payment_records',
  'vendor_bills',
  'vehicles',
  'vehicle_images',
  'admin_auth',
  'system_meta'
];

function serializeRow(row) {
  const out = {};
  for (const [key, val] of Object.entries(row || {})) {
    if (Buffer.isBuffer(val)) {
      out[key] = { __type: 'Buffer', base64: val.toString('base64') };
    } else if (val instanceof Date) {
      out[key] = val.toISOString();
    } else {
      out[key] = val;
    }
  }
  return out;
}

async function runBackup() {
  await initializeDatabase();
  const status = getDbStatus();
  if (!status.isMySQL) {
    throw new Error('Cannot run cloud backup: MySQL/TiDB connection is currently offline.');
  }

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const backupDir = path.resolve(__dirname, '../../backups', `backup-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const manifest = {
    created_at: now.toISOString(),
    database: status.database,
    host: status.host,
    tables: {}
  };

  for (const table of TABLES) {
    try {
      const rows = await query(`SELECT * FROM \`${table}\``);
      const serialized = (rows || []).map(serializeRow);
      fs.writeFileSync(
        path.join(backupDir, `${table}.json`),
        JSON.stringify(serialized, null, 2),
        'utf8'
      );
      manifest.tables[table] = serialized.length;
    } catch (err) {
      manifest.tables[table] = `ERROR: ${err.message}`;
    }
  }

  fs.writeFileSync(
    path.join(backupDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );

  console.log('====================================================');
  console.log('Database Backup Completed Successfully!');
  console.log('Folder:', backupDir);
  console.log('Row Counts:', manifest.tables);
  console.log('====================================================');
}

runBackup()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Backup failed:', err.message);
    process.exit(1);
  });
