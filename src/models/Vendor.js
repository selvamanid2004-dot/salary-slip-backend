/**
 * @file Vendor.js
 * @description Data access layer for Enhanced Vendor Payment Records.
 * Supports detailed vendor profiles, product/quantity pricing, detailed dates
 * (transaction date, payment date, due date), payment modes/references,
 * installment payment history tracking, and filtering.
 */

const { query, inMemoryStore, getDbStatus } = require('../config/database');
const { waitForDatabaseReady, ensureVendorTables } = require('../config/initDb');

const round2 = (num) => Math.round((Number(num) || 0) * 100) / 100;

function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function cleanDateStr(val) {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  const str = String(val).trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return '';
}

function parsePaymentHistory(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  return list
    .filter(item => item && (Number(item.amount) > 0 || item.date))
    .map((item, idx) => ({
      id: item.id || `pay-${idx + 1}`,
      date: cleanDateStr(item.date) || todayIST(),
      amount: round2(item.amount),
      mode: String(item.mode || 'Bank Transfer').trim() || 'Bank Transfer',
      reference: String(item.reference || '').trim(),
      notes: String(item.notes || '').trim(),
      recorded_at: item.recorded_at || new Date().toISOString()
    }));
}

function derivePaymentStatus(productPrice, advancePaid) {
  const total = round2(productPrice);
  const paid = round2(advancePaid);
  if (total > 0 && paid >= total) return 'Paid';
  if (paid > 0) return 'Partial';
  return 'Pending';
}

function computeDueMeta(dueDate, status) {
  const cleanDue = cleanDateStr(dueDate);
  if (!cleanDue || status === 'Paid') {
    return { is_overdue: false, days_overdue: 0, days_until_due: null };
  }
  const today = new Date(`${todayIST()}T00:00:00Z`);
  const due = new Date(`${cleanDue}T00:00:00Z`);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return { is_overdue: true, days_overdue: Math.abs(diffDays), days_until_due: diffDays };
  }
  return { is_overdue: false, days_overdue: 0, days_until_due: diffDays };
}

async function ensureReady() {
  await waitForDatabaseReady();
  await ensureVendorTables();
}

function normalizeRecord(row) {
  const quantity = row.quantity !== undefined && row.quantity !== null && Number(row.quantity) > 0
    ? round2(row.quantity)
    : 1;
  const rawUnitPrice = round2(row.unit_price);
  const productPrice = round2(row.product_price);
  const unitPrice = rawUnitPrice > 0 ? rawUnitPrice : round2(productPrice / (quantity || 1));

  const paymentHistory = parsePaymentHistory(row.payment_history);
  const advancePaid = round2(row.advance_paid_amount);
  const outstanding = round2(Math.max(0, productPrice - advancePaid));
  const paymentStatus = derivePaymentStatus(productPrice, advancePaid);

  const transactionDate = cleanDateStr(row.transaction_date) || cleanDateStr(row.created_at) || '';
  const latestHistoryDate = paymentHistory.length > 0
    ? paymentHistory.map(p => p.date).filter(Boolean).sort().slice(-1)[0]
    : '';
  const paymentDate = cleanDateStr(row.payment_date) || latestHistoryDate || (advancePaid > 0 ? transactionDate : '');
  const dueDate = cleanDateStr(row.due_date);
  const dueMeta = computeDueMeta(dueDate, paymentStatus);

  return {
    ...row,
    vendor_company: String(row.vendor_company || '').trim(),
    email: String(row.email || '').trim(),
    gst_number: String(row.gst_number || '').trim(),
    bill_reference: String(row.bill_reference || '').trim(),
    quantity,
    unit: String(row.unit || 'Unit').trim() || 'Unit',
    unit_price: unitPrice,
    product_price: productPrice,
    advance_paid_amount: advancePaid,
    outstanding_balance: outstanding,
    transaction_date: transactionDate,
    payment_date: paymentDate,
    due_date: dueDate,
    payment_mode: String(row.payment_mode || 'Bank Transfer').trim() || 'Bank Transfer',
    payment_reference: String(row.payment_reference || '').trim(),
    payment_status: paymentStatus,
    payment_history: paymentHistory,
    notes: String(row.notes || '').trim(),
    is_overdue: dueMeta.is_overdue,
    days_overdue: dueMeta.days_overdue,
    days_until_due: dueMeta.days_until_due
  };
}

