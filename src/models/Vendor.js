/**
 * @file Vendor.js
 * @description Simple data access layer for Vendor Payment Records.
 * Stores only: Vendor Name, Mobile Number, Address, Product Name, Product Price,
 * Advance Paid Amount, and Outstanding Balance.
 */

const { query, inMemoryStore, getDbStatus } = require('../config/database');
const { waitForDatabaseReady, ensureVendorTables } = require('../config/initDb');

const round2 = (num) => Math.round((Number(num) || 0) * 100) / 100;

async function ensureReady() {
  await waitForDatabaseReady();
  await ensureVendorTables();
}

function normalizeRecord(row) {
  const productPrice = round2(row.product_price);
  const advancePaid = round2(row.advance_paid_amount);
  const outstanding = round2(
    row.outstanding_balance !== undefined && row.outstanding_balance !== null
      ? row.outstanding_balance
      : Math.max(0, productPrice - advancePaid)
  );
  return {
    ...row,
    product_price: productPrice,
    advance_paid_amount: advancePaid,
    outstanding_balance: outstanding
  };
}

class VendorRecordModel {
  static async getAll() {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const list = [...(inMemoryStore.vendor_payment_records || [])];
      return list.sort((a, b) => Number(b.id) - Number(a.id)).map(normalizeRecord);
    }
    const rows = await query('SELECT * FROM `vendor_payment_records` ORDER BY id DESC');
    return (rows || []).map(normalizeRecord);
  }

  static async getById(id) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const found = (inMemoryStore.vendor_payment_records || []).find(r => Number(r.id) === Number(id));
      return found ? normalizeRecord(found) : null;
    }
    const rows = await query('SELECT * FROM `vendor_payment_records` WHERE id = ? LIMIT 1', [Number(id)]);
    return rows && rows.length > 0 ? normalizeRecord(rows[0]) : null;
  }

  static async create(data) {
    await ensureReady();
    const productPrice = round2(data.product_price);
    const advancePaid = round2(data.advance_paid_amount);
    const outstandingBalance = round2(Math.max(0, productPrice - advancePaid));

    const record = {
      vendor_name: String(data.vendor_name || '').trim(),
      mobile_number: String(data.mobile_number || '').trim(),
      address: String(data.address || '').trim(),
      product_name: String(data.product_name || '').trim(),
      product_price: productPrice,
      advance_paid_amount: advancePaid,
      outstanding_balance: outstandingBalance,
      created_at: new Date().toISOString()
    };

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      if (!inMemoryStore.vendor_payment_records) inMemoryStore.vendor_payment_records = [];
      const newId = inMemoryStore.vendor_payment_records.length > 0
        ? Math.max(...inMemoryStore.vendor_payment_records.map(r => r.id)) + 1
        : 1;
      const saved = { id: newId, ...record };
      inMemoryStore.vendor_payment_records.push(saved);
      return normalizeRecord(saved);
    }

    const result = await query(
      `INSERT INTO \`vendor_payment_records\` (
        vendor_name, mobile_number, address, product_name,
        product_price, advance_paid_amount, outstanding_balance
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        record.vendor_name,
        record.mobile_number,
        record.address,
        record.product_name,
        record.product_price,
        record.advance_paid_amount,
        record.outstanding_balance
      ]
    );
    return this.getById(result.insertId);
  }

  static async update(id, data) {
    await ensureReady();
    const existing = await this.getById(id);
    if (!existing) return null;

    const productPrice = data.product_price !== undefined ? round2(data.product_price) : existing.product_price;
    const advancePaid = data.advance_paid_amount !== undefined ? round2(data.advance_paid_amount) : existing.advance_paid_amount;
    const outstandingBalance = round2(Math.max(0, productPrice - advancePaid));

    const merged = {
      vendor_name: data.vendor_name !== undefined ? String(data.vendor_name).trim() : existing.vendor_name,
      mobile_number: data.mobile_number !== undefined ? String(data.mobile_number).trim() : existing.mobile_number,
      address: data.address !== undefined ? String(data.address).trim() : existing.address,
      product_name: data.product_name !== undefined ? String(data.product_name).trim() : existing.product_name,
      product_price: productPrice,
      advance_paid_amount: advancePaid,
      outstanding_balance: outstandingBalance
    };

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const idx = (inMemoryStore.vendor_payment_records || []).findIndex(r => Number(r.id) === Number(id));
      if (idx !== -1) {
        inMemoryStore.vendor_payment_records[idx] = {
          ...inMemoryStore.vendor_payment_records[idx],
          ...merged,
          updated_at: new Date().toISOString()
        };
      }
      return this.getById(id);
    }

    await query(
      `UPDATE \`vendor_payment_records\` SET
        vendor_name = ?, mobile_number = ?, address = ?, product_name = ?,
        product_price = ?, advance_paid_amount = ?, outstanding_balance = ?
      WHERE id = ?`,
      [
        merged.vendor_name,
        merged.mobile_number,
        merged.address,
        merged.product_name,
        merged.product_price,
        merged.advance_paid_amount,
        merged.outstanding_balance,
        Number(id)
      ]
    );
    return this.getById(id);
  }

  static async delete(id) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.vendor_payment_records = (inMemoryStore.vendor_payment_records || []).filter(r => Number(r.id) !== Number(id));
      return true;
    }
    await query('DELETE FROM `vendor_payment_records` WHERE id = ?', [Number(id)]);
    return true;
  }
}

module.exports = VendorRecordModel;
