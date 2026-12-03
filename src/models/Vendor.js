/**
 * @file Vendor.js
 * @description Data access layer for Vendor Management and Vendor Payment History.
 * Supports MySQL / TiDB and resilient in-memory fallback storage.
 */

const { query, inMemoryStore, getDbStatus } = require('../config/database');
const { waitForDatabaseReady, ensureVendorTables } = require('../config/initDb');

const round2 = (num) => Math.round((Number(num) || 0) * 100) / 100;

function computeVendorSummary(vendor, payments = []) {
  const totalPayable = round2(vendor.total_payable);
  const totalPaid = round2(payments.reduce((sum, p) => sum + (Number(p.amount_paid) || 0), 0));
  const pendingBalance = round2(Math.max(0, totalPayable - totalPaid));
  const advancePaid = round2(Math.max(0, totalPaid - totalPayable));

  let paymentStatus = 'No Dues';
  if (totalPayable <= 0 && totalPaid <= 0) {
    paymentStatus = 'No Dues';
  } else if (pendingBalance <= 0.01) {
    paymentStatus = 'Paid';
  } else if (totalPaid > 0) {
    paymentStatus = 'Partial';
  } else {
    paymentStatus = 'Pending';
  }

  const sortedPayments = [...payments].sort((a, b) => {
    const dDiff = new Date(b.payment_date) - new Date(a.payment_date);
    if (dDiff !== 0) return dDiff;
    return Number(b.id) - Number(a.id);
  });

  const latest = sortedPayments[0] || null;

  return {
    ...vendor,
    total_payable: totalPayable,
    total_paid: totalPaid,
    pending_balance: pendingBalance,
    advance_paid: advancePaid,
    payment_count: payments.length,
    last_payment_date: latest ? latest.payment_date : null,
    last_payment_amount: latest ? round2(latest.amount_paid) : 0,
    last_payment_method: latest ? latest.payment_method : null,
    payment_status: paymentStatus
  };
}

async function ensureReady() {
  await waitForDatabaseReady();
  await ensureVendorTables();
}

class VendorModel {
  static async getNextVendorCode() {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    let maxNum = 0;
    const regex = /^VND-(\d+)$/i;

    if (isMock) {
      for (const v of inMemoryStore.vendors || []) {
        const m = String(v.vendor_code || '').match(regex);
        if (m) {
          const val = parseInt(m[1], 10);
          if (val > maxNum) maxNum = val;
        }
      }
    } else {
      const rows = await query('SELECT vendor_code FROM `vendors` ORDER BY id DESC LIMIT 100');
      for (const r of rows || []) {
        const m = String(r.vendor_code || '').match(regex);
        if (m) {
          const val = parseInt(m[1], 10);
          if (val > maxNum) maxNum = val;
        }
      }
    }

    return `VND-${String(maxNum + 1).padStart(4, '0')}`;
  }

  static async getNextReceiptNumber() {
    await ensureReady();
    const year = new Date().getFullYear();
    const prefix = `VPAY-${year}-`;
    const isMock = !getDbStatus().isMySQL;
    let maxNum = 0;
    const regex = new RegExp(`^VPAY-${year}-(\\d+)$`);

    if (isMock) {
      for (const p of inMemoryStore.vendor_payments || []) {
        const m = String(p.receipt_number || '').match(regex);
        if (m) {
          const val = parseInt(m[1], 10);
          if (val > maxNum) maxNum = val;
        }
      }
    } else {
      const rows = await query(
        'SELECT receipt_number FROM `vendor_payments` WHERE receipt_number LIKE ? ORDER BY id DESC LIMIT 50',
        [`${prefix}%`]
      );
      for (const r of rows || []) {
        const m = String(r.receipt_number || '').match(regex);
        if (m) {
          const val = parseInt(m[1], 10);
          if (val > maxNum) maxNum = val;
        }
      }
    }

    return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
  }

  /**
   * Lists all vendors with aggregated payment totals, pending balances, and summary metrics
   */
  static async getAll({ search, status, payment_status, category, outstanding_only } = {}) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;

    let vendors = [];
    let payments = [];

    if (isMock) {
      vendors = [...(inMemoryStore.vendors || [])];
      payments = [...(inMemoryStore.vendor_payments || [])];
    } else {
      vendors = await query('SELECT * FROM `vendors` ORDER BY id DESC');
      payments = await query('SELECT * FROM `vendor_payments` ORDER BY payment_date DESC, id DESC');
    }