class VendorRecordModel {
  static async getAll(filters = {}) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    let records;

    if (isMock) {
      const list = [...(inMemoryStore.vendor_payment_records || [])];
      records = list.sort((a, b) => Number(b.id) - Number(a.id)).map(normalizeRecord);
    } else {
      const rows = await query('SELECT * FROM `vendor_payment_records` ORDER BY id DESC');
      records = (rows || []).map(normalizeRecord);
    }

    const search = String(filters.search || '').trim().toLowerCase();
    const status = String(filters.status || '').trim();
    const paymentMode = String(filters.payment_mode || '').trim();
    const fromDate = cleanDateStr(filters.from_date);
    const toDate = cleanDateStr(filters.to_date);

    return records.filter((rec) => {
      if (search) {
        const haystack = [
          rec.vendor_name,
          rec.vendor_company,
          rec.mobile_number,
          rec.email,
          rec.gst_number,
          rec.bill_reference,
          rec.product_name,
          rec.payment_reference,
          rec.address,
          rec.notes
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      if (status && status !== 'All') {
        if (status === 'Overdue') {
          if (!rec.is_overdue) return false;
        } else if (rec.payment_status !== status) {
          return false;
        }
      }
      if (paymentMode && paymentMode !== 'All' && rec.payment_mode !== paymentMode) {
        return false;
      }
      if (fromDate && (!rec.transaction_date || rec.transaction_date < fromDate)) {
        return false;
      }
      if (toDate && (!rec.transaction_date || rec.transaction_date > toDate)) {
        return false;
      }
      return true;
    });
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

    const quantity = data.quantity !== undefined && Number(data.quantity) > 0 ? round2(data.quantity) : 1;
    const rawUnitPrice = round2(data.unit_price);
    const explicitProductPrice = data.product_price !== undefined && data.product_price !== '' ? round2(data.product_price) : null;
    const productPrice = explicitProductPrice !== null
      ? explicitProductPrice
      : round2(quantity * rawUnitPrice);
    const unitPrice = rawUnitPrice > 0 ? rawUnitPrice : round2(productPrice / (quantity || 1));

    const transactionDate = cleanDateStr(data.transaction_date) || todayIST();
    const dueDate = cleanDateStr(data.due_date);
    const paymentMode = String(data.payment_mode || 'Bank Transfer').trim() || 'Bank Transfer';
    const paymentReference = String(data.payment_reference || '').trim();

    let paymentHistory = parsePaymentHistory(data.payment_history);
    let advancePaid = round2(data.advance_paid_amount);

    if (paymentHistory.length > 0) {
      advancePaid = round2(paymentHistory.reduce((sum, item) => sum + item.amount, 0));
    } else if (advancePaid > 0) {
      const initialPayDate = cleanDateStr(data.payment_date) || transactionDate;
      paymentHistory = [
        {
          id: `pay-${Date.now()}`,
          date: initialPayDate,
          amount: advancePaid,
          mode: paymentMode,
          reference: paymentReference,
          notes: 'Initial / Advance Payment',
          recorded_at: new Date().toISOString()
        }
      ];
    }

    const paymentDate = cleanDateStr(data.payment_date) || (advancePaid > 0 ? transactionDate : '');
    const outstandingBalance = round2(Math.max(0, productPrice - advancePaid));
    const paymentStatus = derivePaymentStatus(productPrice, advancePaid);

    const record = {
      vendor_name: String(data.vendor_name || '').trim(),
      vendor_company: String(data.vendor_company || '').trim(),
      mobile_number: String(data.mobile_number || '').trim(),
      email: String(data.email || '').trim(),
      gst_number: String(data.gst_number || '').trim().toUpperCase(),
      address: String(data.address || '').trim(),
      bill_reference: String(data.bill_reference || '').trim(),
      product_name: String(data.product_name || '').trim(),
      quantity,
      unit: String(data.unit || 'Unit').trim() || 'Unit',
      unit_price: unitPrice,
      product_price: productPrice,
      advance_paid_amount: advancePaid,
      outstanding_balance: outstandingBalance,
      transaction_date: transactionDate,
      payment_date: paymentDate,
      due_date: dueDate,
      payment_mode: paymentMode,
      payment_reference: paymentReference,
      payment_status: paymentStatus,
      payment_history: JSON.stringify(paymentHistory),
      notes: String(data.notes || '').trim(),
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
        vendor_name, vendor_company, mobile_number, email, gst_number, address,
        bill_reference, product_name, quantity, unit, unit_price, product_price,
        advance_paid_amount, outstanding_balance,
        transaction_date, payment_date, due_date,
        payment_mode, payment_reference, payment_status, payment_history, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.vendor_name,
        record.vendor_company,
        record.mobile_number,
        record.email,
        record.gst_number,
        record.address,
        record.bill_reference,
        record.product_name,
        record.quantity,
        record.unit,
        record.unit_price,
        record.product_price,
        record.advance_paid_amount,
        record.outstanding_balance,
        record.transaction_date,
        record.payment_date,
        record.due_date,
        record.payment_mode,
        record.payment_reference,
        record.payment_status,
        record.payment_history,
        record.notes
      ]
    );
    return this.getById(result.insertId);
  }

