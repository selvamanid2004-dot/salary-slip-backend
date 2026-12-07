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

function derivePaymentStatus(finalTotal, advancePaid) {
  const total = round2(finalTotal);
  const paid = round2(advancePaid);
  if (total > 0 && paid >= total) return 'Paid';
  if (paid > 0) return 'Partial';
  return 'Pending';
}

function computeGstTotals(productPrice, gstEnabledInput, gstPercentageInput) {
  const basePrice = round2(Math.max(0, Number(productPrice) || 0));
  const gstEnabled = Boolean(
    gstEnabledInput === true ||
    gstEnabledInput === 1 ||
    gstEnabledInput === '1' ||
    String(gstEnabledInput).toLowerCase() === 'true'
  );
  const rawPct = Math.max(0, round2(Number(gstPercentageInput) || 0));
  const gstPercentage = gstEnabled ? rawPct : 0;
  const gstAmount = gstEnabled ? round2((basePrice * gstPercentage) / 100) : 0;
  const finalTotal = round2(basePrice + gstAmount);
  return { gstEnabled, gstPercentage, gstAmount, finalTotal };
}

function reconcilePaymentHistory(existingHistory, targetPaid, payDate, mode, reference) {
  const target = round2(Math.max(0, targetPaid));
  if (target <= 0) return [];
  const list = Array.isArray(existingHistory) ? existingHistory.map(item => ({ ...item })) : [];
  if (list.length === 0) {
    return [{
      id: `pay-${Date.now()}`,
      date: payDate || todayIST(),
      amount: target,
      mode: mode || 'Bank Transfer',
      reference: reference || '',
      notes: 'Advance / Paid Entry',
      recorded_at: new Date().toISOString()
    }];
  }
  if (list.length === 1) {
    return [{
      ...list[0],
      amount: target,
      date: payDate || list[0].date || todayIST(),
      mode: mode || list[0].mode || 'Bank Transfer',
      reference: reference !== undefined ? reference : list[0].reference
    }];
  }

  const currentSum = round2(list.reduce((sum, item) => sum + round2(item.amount), 0));
  if (currentSum === target) return list;
  if (target > currentSum) {
    return [
      ...list,
      {
        id: `pay-${Date.now()}`,
        date: payDate || todayIST(),
        amount: round2(target - currentSum),
        mode: mode || 'Bank Transfer',
        reference: reference || '',
        notes: 'Updated Payment Adjustment',
        recorded_at: new Date().toISOString()
      }
    ];
  }

  // Trim excess from tail while preserving chronological entries
  let remaining = target;
  const adjusted = [];
  for (const item of list) {
    if (remaining <= 0) break;
    const amt = round2(item.amount);
    if (amt <= remaining) {
      adjusted.push({ ...item, amount: amt });
      remaining = round2(remaining - amt);
    } else {
      adjusted.push({ ...item, amount: remaining });
      remaining = 0;
    }
  }
  return adjusted;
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

  const { gstEnabled, gstPercentage, gstAmount, finalTotal } = computeGstTotals(
    productPrice,
    row.gst_enabled,
    row.gst_percentage
  );

  const paymentHistory = parsePaymentHistory(row.payment_history);
  const advancePaid = round2(row.advance_paid_amount);
  const outstanding = round2(Math.max(0, finalTotal - advancePaid));
  const paymentStatus = derivePaymentStatus(finalTotal, advancePaid);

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
    gst_enabled: gstEnabled,
    gst_percentage: gstPercentage,
    gst_amount: gstAmount,
    final_total: finalTotal,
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

const path = require('path');

const MAX_BILL_BYTES = 10 * 1024 * 1024; // 10 MB per uploaded file

function sanitizeFileName(name) {
  const base = path.basename(String(name || 'document').trim());
  const cleaned = base.replace(/[^\w.\-() ]+/g, '_').replace(/^\.+/, '');
  return cleaned || 'vendor_bill';
}

function detectAllowedFileType(buffer, declaredMime, fileName) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  const isPdfMagic = buffer.slice(0, 4).toString('ascii') === '%PDF';
  const isPngMagic =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isJpgMagic = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  const ext = path.extname(String(fileName || '')).toLowerCase();
  const mime = String(declaredMime || '').toLowerCase().trim();

  if (isPdfMagic && (ext === '.pdf' || mime === 'application/pdf' || !mime)) {
    return 'application/pdf';
  }
  if (isPngMagic && (ext === '.png' || mime === 'image/png' || !mime)) {
    return 'image/png';
  }
  if (isJpgMagic && (ext === '.jpg' || ext === '.jpeg' || mime === 'image/jpeg' || mime === 'image/jpg' || !mime)) {
    return 'image/jpeg';
  }
  return null;
}