    const paymentsByVendor = new Map();
    for (const p of payments) {
      const vid = Number(p.vendor_id);
      if (!paymentsByVendor.has(vid)) paymentsByVendor.set(vid, []);
      paymentsByVendor.get(vid).push(p);
    }

    const enrichedAll = vendors.map(v => computeVendorSummary(v, paymentsByVendor.get(Number(v.id)) || []));

    const summary = {
      totalVendors: enrichedAll.length,
      activeVendors: enrichedAll.filter(v => v.status !== 'inactive').length,
      outstandingVendors: enrichedAll.filter(v => v.pending_balance > 0).length,
      settledVendors: enrichedAll.filter(v => v.total_payable > 0 && v.pending_balance <= 0.01).length,
      totalPayable: round2(enrichedAll.reduce((s, v) => s + v.total_payable, 0)),
      totalPaid: round2(enrichedAll.reduce((s, v) => s + v.total_paid, 0)),
      totalPending: round2(enrichedAll.reduce((s, v) => s + v.pending_balance, 0)),
      totalTransactions: payments.length
    };

    let filtered = enrichedAll;

    if (status && status !== 'all') {
      filtered = filtered.filter(v => v.status === status);
    }
    if (category && category !== 'all') {
      filtered = filtered.filter(v => (v.category || 'General').toLowerCase() === category.toLowerCase());
    }
    if (payment_status && payment_status !== 'all') {
      filtered = filtered.filter(v => v.payment_status.toLowerCase() === payment_status.toLowerCase());
    }
    if (outstanding_only === true || outstanding_only === 'true') {
      filtered = filtered.filter(v => v.pending_balance > 0);
      filtered.sort((a, b) => b.pending_balance - a.pending_balance);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(v =>
        (v.vendor_name && v.vendor_name.toLowerCase().includes(q)) ||
        (v.company_name && v.company_name.toLowerCase().includes(q)) ||
        (v.vendor_code && v.vendor_code.toLowerCase().includes(q)) ||
        (v.phone && v.phone.toLowerCase().includes(q)) ||
        (v.email && v.email.toLowerCase().includes(q)) ||
        (v.gstin && v.gstin.toLowerCase().includes(q)) ||
        (v.category && v.category.toLowerCase().includes(q))
      );
    }