  static async update(id, data) {
    await ensureReady();
    const existing = await this.getById(id);
    if (!existing) return null;

    const quantity = data.quantity !== undefined && Number(data.quantity) > 0 ? round2(data.quantity) : existing.quantity;
    const rawUnitPrice = data.unit_price !== undefined ? round2(data.unit_price) : existing.unit_price;
    const productPrice = data.product_price !== undefined
      ? round2(data.product_price)
      : (data.quantity !== undefined || data.unit_price !== undefined
        ? round2(quantity * rawUnitPrice)
        : existing.product_price);
    const unitPrice = data.unit_price !== undefined
      ? rawUnitPrice
      : round2(productPrice / (quantity || 1));

    const transactionDate = data.transaction_date !== undefined
      ? (cleanDateStr(data.transaction_date) || existing.transaction_date)
      : existing.transaction_date;
    const dueDate = data.due_date !== undefined ? cleanDateStr(data.due_date) : existing.due_date;
    const paymentMode = data.payment_mode !== undefined ? (String(data.payment_mode || 'Bank Transfer').trim() || 'Bank Transfer') : existing.payment_mode;
    const paymentReference = data.payment_reference !== undefined ? String(data.payment_reference || '').trim() : existing.payment_reference;

    let paymentHistory = data.payment_history !== undefined
      ? parsePaymentHistory(data.payment_history)
      : existing.payment_history;

    let advancePaid;
    if (data.payment_history !== undefined) {
      advancePaid = round2(paymentHistory.reduce((sum, item) => sum + item.amount, 0));
    } else if (data.advance_paid_amount !== undefined) {
      advancePaid = round2(data.advance_paid_amount);
      if (paymentHistory.length === 0 && advancePaid > 0) {
        paymentHistory = [{
          id: `pay-${Date.now()}`,
          date: cleanDateStr(data.payment_date) || existing.payment_date || transactionDate || todayIST(),
          amount: advancePaid,
          mode: paymentMode,
          reference: paymentReference,
          notes: 'Updated Payment Entry',
          recorded_at: new Date().toISOString()
        }];
      } else if (paymentHistory.length === 1 && advancePaid >= 0) {
        paymentHistory = [{
          ...paymentHistory[0],
          amount: advancePaid,
          date: cleanDateStr(data.payment_date) || paymentHistory[0].date || transactionDate,
          mode: paymentMode,
          reference: paymentReference
        }].filter(item => item.amount > 0);
      }
    } else {
      advancePaid = existing.advance_paid_amount;
    }

    const paymentDate = data.payment_date !== undefined
      ? cleanDateStr(data.payment_date)
      : (existing.payment_date || (advancePaid > 0 ? transactionDate : ''));
    const outstandingBalance = round2(Math.max(0, productPrice - advancePaid));
    const paymentStatus = derivePaymentStatus(productPrice, advancePaid);

    const merged = {
      vendor_name: data.vendor_name !== undefined ? String(data.vendor_name).trim() : existing.vendor_name,
      vendor_company: data.vendor_company !== undefined ? String(data.vendor_company || '').trim() : existing.vendor_company,
      mobile_number: data.mobile_number !== undefined ? String(data.mobile_number).trim() : existing.mobile_number,
      email: data.email !== undefined ? String(data.email || '').trim() : existing.email,
      gst_number: data.gst_number !== undefined ? String(data.gst_number || '').trim().toUpperCase() : existing.gst_number,
      address: data.address !== undefined ? String(data.address).trim() : existing.address,
      bill_reference: data.bill_reference !== undefined ? String(data.bill_reference || '').trim() : existing.bill_reference,
      product_name: data.product_name !== undefined ? String(data.product_name).trim() : existing.product_name,
      quantity,
      unit: data.unit !== undefined ? (String(data.unit || 'Unit').trim() || 'Unit') : existing.unit,
      unit_price: unitPrice,
      product_price: productPrice,
      advance_paid_amount: advancePaid,
      outstanding_balance: outstandingBalance,
      transaction_date: transactionDate,
      payment_date: paymentDate,
      due_date: dueDate,
      payment_mode: paymentMode,
      payment_reference: paymentReference,
      payment_status: paymentStatus,
      payment_history: JSON.stringify(paymentHistory),
      notes: data.notes !== undefined ? String(data.notes || '').trim() : existing.notes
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
        vendor_name = ?, vendor_company = ?, mobile_number = ?, email = ?, gst_number = ?, address = ?,
        bill_reference = ?, product_name = ?, quantity = ?, unit = ?, unit_price = ?, product_price = ?,
        advance_paid_amount = ?, outstanding_balance = ?,
        transaction_date = ?, payment_date = ?, due_date = ?,
        payment_mode = ?, payment_reference = ?, payment_status = ?, payment_history = ?, notes = ?
      WHERE id = ?`,
      [
        merged.vendor_name,
        merged.vendor_company,
        merged.mobile_number,
        merged.email,
        merged.gst_number,
        merged.address,
        merged.bill_reference,
        merged.product_name,
        merged.quantity,
        merged.unit,
        merged.unit_price,
        merged.product_price,
        merged.advance_paid_amount,
        merged.outstanding_balance,
        merged.transaction_date,
        merged.payment_date,
        merged.due_date,
        merged.payment_mode,
        merged.payment_reference,
        merged.payment_status,
        merged.payment_history,
        merged.notes,
        Number(id)
      ]
    );
    return this.getById(id);
  }

  static async addPayment(id, paymentData) {
    await ensureReady();
    const existing = await this.getById(id);
    if (!existing) return null;

    const amount = round2(paymentData.amount);
    const payDate = cleanDateStr(paymentData.date) || todayIST();
    const mode = String(paymentData.mode || existing.payment_mode || 'Bank Transfer').trim() || 'Bank Transfer';
    const reference = String(paymentData.reference || '').trim();
    const notes = String(paymentData.notes || '').trim() || 'Installment Payment';

    let history = Array.isArray(existing.payment_history) ? [...existing.payment_history] : [];
    // Preserve prior paid amount if record predated payment_history
    if (history.length === 0 && existing.advance_paid_amount > 0) {
      history.push({
        id: `pay-initial-${existing.id}`,
        date: existing.payment_date || existing.transaction_date || todayIST(),
        amount: round2(existing.advance_paid_amount),
        mode: existing.payment_mode || 'Bank Transfer',
        reference: existing.payment_reference || '',
        notes: 'Previous Advance Paid',
        recorded_at: existing.created_at || new Date().toISOString()
      });
    }

    history.push({
      id: `pay-${Date.now()}`,
      date: payDate,
      amount,
      mode,
      reference,
      notes,
      recorded_at: new Date().toISOString()
    });

    const totalPaid = round2(history.reduce((sum, item) => sum + round2(item.amount), 0));
    const latestDate = history.map(item => item.date).filter(Boolean).sort().slice(-1)[0] || payDate;

    return this.update(id, {
      advance_paid_amount: totalPaid,
      payment_date: latestDate,
      payment_mode: mode,
      payment_reference: reference || existing.payment_reference,
      payment_history: history
    });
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