function parseAndValidateBillPayload(item) {
  const fileName = sanitizeFileName(item?.file_name || item?.fileName);
  const billDate = cleanDateStr(item?.bill_date || item?.billDate) || todayIST();
  const billReference = String(item?.bill_reference || item?.billReference || '').trim();
  const notes = String(item?.notes || '').trim();

  if (!billReference) {
    const err = new Error(`Bill Reference Number is required for "${fileName}".`);
    err.status = 400;
    throw err;
  }

  let rawData = String(item?.file_data || item?.fileData || '').trim();
  let declaredMime = String(item?.mime_type || item?.mimeType || '').trim();

  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/s.exec(rawData);
  if (dataUrlMatch) {
    declaredMime = declaredMime || dataUrlMatch[1];
    rawData = dataUrlMatch[2];
  }

  if (!rawData) {
    const err = new Error(`File content is missing for "${fileName}".`);
    err.status = 400;
    throw err;
  }

  const buffer = Buffer.from(rawData.replace(/\s+/g, ''), 'base64');
  if (!buffer || buffer.length === 0) {
    const err = new Error(`Uploaded file "${fileName}" is empty.`);
    err.status = 400;
    throw err;
  }
  if (buffer.length > MAX_BILL_BYTES) {
    const err = new Error(`"${fileName}" exceeds the 10 MB maximum file size.`);
    err.status = 400;
    throw err;
  }

  const verifiedMime = detectAllowedFileType(buffer, declaredMime, fileName);
  if (!verifiedMime) {
    const err = new Error(`"${fileName}" is not a valid PDF, JPG, JPEG, or PNG document.`);
    err.status = 400;
    throw err;
  }

  return {
    file_name: fileName,
    mime_type: verifiedMime,
    file_size: buffer.length,
    bill_date: billDate,
    bill_reference: billReference,
    notes,
    file_data: buffer
  };
}

function normalizeBillMeta(row) {
  return {
    id: Number(row.id),
    vendor_record_id: Number(row.vendor_record_id),
    file_name: String(row.file_name || 'document'),
    mime_type: String(row.mime_type || 'application/octet-stream'),
    file_size: Number(row.file_size) || 0,
    bill_date: cleanDateStr(row.bill_date),
    bill_reference: String(row.bill_reference || '').trim(),
    notes: String(row.notes || '').trim(),
    created_at: row.created_at
  };
}

class VendorRecordModel {
  static async getAll(filters = {}) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    let records;
    const billsByVendorId = new Map();

    if (isMock) {
      const list = [...(inMemoryStore.vendor_payment_records || [])];
      records = list.sort((a, b) => Number(b.id) - Number(a.id)).map(normalizeRecord);
      for (const b of (inMemoryStore.vendor_bills || [])) {
        const key = Number(b.vendor_record_id);
        if (!billsByVendorId.has(key)) billsByVendorId.set(key, []);
        billsByVendorId.get(key).push(normalizeBillMeta(b));
      }
    } else {
      const [rows, billRows] = await Promise.all([
        query('SELECT * FROM `vendor_payment_records` ORDER BY id DESC'),
        query(
          'SELECT id, vendor_record_id, file_name, mime_type, file_size, bill_date, bill_reference, notes, created_at FROM `vendor_bills` ORDER BY bill_date DESC, id DESC'
        )
      ]);
      for (const b of (billRows || [])) {
        const key = Number(b.vendor_record_id);
        if (!billsByVendorId.has(key)) billsByVendorId.set(key, []);
        billsByVendorId.get(key).push(normalizeBillMeta(b));
      }
      records = (rows || []).map(normalizeRecord);
    }

    records = records.map((rec) => {
      const bills = billsByVendorId.get(Number(rec.id)) || [];
      return { ...rec, bills, bill_count: bills.length };
    });

    const search = String(filters.search || '').trim().toLowerCase();
    const status = String(filters.status || '').trim();
    const paymentMode = String(filters.payment_mode || '').trim();
    const fromDate = cleanDateStr(filters.from_date);
    const toDate = cleanDateStr(filters.to_date);