    return { vendors: filtered, summary };
  }

  /**
   * Fetches a single vendor with computed totals and full payment history
   */
  static async getById(id) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    let vendor = null;
    let payments = [];

    if (isMock) {
      vendor = (inMemoryStore.vendors || []).find(v => Number(v.id) === Number(id)) || null;
      if (vendor) {
        payments = (inMemoryStore.vendor_payments || [])
          .filter(p => Number(p.vendor_id) === Number(id))
          .sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date) || Number(b.id) - Number(a.id));
      }
    } else {
      const rows = await query('SELECT * FROM `vendors` WHERE id = ? LIMIT 1', [Number(id)]);
      if (rows && rows.length > 0) {
        vendor = rows[0];
        payments = await query(
          'SELECT * FROM `vendor_payments` WHERE vendor_id = ? ORDER BY payment_date DESC, id DESC',
          [Number(id)]
        );
      }
    }

    if (!vendor) return null;
    const summary = computeVendorSummary(vendor, payments);
    return {
      ...summary,
      payments: payments.map(p => ({
        ...p,
        bill_amount: round2(p.bill_amount),
        amount_paid: round2(p.amount_paid)
      }))
    };
  }

  /**
   * Creates a new vendor and optionally records an initial payment transaction
   */
  static async createVendor(data) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    let vendorCode = (data.vendor_code || '').trim() || await this.getNextVendorCode();

    const record = {
      vendor_code: vendorCode,
      vendor_name: (data.vendor_name || '').trim(),
      company_name: (data.company_name || '').trim(),
      category: (data.category || 'General').trim(),
      phone: (data.phone || '').trim(),
      alternate_phone: (data.alternate_phone || '').trim(),
      email: (data.email || '').trim(),
      address: (data.address || '').trim(),
      city: (data.city || '').trim(),
      state: (data.state || '').trim(),
      pincode: (data.pincode || '').trim(),
      gstin: (data.gstin || '').trim().toUpperCase(),
      pan_number: (data.pan_number || '').trim().toUpperCase(),
      bank_name: (data.bank_name || '').trim(),
      bank_account_no: (data.bank_account_no || '').trim(),
      bank_ifsc: (data.bank_ifsc || '').trim().toUpperCase(),
      upi_id: (data.upi_id || '').trim(),
      total_payable: round2(data.total_payable),
      notes: (data.notes || '').trim(),
      status: data.status === 'inactive' ? 'inactive' : 'active',
      created_at: new Date().toISOString()
    };

    let createdId = null;

    if (isMock) {
      if (!inMemoryStore.vendors) inMemoryStore.vendors = [];
      createdId = inMemoryStore.vendors.length > 0
        ? Math.max(...inMemoryStore.vendors.map(v => v.id)) + 1
        : 1;
      inMemoryStore.vendors.push({ id: createdId, ...record });
    } else {
      const sql = `
        INSERT INTO \`vendors\` (
          vendor_code, vendor_name, company_name, category, phone, alternate_phone, email,
          address, city, state, pincode, gstin, pan_number,
          bank_name, bank_account_no, bank_ifsc, upi_id,
          total_payable, notes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const result = await query(sql, [
            record.vendor_code, record.vendor_name, record.company_name, record.category,
            record.phone, record.alternate_phone, record.email,
            record.address, record.city, record.state, record.pincode, record.gstin, record.pan_number,
            record.bank_name, record.bank_account_no, record.bank_ifsc, record.upi_id,
            record.total_payable, record.notes, record.status
          ]);
          createdId = result.insertId;
          break;
        } catch (err) {
          if (err.code === 'ER_DUP_ENTRY' && !data.vendor_code && attempt < 3) {
            record.vendor_code = await this.getNextVendorCode();
            continue;
          }
          throw err;
        }
      }
    }

    // Optional initial payment recorded at vendor creation time
    const initialPaid = round2(data.initial_amount_paid ?? data.amount_paid);
    if (initialPaid > 0 && createdId) {
      await this.recordPayment(createdId, {
        payment_date: data.payment_date || new Date().toISOString().split('T')[0],
        bill_amount: 0, // total_payable already set on vendor record
        amount_paid: initialPaid,
        payment_method: data.payment_method || 'Bank Transfer',
        transaction_ref: data.transaction_ref || '',
        invoice_ref: data.invoice_ref || '',
        description: data.payment_description || 'Initial vendor payment',
        notes: data.payment_notes || ''
      });
    }

    return this.getById(createdId);
  }

  /**
   * Updates vendor profile and total_payable
   */
  static async updateVendor(id, data) {
    await ensureReady();
    const existing = await this.getById(id);
    if (!existing) return null;

    const merged = {
      vendor_name: data.vendor_name !== undefined ? String(data.vendor_name).trim() : existing.vendor_name,
      company_name: data.company_name !== undefined ? String(data.company_name).trim() : existing.company_name,
      category: data.category !== undefined ? String(data.category).trim() : existing.category,
      phone: data.phone !== undefined ? String(data.phone).trim() : existing.phone,
      alternate_phone: data.alternate_phone !== undefined ? String(data.alternate_phone).trim() : existing.alternate_phone,
      email: data.email !== undefined ? String(data.email).trim() : existing.email,
      address: data.address !== undefined ? String(data.address).trim() : existing.address,
      city: data.city !== undefined ? String(data.city).trim() : existing.city,
      state: data.state !== undefined ? String(data.state).trim() : existing.state,
      pincode: data.pincode !== undefined ? String(data.pincode).trim() : existing.pincode,
      gstin: data.gstin !== undefined ? String(data.gstin).trim().toUpperCase() : existing.gstin,
      pan_number: data.pan_number !== undefined ? String(data.pan_number).trim().toUpperCase() : existing.pan_number,
      bank_name: data.bank_name !== undefined ? String(data.bank_name).trim() : existing.bank_name,
      bank_account_no: data.bank_account_no !== undefined ? String(data.bank_account_no).trim() : existing.bank_account_no,
      bank_ifsc: data.bank_ifsc !== undefined ? String(data.bank_ifsc).trim().toUpperCase() : existing.bank_ifsc,
      upi_id: data.upi_id !== undefined ? String(data.upi_id).trim() : existing.upi_id,
      total_payable: data.total_payable !== undefined ? round2(data.total_payable) : existing.total_payable,
      notes: data.notes !== undefined ? String(data.notes).trim() : existing.notes,
      status: data.status !== undefined ? (data.status === 'inactive' ? 'inactive' : 'active') : existing.status
    };

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const idx = (inMemoryStore.vendors || []).findIndex(v => Number(v.id) === Number(id));
      if (idx !== -1) {
        inMemoryStore.vendors[idx] = { ...inMemoryStore.vendors[idx], ...merged, updated_at: new Date().toISOString() };
      }
      return this.getById(id);
    }

    await query(
      `UPDATE \`vendors\` SET
        vendor_name = ?, company_name = ?, category = ?, phone = ?, alternate_phone = ?, email = ?,
        address = ?, city = ?, state = ?, pincode = ?, gstin = ?, pan_number = ?,
        bank_name = ?, bank_account_no = ?, bank_ifsc = ?, upi_id = ?,
        total_payable = ?, notes = ?, status = ?
      WHERE id = ?`,
      [
        merged.vendor_name, merged.company_name, merged.category, merged.phone, merged.alternate_phone, merged.email,
        merged.address, merged.city, merged.state, merged.pincode, merged.gstin, merged.pan_number,
        merged.bank_name, merged.bank_account_no, merged.bank_ifsc, merged.upi_id,
        merged.total_payable, merged.notes, merged.status, Number(id)
      ]
    );

    return this.getById(id);
  }

  /**
   * Deletes vendor and its payment history
   */
  static async deleteVendor(id) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.vendors = (inMemoryStore.vendors || []).filter(v => Number(v.id) !== Number(id));
      inMemoryStore.vendor_payments = (inMemoryStore.vendor_payments || []).filter(p => Number(p.vendor_id) !== Number(id));
      return true;
    }

    await query('DELETE FROM `vendors` WHERE id = ?', [Number(id)]);
    return true;
  }

  /**
   * Lists all payment transactions across vendors with filtering
   */
  static async getAllPayments({ vendor_id, payment_method, search, from_date, to_date } = {}) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;

    let payments = [];
    let vendors = [];

    if (isMock) {
      payments = [...(inMemoryStore.vendor_payments || [])];
      vendors = [...(inMemoryStore.vendors || [])];
    } else {
      payments = await query('SELECT * FROM `vendor_payments` ORDER BY payment_date DESC, id DESC');
      vendors = await query('SELECT * FROM `vendors`');
    }

    const vendorMap = new Map();
    const paidByVendor = new Map();
    for (const v of vendors) vendorMap.set(Number(v.id), v);
    for (const p of payments) {
      const vid = Number(p.vendor_id);
      paidByVendor.set(vid, round2((paidByVendor.get(vid) || 0) + (Number(p.amount_paid) || 0)));
    }

    let list = payments.map(p => {
      const v = vendorMap.get(Number(p.vendor_id)) || {};
      const totalPayable = round2(v.total_payable);
      const totalPaid = round2(paidByVendor.get(Number(p.vendor_id)) || 0);
      return {
        ...p,
        bill_amount: round2(p.bill_amount),
        amount_paid: round2(p.amount_paid),
        vendor_code: v.vendor_code || '',
        vendor_name: v.vendor_name || 'Unknown Vendor',
        company_name: v.company_name || '',
        vendor_phone: v.phone || '',
        vendor_email: v.email || '',
        vendor_gstin: v.gstin || '',
        vendor_category: v.category || 'General',
        vendor_total_payable: totalPayable,
        vendor_total_paid: totalPaid,
        vendor_pending_balance: round2(Math.max(0, totalPayable - totalPaid))
      };
    });

    if (vendor_id && vendor_id !== 'all') {
      list = list.filter(p => Number(p.vendor_id) === Number(vendor_id));
    }
    if (payment_method && payment_method !== 'all') {
      list = list.filter(p => (p.payment_method || '').toLowerCase() === payment_method.toLowerCase());
    }
    if (from_date) {
      list = list.filter(p => String(p.payment_date).slice(0, 10) >= from_date);
    }
    if (to_date) {
      list = list.filter(p => String(p.payment_date).slice(0, 10) <= to_date);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(p =>
        (p.receipt_number && p.receipt_number.toLowerCase().includes(q)) ||
        (p.vendor_name && p.vendor_name.toLowerCase().includes(q)) ||
        (p.company_name && p.company_name.toLowerCase().includes(q)) ||
        (p.transaction_ref && p.transaction_ref.toLowerCase().includes(q)) ||
        (p.invoice_ref && p.invoice_ref.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q))
      );
    }

    list.sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date) || Number(b.id) - Number(a.id));
    return list;
  }

  static async getPaymentById(paymentId) {
    await ensureReady();
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      return (inMemoryStore.vendor_payments || []).find(p => Number(p.id) === Number(paymentId)) || null;
    }
    const rows = await query('SELECT * FROM `vendor_payments` WHERE id = ? LIMIT 1', [Number(paymentId)]);
    return rows && rows.length > 0 ? rows[0] : null;
  }

  /**
   * Records a new payment against a vendor (optionally adding new bill_amount to vendor's total_payable)
   */
  static async recordPayment(vendorId, data) {
    await ensureReady();
    const vendor = await this.getById(vendorId);
    if (!vendor) throw new Error('Vendor not found');

    const billAmount = round2(data.bill_amount);
    const amountPaid = round2(data.amount_paid);
    let receiptNumber = (data.receipt_number || '').trim() || await this.getNextReceiptNumber();

    const record = {
      receipt_number: receiptNumber,
      vendor_id: Number(vendorId),
      payment_date: data.payment_date || new Date().toISOString().split('T')[0],
      bill_amount: billAmount,
      amount_paid: amountPaid,
      payment_method: (data.payment_method || 'Bank Transfer').trim(),
      transaction_ref: (data.transaction_ref || '').trim(),
      invoice_ref: (data.invoice_ref || '').trim(),
      description: (data.description || '').trim(),
      notes: (data.notes || '').trim(),
      created_at: new Date().toISOString()
    };

    const isMock = !getDbStatus().isMySQL;

    // If caller included a new bill_amount, increment vendor total_payable
    if (billAmount > 0) {
      const updatedPayable = round2(vendor.total_payable + billAmount);
      await this.updateVendor(vendorId, { total_payable: updatedPayable });
    }

    let createdPayment = null;

    if (isMock) {
      if (!inMemoryStore.vendor_payments) inMemoryStore.vendor_payments = [];
      const newId = inMemoryStore.vendor_payments.length > 0
        ? Math.max(...inMemoryStore.vendor_payments.map(p => p.id)) + 1
        : 1;
      createdPayment = { id: newId, ...record };
      inMemoryStore.vendor_payments.push(createdPayment);
    } else {
      const sql = `
        INSERT INTO \`vendor_payments\` (
          receipt_number, vendor_id, payment_date, bill_amount, amount_paid,
          payment_method, transaction_ref, invoice_ref, description, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const result = await query(sql, [
            record.receipt_number, record.vendor_id, record.payment_date,
            record.bill_amount, record.amount_paid, record.payment_method,
            record.transaction_ref, record.invoice_ref, record.description, record.notes
          ]);
          createdPayment = await this.getPaymentById(result.insertId);
          break;
        } catch (err) {
          if (err.code === 'ER_DUP_ENTRY' && !data.receipt_number && attempt < 3) {
            record.receipt_number = await this.getNextReceiptNumber();
            continue;
          }
          throw err;
        }
      }
    }

    const updatedVendor = await this.getById(vendorId);
    return { payment: createdPayment, vendor: updatedVendor };
  }

  /**
   * Edits an existing vendor payment entry and reconciles bill_amount delta on total_payable
   */
  static async updatePayment(paymentId, data) {
    await ensureReady();
    const existing = await this.getPaymentById(paymentId);
    if (!existing) return null;

    const newBillAmount = data.bill_amount !== undefined ? round2(data.bill_amount) : round2(existing.bill_amount);
    const billDelta = round2(newBillAmount - round2(existing.bill_amount));

    if (billDelta !== 0) {
      const vendor = await this.getById(existing.vendor_id);
      if (vendor) {
        const nextPayable = round2(Math.max(0, vendor.total_payable + billDelta));
        await this.updateVendor(existing.vendor_id, { total_payable: nextPayable });
      }
    }

    const merged = {
      payment_date: data.payment_date !== undefined ? data.payment_date : existing.payment_date,
      bill_amount: newBillAmount,
      amount_paid: data.amount_paid !== undefined ? round2(data.amount_paid) : round2(existing.amount_paid),
      payment_method: data.payment_method !== undefined ? String(data.payment_method).trim() : existing.payment_method,
      transaction_ref: data.transaction_ref !== undefined ? String(data.transaction_ref).trim() : existing.transaction_ref,
      invoice_ref: data.invoice_ref !== undefined ? String(data.invoice_ref).trim() : existing.invoice_ref,
      description: data.description !== undefined ? String(data.description).trim() : existing.description,
      notes: data.notes !== undefined ? String(data.notes).trim() : existing.notes
    };

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const idx = (inMemoryStore.vendor_payments || []).findIndex(p => Number(p.id) === Number(paymentId));
      if (idx !== -1) {
        inMemoryStore.vendor_payments[idx] = {
          ...inMemoryStore.vendor_payments[idx],
          ...merged,
          updated_at: new Date().toISOString()
        };
      }
      const updated = await this.getPaymentById(paymentId);
      const vendor = await this.getById(existing.vendor_id);
      return { payment: updated, vendor };
    }

    await query(
      `UPDATE \`vendor_payments\` SET
        payment_date = ?, bill_amount = ?, amount_paid = ?, payment_method = ?,
        transaction_ref = ?, invoice_ref = ?, description = ?, notes = ?
      WHERE id = ?`,
      [
        merged.payment_date, merged.bill_amount, merged.amount_paid, merged.payment_method,
        merged.transaction_ref, merged.invoice_ref, merged.description, merged.notes, Number(paymentId)
      ]
    );

    const updated = await this.getPaymentById(paymentId);
    const vendor = await this.getById(existing.vendor_id);
    return { payment: updated, vendor };
  }

  /**
   * Deletes a payment transaction and adjusts vendor total_payable if that entry added a bill_amount
   */
  static async deletePayment(paymentId) {
    await ensureReady();
    const existing = await this.getPaymentById(paymentId);
    if (!existing) return false;

    const billAmount = round2(existing.bill_amount);
    if (billAmount > 0) {
      const vendor = await this.getById(existing.vendor_id);
      if (vendor) {
        const adjustedPayable = round2(Math.max(0, vendor.total_payable - billAmount));
        await this.updateVendor(existing.vendor_id, { total_payable: adjustedPayable });
      }
    }

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.vendor_payments = (inMemoryStore.vendor_payments || []).filter(p => Number(p.id) !== Number(paymentId));
      return true;
    }

    await query('DELETE FROM `vendor_payments` WHERE id = ?', [Number(paymentId)]);
    return true;
  }

  /**
   * Builds a comprehensive vendor-wise payment report with complete transaction history
   */
  static async getReport({ vendor_id, from_date, to_date, status } = {}) {
    await ensureReady();
    const { vendors } = await this.getAll();
    const allPayments = await this.getAllPayments({
      vendor_id: vendor_id && vendor_id !== 'all' ? vendor_id : undefined,
      from_date,
      to_date
    });

    let targetVendors = vendors;
    if (vendor_id && vendor_id !== 'all') {
      targetVendors = targetVendors.filter(v => Number(v.id) === Number(vendor_id));
    }
    if (status === 'outstanding') {
      targetVendors = targetVendors.filter(v => v.pending_balance > 0);
    } else if (status === 'settled') {
      targetVendors = targetVendors.filter(v => v.pending_balance <= 0.01 && v.total_payable > 0);
    }

    const allowedVendorIds = new Set(targetVendors.map(v => Number(v.id)));
    const filteredTransactions = allPayments.filter(p => allowedVendorIds.has(Number(p.vendor_id)));

    const txByVendor = new Map();
    for (const p of filteredTransactions) {
      const vid = Number(p.vendor_id);
      if (!txByVendor.has(vid)) txByVendor.set(vid, []);
      txByVendor.get(vid).push(p);
    }

    const vendorBreakdown = targetVendors.map(v => {
      const txs = txByVendor.get(Number(v.id)) || [];
      const periodPaid = round2(txs.reduce((s, t) => s + (Number(t.amount_paid) || 0), 0));
      return {
        ...v,
        period_paid: periodPaid,
        period_transactions: txs.length,
        transactions: txs
      };
    });

    const summary = {
      vendorCount: vendorBreakdown.length,
      transactionCount: filteredTransactions.length,
      totalPayable: round2(vendorBreakdown.reduce((s, v) => s + v.total_payable, 0)),
      totalPaidAllTime: round2(vendorBreakdown.reduce((s, v) => s + v.total_paid, 0)),
      totalPaidInPeriod: round2(filteredTransactions.reduce((s, p) => s + (Number(p.amount_paid) || 0), 0)),
      totalPending: round2(vendorBreakdown.reduce((s, v) => s + v.pending_balance, 0))
    };

    return {
      generatedAt: new Date().toISOString(),
      filters: {
        vendor_id: vendor_id || 'all',
        from_date: from_date || '',
        to_date: to_date || '',
        status: status || 'all'
      },
      summary,
      vendorBreakdown,
      transactions: filteredTransactions
    };
  }
}

module.exports = VendorModel;