    return records.filter((rec) => {
      if (search) {
        const billSearchTerms = (rec.bills || [])
          .map(b => `${b.file_name} ${b.bill_reference} ${b.bill_date}`)
          .join(' ');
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
          rec.notes,
          billSearchTerms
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
      if (!found) return null;
      const bills = (inMemoryStore.vendor_bills || [])
        .filter(b => Number(b.vendor_record_id) === Number(id))
        .map(normalizeBillMeta);
      return { ...normalizeRecord(found), bills, bill_count: bills.length };
    }
    const rows = await query('SELECT * FROM `vendor_payment_records` WHERE id = ? LIMIT 1', [Number(id)]);
    if (!rows || rows.length === 0) return null;
    const bills = await this.getBills(id);
    return { ...normalizeRecord(rows[0]), bills, bill_count: bills.length };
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

    const { gstEnabled, gstPercentage, gstAmount, finalTotal } = computeGstTotals(
      productPrice,
      data.gst_enabled,
      data.gst_percentage
    );

    const paymentDate = cleanDateStr(data.payment_date) || (advancePaid > 0 ? transactionDate : '');
    const outstandingBalance = round2(Math.max(0, finalTotal - advancePaid));
    const paymentStatus = derivePaymentStatus(finalTotal, advancePaid);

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
      gst_enabled: gstEnabled ? 1 : 0,
      gst_percentage: gstPercentage,
      gst_amount: gstAmount,
      final_total: finalTotal,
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
        gst_enabled, gst_percentage, gst_amount, final_total,
        advance_paid_amount, outstanding_balance,
        transaction_date, payment_date, due_date,
        payment_mode, payment_reference, payment_status, payment_history, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        record.gst_enabled,
        record.gst_percentage,
        record.gst_amount,
        record.final_total,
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

    const gstEnabledInput = data.gst_enabled !== undefined ? data.gst_enabled : existing.gst_enabled;
    const gstPctInput = data.gst_percentage !== undefined ? data.gst_percentage : existing.gst_percentage;
    const { gstEnabled, gstPercentage, gstAmount, finalTotal } = computeGstTotals(
      productPrice,
      gstEnabledInput,
      gstPctInput
    );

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
      paymentHistory = reconcilePaymentHistory(
        paymentHistory,
        advancePaid,
        cleanDateStr(data.payment_date) || existing.payment_date || transactionDate || todayIST(),
        paymentMode,
        paymentReference
      );
    } else {
      advancePaid = existing.advance_paid_amount;
    }

    const paymentDate = data.payment_date !== undefined
      ? cleanDateStr(data.payment_date)
      : (existing.payment_date || (advancePaid > 0 ? transactionDate : ''));
    const outstandingBalance = round2(Math.max(0, finalTotal - advancePaid));
    const paymentStatus = derivePaymentStatus(finalTotal, advancePaid);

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
      gst_enabled: gstEnabled ? 1 : 0,
      gst_percentage: gstPercentage,
      gst_amount: gstAmount,
      final_total: finalTotal,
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
        gst_enabled = ?, gst_percentage = ?, gst_amount = ?, final_total = ?,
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
        merged.gst_enabled,
        merged.gst_percentage,
        merged.gst_amount,
        merged.final_total,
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

  static async getBills(vendorRecordId) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      return (inMemoryStore.vendor_bills || [])
        .filter(b => Number(b.vendor_record_id) === Number(vendorRecordId))
        .sort((a, b) => Number(b.id) - Number(a.id))
        .map(normalizeBillMeta);
    }
    const rows = await query(
      'SELECT id, vendor_record_id, file_name, mime_type, file_size, bill_date, bill_reference, notes, created_at FROM `vendor_bills` WHERE vendor_record_id = ? ORDER BY bill_date DESC, id DESC',
      [Number(vendorRecordId)]
    );
    return (rows || []).map(normalizeBillMeta);
  }

  static async addBills(vendorRecordId, billsInput) {
    await ensureReady();
    const existing = await this.getById(vendorRecordId);
    if (!existing) return null;

    const rawList = Array.isArray(billsInput) ? billsInput : [billsInput];
    if (rawList.length === 0) {
      const err = new Error('Please select at least one bill file to upload.');
      err.status = 400;
      throw err;
    }

    const parsedBills = rawList.map(parseAndValidateBillPayload);
    const isMock = !getDbStatus().isMySQL;
    const savedBills = [];

    if (isMock) {
      if (!inMemoryStore.vendor_bills) inMemoryStore.vendor_bills = [];
      for (const bill of parsedBills) {
        const nextId = inMemoryStore.vendor_bills.length > 0
          ? Math.max(...inMemoryStore.vendor_bills.map(b => Number(b.id))) + 1
          : 1;
        const row = {
          id: nextId,
          vendor_record_id: Number(vendorRecordId),
          ...bill,
          created_at: new Date().toISOString()
        };
        inMemoryStore.vendor_bills.push(row);
        savedBills.push(normalizeBillMeta(row));
      }
      return savedBills;
    }

    for (const bill of parsedBills) {
      const result = await query(
        `INSERT INTO \`vendor_bills\` (
          vendor_record_id, file_name, mime_type, file_size,
          bill_date, bill_reference, notes, file_data
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(vendorRecordId),
          bill.file_name,
          bill.mime_type,
          bill.file_size,
          bill.bill_date,
          bill.bill_reference,
          bill.notes,
          bill.file_data
        ]
      );
      const insertedRows = await query(
        'SELECT id, vendor_record_id, file_name, mime_type, file_size, bill_date, bill_reference, notes, created_at FROM `vendor_bills` WHERE id = ? LIMIT 1',
        [result.insertId]
      );
      if (insertedRows && insertedRows.length > 0) {
        savedBills.push(normalizeBillMeta(insertedRows[0]));
      }
    }

    return savedBills;
  }

  static async getBillFile(vendorRecordId, billId) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const found = (inMemoryStore.vendor_bills || []).find(
        b => Number(b.id) === Number(billId) && Number(b.vendor_record_id) === Number(vendorRecordId)
      );
      if (!found) return null;
      const base64Data = Buffer.isBuffer(found.file_data)
        ? found.file_data.toString('base64')
        : String(found.file_data || '');
      return {
        ...normalizeBillMeta(found),
        file_data: base64Data
      };
    }

    const rows = await query(
      'SELECT * FROM `vendor_bills` WHERE id = ? AND vendor_record_id = ? LIMIT 1',
      [Number(billId), Number(vendorRecordId)]
    );
    if (!rows || rows.length === 0) return null;
    const row = rows[0];
    const base64Data = Buffer.isBuffer(row.file_data)
      ? row.file_data.toString('base64')
      : Buffer.from(row.file_data || '').toString('base64');

    return {
      ...normalizeBillMeta(row),
      file_data: base64Data
    };
  }

  static async updateBill(vendorRecordId, billId, billData) {
    await ensureReady();
    const billDate = cleanDateStr(billData?.bill_date) || todayIST();
    const billReference = String(billData?.bill_reference || '').trim();
    const notes = String(billData?.notes || '').trim();

    if (!billReference) {
      const err = new Error('Bill Reference Number is required.');
      err.status = 400;
      throw err;
    }

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const idx = (inMemoryStore.vendor_bills || []).findIndex(
        b => Number(b.id) === Number(billId) && Number(b.vendor_record_id) === Number(vendorRecordId)
      );
      if (idx === -1) return null;
      inMemoryStore.vendor_bills[idx] = {
        ...inMemoryStore.vendor_bills[idx],
        bill_date: billDate,
        bill_reference: billReference,
        notes
      };
      return normalizeBillMeta(inMemoryStore.vendor_bills[idx]);
    }

    const existing = await query(
      'SELECT id FROM `vendor_bills` WHERE id = ? AND vendor_record_id = ? LIMIT 1',
      [Number(billId), Number(vendorRecordId)]
    );
    if (!existing || existing.length === 0) return null;

    await query(
      'UPDATE `vendor_bills` SET bill_date = ?, bill_reference = ?, notes = ? WHERE id = ? AND vendor_record_id = ?',
      [billDate, billReference, notes, Number(billId), Number(vendorRecordId)]
    );

    const updated = await query(
      'SELECT id, vendor_record_id, file_name, mime_type, file_size, bill_date, bill_reference, notes, created_at FROM `vendor_bills` WHERE id = ? LIMIT 1',
      [Number(billId)]
    );
    return updated && updated.length > 0 ? normalizeBillMeta(updated[0]) : null;
  }

  static async deleteBill(vendorRecordId, billId) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const before = (inMemoryStore.vendor_bills || []).length;
      inMemoryStore.vendor_bills = (inMemoryStore.vendor_bills || []).filter(
        b => !(Number(b.id) === Number(billId) && Number(b.vendor_record_id) === Number(vendorRecordId))
      );
      return inMemoryStore.vendor_bills.length < before;
    }

    const result = await query(
      'DELETE FROM `vendor_bills` WHERE id = ? AND vendor_record_id = ?',
      [Number(billId), Number(vendorRecordId)]
    );
    return (result?.affectedRows || 0) > 0;
  }

  static async delete(id) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.vendor_bills = (inMemoryStore.vendor_bills || []).filter(b => Number(b.vendor_record_id) !== Number(id));
      inMemoryStore.vendor_payment_records = (inMemoryStore.vendor_payment_records || []).filter(r => Number(r.id) !== Number(id));
      return true;
    }
    await query('DELETE FROM `vendor_bills` WHERE vendor_record_id = ?', [Number(id)]);
    await query('DELETE FROM `vendor_payment_records` WHERE id = ?', [Number(id)]);
    return true;
  }
}

module.exports = VendorRecordModel;
