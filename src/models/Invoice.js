/**
 * @file Invoice.js
 * @description Data access layer for IT Company Quotations & Invoices.
 * Seamlessly works with MySQL / TiDB and the resilient in-memory fallback store.
 */

const { query, withTransaction, inMemoryStore, getDbStatus } = require('../config/database');
const CompanyModel = require('./Company');
const {
  calculateInvoiceFinancials,
  normalizeAdditionalCharges,
  formatCustomerNameWithMr,
  resolveServiceSacCode
} = require('../services/billingCalculator');

function getIndianFinancialYear(dateInput = new Date()) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getFullYear();
  const month = safe.getMonth() + 1; // 1 = Jan .. 12 = Dec (April..March FY)
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function normalizeTenureData(rawType, rawDetails) {
  const normalized = String(rawType || '').trim().toLowerCase();
  const tenureType = normalized === 'dnt' || normalized === 'tenure' ? normalized : '';

  let parsed = [];
  if (Array.isArray(rawDetails)) {
    parsed = rawDetails;
  } else if (typeof rawDetails === 'string' && rawDetails.trim()) {
    try {
      const json = JSON.parse(rawDetails);
      if (Array.isArray(json)) parsed = json;
    } catch {
      parsed = [];
    }
  }

  const tenureDetails = tenureType === 'tenure'
    ? parsed
        .map((entry, idx) => ({
          id: entry?.id || `tenure-${idx + 1}`,
          month_label: String(entry?.month_label || '').trim(),
          service_name: String(entry?.service_name || '').trim(),
          months: entry?.months !== undefined && entry?.months !== null && String(entry.months).trim() !== ''
            ? String(entry.months).trim()
            : '',
          details: String(entry?.details || '').trim()
        }))
        .filter(e => e.month_label || e.service_name || e.months || e.details)
    : [];

  return { tenure_type: tenureType, tenure_details: tenureDetails };
}

function normalizeRetrievedDocument(doc) {
  if (!doc) return null;
  if (typeof doc.items === 'string') {
    try {
      doc.items = JSON.parse(doc.items);
    } catch {
      doc.items = [];
    }
  }
  const { tenure_type, tenure_details } = normalizeTenureData(doc.tenure_type, doc.tenure_details);
  doc.tenure_type = tenure_type;
  doc.tenure_details = tenure_details;
  doc.client_name = formatCustomerNameWithMr(doc.client_name);
  doc.company_id = doc.company_id ? Number(doc.company_id) : null;
  if (doc.company_registered_address === undefined || doc.company_registered_address === null) {
    doc.company_registered_address = doc.company_address || '';
  }
  if (doc.company_corporate_address === undefined || doc.company_corporate_address === null) {
    doc.company_corporate_address = '';
  }
  if (doc.company_tagline === undefined || doc.company_tagline === null) {
    doc.company_tagline = '';
  }
  if (Array.isArray(doc.items)) {
    doc.items = doc.items.map(it => ({
      ...it,
      sac_code: resolveServiceSacCode(it)
    }));
  }
  const normalizedExtra = normalizeAdditionalCharges(doc.additional_charges_details, doc.additional_charges);
  doc.additional_charges = normalizedExtra.additional_charges;
  doc.additional_charges_details = normalizedExtra.additional_charges_details;
  if (doc.bill_type === 'gst' && doc.tax_type !== 'igst') {
    if (doc.cgst_rate === undefined || doc.sgst_rate === undefined) {
      const taxable = Math.max(0, (Number(doc.subtotal) || 0) - (Number(doc.discount_amount) || 0));
      const cgstAmt = Number(doc.cgst_amount) || 0;
      const sgstAmt = Number(doc.sgst_amount) || 0;
      if (taxable > 0 && Math.abs(cgstAmt - sgstAmt) > 0.01) {
        doc.cgst_rate = Math.round((cgstAmt / taxable) * 10000) / 100;
        doc.sgst_rate = Math.round((sgstAmt / taxable) * 10000) / 100;
      } else {
        const half = Math.round(((Number(doc.gst_rate) || 0) / 2) * 100) / 100;
        doc.cgst_rate = half;
        doc.sgst_rate = half;
      }
    }
  }
  return doc;
}

function parseDocNumberParts(docNumber) {
  const clean = String(docNumber || '').trim();
  const apMatch = clean.match(/^([A-Z0-9-]+)\/(\d{4})-(\d{4})\/(\d+)$/i);
  if (apMatch) {
    return {
      isStandard: true,
      prefix: apMatch[1].toUpperCase(),
      fyStart: parseInt(apMatch[2], 10) || 0,
      fyEnd: parseInt(apMatch[3], 10) || 0,
      seq: parseInt(apMatch[4], 10) || 0,
      raw: clean
    };
  }
  return { isStandard: false, raw: clean };
}

function compareDocumentsByNumberAsc(a, b) {
  const pa = parseDocNumberParts(a?.doc_number);
  const pb = parseDocNumberParts(b?.doc_number);

  if (pa.isStandard && pb.isStandard) {
    if (pa.fyStart !== pb.fyStart) return pa.fyStart - pb.fyStart;
    if (pa.fyEnd !== pb.fyEnd) return pa.fyEnd - pb.fyEnd;
    if (pa.seq !== pb.seq) return pa.seq - pb.seq;
  } else {
    const cmp = pa.raw.localeCompare(pb.raw, undefined, { numeric: true, sensitivity: 'base' });
    if (cmp !== 0) return cmp;
  }

  const typeOrder = (t) => (t === 'quotation' ? 1 : 0);
  const ta = typeOrder(a?.doc_type);
  const tb = typeOrder(b?.doc_type);
  if (ta !== tb) return ta - tb;

  const da = a?.issue_date ? new Date(a.issue_date).getTime() : 0;
  const db = b?.issue_date ? new Date(b.issue_date).getTime() : 0;
  if (da !== db && !Number.isNaN(da) && !Number.isNaN(db)) return da - db;

  return (Number(a?.id) || 0) - (Number(b?.id) || 0);
}

class InvoiceModel {
  static compareDocumentsByNumberAsc(a, b) {
    return compareDocumentsByNumberAsc(a, b);
  }
  /**
   * Computes the lowest available sequential document number starting from 001
   * independently per company_id, doc_type, and Indian Financial Year (April to March).
   */
  static findNextAvailableNumberFromRows(docType, dateInput, rows, docPrefix = 'AP', companyId = null) {
    const normalizedType = docType === 'quotation' ? 'quotation' : 'invoice';
    const cleanCode = String(docPrefix || 'AP').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'AP';
    const fy = getIndianFinancialYear(dateInput);
    const prefix = `${cleanCode}/${fy}/`;
    const escapedCode = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedFy = fy.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchRegex = new RegExp(`^${escapedCode}/${escapedFy}/(\\d+)$`, 'i');

    const usedNumbers = new Set();
    for (const row of rows || []) {
      if (companyId !== null && companyId !== undefined && Number(row.company_id) !== Number(companyId)) {
        continue;
      }
      if (row.doc_type === normalizedType && row.doc_number) {
        const m = String(row.doc_number).trim().match(matchRegex);
        if (m) {
          const val = parseInt(m[1], 10);
          if (val > 0) usedNumbers.add(val);
        }
      }
    }

    let candidate = 1;
    while (usedNumbers.has(candidate)) {
      candidate++;
    }

    const nextSeq = String(candidate).padStart(3, '0');
    return `${prefix}${nextSeq}`;
  }

  /**
   * Generates a unique reassignment number for an existing record when another
   * record of the same company is manually edited to take its number.
   */
  static findReassignmentNumber(targetDocNumber, usedLowerSet, fallbackIssueDate, fallbackPrefix = 'AP') {
    const cleanTarget = String(targetDocNumber || '').trim();
    const apMatch = cleanTarget.match(/^([A-Z0-9-]+)\/(\d{4}-\d{4})\/(\d+)$/i);
    if (apMatch) {
      const codePrefix = apMatch[1].toUpperCase();
      const fy = apMatch[2];
      const targetSeq = Math.max(0, parseInt(apMatch[3], 10) || 0);
      const padLen = Math.max(3, apMatch[3].length);
      let candidate = targetSeq + 1;
      while (usedLowerSet.has(`${codePrefix.toLowerCase()}/${fy}/${String(candidate).padStart(padLen, '0')}`)) {
        candidate++;
      }
      return `${codePrefix}/${fy}/${String(candidate).padStart(padLen, '0')}`;
    }

    const trailingNumMatch = cleanTarget.match(/^(.*?)(\d+)$/);
    if (trailingNumMatch) {
      const basePrefix = trailingNumMatch[1];
      const digitsStr = trailingNumMatch[2];
      const padLen = digitsStr.length;
      let candidate = Math.max(0, parseInt(digitsStr, 10) || 0) + 1;
      while (usedLowerSet.has(`${basePrefix}${String(candidate).padStart(padLen, '0')}`.toLowerCase())) {
        candidate++;
      }
      return `${basePrefix}${String(candidate).padStart(padLen, '0')}`;
    }

    const cleanCode = String(fallbackPrefix || 'AP').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'AP';
    const fy = getIndianFinancialYear(fallbackIssueDate || new Date());
    let candidate = 1;
    while (usedLowerSet.has(`${cleanCode.toLowerCase()}/${fy}/${String(candidate).padStart(3, '0')}`)) {
      candidate++;
    }
    return `${cleanCode}/${fy}/${String(candidate).padStart(3, '0')}`;
  }

  /**
   * Generates the next sequential document number isolated per company profile.
   * Format: <COMPANY_PREFIX>/YYYY-YYYY/001
   */
  static async getNextNumber(docType = 'invoice', dateInput = new Date(), companyId = null) {
    const normalizedType = docType === 'quotation' ? 'quotation' : 'invoice';
    const company = companyId ? await CompanyModel.getById(companyId) : await CompanyModel.get();
    const docPrefix = company?.doc_number_prefix || CompanyModel.resolveDocPrefix(company?.company_name);
    const resolvedCompId = company?.id ? Number(company.id) : (companyId ? Number(companyId) : null);
    const fy = getIndianFinancialYear(dateInput);
    const prefix = `${docPrefix}/${fy}/`;
    const isMock = !getDbStatus().isMySQL;

    if (isMock) {
      return this.findNextAvailableNumberFromRows(
        normalizedType,
        dateInput,
        inMemoryStore.invoices || [],
        docPrefix,
        resolvedCompId
      );
    }

    const rows = resolvedCompId
      ? await query(
          `SELECT company_id, doc_type, doc_number FROM \`invoices\`
           WHERE company_id = ? AND doc_type = ? AND doc_number LIKE ?`,
          [resolvedCompId, normalizedType, `${prefix}%`]
        )
      : await query(
          `SELECT company_id, doc_type, doc_number FROM \`invoices\`
           WHERE doc_type = ? AND doc_number LIKE ?`,
          [normalizedType, `${prefix}%`]
        );
    return this.findNextAvailableNumberFromRows(normalizedType, dateInput, rows, docPrefix, resolvedCompId);
  }

  /**
   * Retrieves all invoices or quotations with filtering.
   * Excludes heavy Base64 branding blobs (company_logo, company_stamp, company_signature)
   * unless `includeBranding: true` is passed, cutting payload size from >30 MB to ~55 KB.
   */
  static async getAll({ doc_type, bill_type, status, search, company_id, includeBranding = false } = {}) {
    const isMock = !getDbStatus().isMySQL;

    if (isMock) {
      let list = [...(inMemoryStore.invoices || [])];

      if (doc_type && doc_type !== 'all') {
        list = list.filter(i => i.doc_type === doc_type);
      }
      if (bill_type && bill_type !== 'all') {
        list = list.filter(i => i.bill_type === bill_type);
      }
      if (status && status !== 'all') {
        list = list.filter(i => i.status === status);
      }
      if (company_id && company_id !== 'all') {
        list = list.filter(i => Number(i.company_id) === Number(company_id));
      }
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        list = list.filter(i =>
          (i.doc_number && i.doc_number.toLowerCase().includes(q)) ||
          (i.client_name && i.client_name.toLowerCase().includes(q)) ||
          (i.client_company && i.client_company.toLowerCase().includes(q)) ||
          (i.company_name && i.company_name.toLowerCase().includes(q))
        );
      }

      // Sort strictly by ascending document number (001, 002, 003...)
      return list.map(i => normalizeRetrievedDocument({ ...i })).sort(compareDocumentsByNumberAsc);
    }

    const columns = includeBranding
      ? '*'
      : `id, doc_type, doc_number, bill_type, issue_date, due_date, status,
         client_name, client_company, client_email, client_phone, client_address, client_city, client_state, client_pincode, client_gstin,
         company_id, company_name, company_tagline, company_address, company_registered_address, company_corporate_address,
         company_phone, company_email, company_gstin, company_pan,
         bank_name, bank_account_no, bank_ifsc, bank_branch, bank_account_holder, bank_upi_id,
         items, subtotal, discount_rate, discount_amount, tax_type, gst_rate,
         cgst_amount, sgst_amount, igst_amount, total_tax, additional_charges, additional_charges_details, round_off, grand_total, grand_total_in_words,
         currency_symbol, notes, terms, tenure_type, tenure_details, converted_from_id,
         payment_id, order_id, payment_link_id, payment_method, created_at, updated_at`;

    let sql = `SELECT ${columns} FROM \`invoices\` WHERE 1=1`;
    const params = [];

    if (doc_type && doc_type !== 'all') {
      sql += ' AND doc_type = ?';
      params.push(doc_type);
    }
    if (bill_type && bill_type !== 'all') {
      sql += ' AND bill_type = ?';
      params.push(bill_type);
    }
    if (status && status !== 'all') {
      sql += ' AND status = ?';
      params.push(status);
    }
    if (company_id && company_id !== 'all') {
      sql += ' AND company_id = ?';
      params.push(Number(company_id));
    }
    if (search && search.trim()) {
      sql += ' AND (doc_number LIKE ? OR client_name LIKE ? OR client_company LIKE ? OR company_name LIKE ?)';
      const s = `%${search.trim()}%`;
      params.push(s, s, s, s);
    }

    sql += ' ORDER BY doc_number ASC, id ASC';
    const rows = await query(sql, params);

    return rows.map(r => normalizeRetrievedDocument(r)).sort(compareDocumentsByNumberAsc);
  }

  /**
   * Retrieves single invoice / quotation by ID
   */
  static async getById(id) {
    const isMock = !getDbStatus().isMySQL;

    let doc = null;
    if (isMock) {
      doc = (inMemoryStore.invoices || []).find(i => Number(i.id) === Number(id));
    } else {
      const rows = await query('SELECT * FROM `invoices` WHERE id = ? LIMIT 1', [Number(id)]);
      if (rows && rows.length > 0) {
        doc = rows[0];
      }
    }

    return normalizeRetrievedDocument(doc);
  }

  /**
   * Resolves a clean company & bank snapshot strictly from the selected company (never mixing companies).
   */
  static resolveCompanySnapshot(company, data = {}, preserveExisting = null) {
    const pick = (dataVal, compVal, existingVal = '') => {
      if (dataVal !== undefined && dataVal !== null) return dataVal;
      if (compVal !== undefined && compVal !== null) return compVal;
      return existingVal;
    };

    const compName = company
      ? (company.company_name || '')
      : (data.company_name ?? preserveExisting?.company_name ?? '');
    const regAddr = company
      ? (company.registered_address || company.address || '')
      : (data.company_registered_address ?? data.company_address ?? preserveExisting?.company_registered_address ?? preserveExisting?.company_address ?? '');
    const corpAddr = company
      ? (company.corporate_address || '')
      : (data.company_corporate_address ?? preserveExisting?.company_corporate_address ?? '');

    return {
      company_id: company?.id ? Number(company.id) : (data.company_id ? Number(data.company_id) : (preserveExisting?.company_id || null)),
      company_name: compName,
      company_tagline: company ? (company.tagline || '') : (data.company_tagline ?? preserveExisting?.company_tagline ?? ''),
      company_address: regAddr,
      company_registered_address: regAddr,
      company_corporate_address: corpAddr,
      company_phone: company ? (company.phone || company.mobile_number || '') : (data.company_phone ?? preserveExisting?.company_phone ?? ''),
      company_email: company ? (company.email || '') : (data.company_email ?? preserveExisting?.company_email ?? ''),
      company_gstin: company ? (company.gst_number || '') : (data.company_gstin ?? preserveExisting?.company_gstin ?? ''),
      company_pan: '',
      company_logo: company ? (company.logo_url || '') : (data.company_logo ?? preserveExisting?.company_logo ?? ''),
      company_stamp: company ? (company.stamp_url || '') : (data.company_stamp ?? preserveExisting?.company_stamp ?? ''),
      company_signature: company ? (company.signature_url || '') : (data.company_signature ?? preserveExisting?.company_signature ?? ''),
      bank_name: pick(data.bank_name, company?.bank_name, preserveExisting?.bank_name || ''),
      bank_account_no: pick(data.bank_account_no, company?.bank_account_no, preserveExisting?.bank_account_no || ''),
      bank_ifsc: pick(data.bank_ifsc, company?.bank_ifsc_code, preserveExisting?.bank_ifsc || ''),
      bank_branch: pick(data.bank_branch, company?.bank_branch, preserveExisting?.bank_branch || ''),
      bank_account_holder: pick(data.bank_account_holder, company?.bank_account_holder || compName, preserveExisting?.bank_account_holder || compName),
      bank_upi_id: pick(data.bank_upi_id, company?.bank_upi_id, preserveExisting?.bank_upi_id || ''),
      currency_symbol: data.currency_symbol || company?.currency_symbol || preserveExisting?.currency_symbol || '₹'
    };
  }

  /**
   * Creates a new invoice or quotation
   */
  static async create(data) {
    let company = null;
    if (data.company_id !== undefined && data.company_id !== null && String(data.company_id).trim() !== '') {
      company = await CompanyModel.getById(data.company_id);
      if (!company) {
        const err = new Error('Selected company profile was not found.');
        err.statusCode = 400;
        throw err;
      }
    } else if (!data.company_name) {
      company = await CompanyModel.get();
    }

    // Financial calculations
    const financials = calculateInvoiceFinancials(data);

    // Document number (clean duplicate check before insert if explicitly provided)
    const docType = data.doc_type === 'quotation' ? 'quotation' : 'invoice';
    const hasExplicitNumber = Boolean(data.doc_number && String(data.doc_number).trim());
    const docNumber = hasExplicitNumber
      ? String(data.doc_number).trim()
      : await this.getNextNumber(docType, data.issue_date, company?.id);

    // Isolated Company + Bank Snapshot (when selected company exists, always populate directly from it unless overridden for bank fields)
    const snap = this.resolveCompanySnapshot(company, data);

    const newRecord = {
      doc_type: docType,
      doc_number: docNumber,
      bill_type: financials.bill_type,
      issue_date: data.issue_date || new Date().toISOString().split('T')[0],
      due_date: null,
      status: data.status || (docType === 'quotation' ? 'draft' : 'unpaid'),
      client_name: formatCustomerNameWithMr(data.client_name),
      client_company: (data.client_company || '').trim(),
      client_email: (data.client_email || '').trim(),
      client_phone: (data.client_phone || '').trim(),
      client_address: (data.client_address || '').trim(),
      client_city: (data.client_city || '').trim(),
      client_state: (data.client_state || '').trim(),
      client_pincode: (data.client_pincode || '').trim(),
      client_gstin: (data.client_gstin || '').trim(),
      company_id: snap.company_id,
      company_name: snap.company_name,
      company_tagline: snap.company_tagline,
      company_address: snap.company_address,
      company_registered_address: snap.company_registered_address,
      company_corporate_address: snap.company_corporate_address,
      company_phone: snap.company_phone,
      company_email: snap.company_email,
      company_gstin: snap.company_gstin,
      company_pan: snap.company_pan,
      company_logo: snap.company_logo,
      company_stamp: snap.company_stamp,
      company_signature: snap.company_signature,
      bank_name: snap.bank_name,
      bank_account_no: snap.bank_account_no,
      bank_ifsc: snap.bank_ifsc,
      bank_branch: snap.bank_branch,
      bank_account_holder: snap.bank_account_holder,
      bank_upi_id: snap.bank_upi_id,
      items: financials.items,
      subtotal: financials.subtotal,
      discount_rate: financials.discount_rate,
      discount_amount: financials.discount_amount,
      tax_type: financials.tax_type,
      gst_rate: financials.gst_rate,
      cgst_amount: financials.cgst_amount,
      sgst_amount: financials.sgst_amount,
      igst_amount: financials.igst_amount,
      total_tax: financials.total_tax,
      additional_charges: financials.additional_charges,
      additional_charges_details: financials.additional_charges_details,
      round_off: financials.round_off,
      grand_total: financials.grand_total,
      grand_total_in_words: financials.grand_total_in_words,
      currency_symbol: snap.currency_symbol,
      notes: data.notes || '',
      terms: data.terms || '',
      ...normalizeTenureData(data.tenure_type, data.tenure_details),
      converted_from_id: data.converted_from_id || null,
      payment_id: data.payment_id ? String(data.payment_id).trim() : null,
      order_id: data.order_id ? String(data.order_id).trim() : null,
      payment_link_id: data.payment_link_id ? String(data.payment_link_id).trim() : null,
      payment_method: data.payment_method ? String(data.payment_method).trim() : null,
      created_at: new Date().toISOString()
    };

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      if (!inMemoryStore.invoices) inMemoryStore.invoices = [];
      if (newRecord.payment_id || newRecord.payment_link_id || newRecord.order_id) {
        const existingMock = inMemoryStore.invoices.find(
          i => (newRecord.payment_id && i.payment_id === newRecord.payment_id) ||
               (newRecord.payment_link_id && i.payment_link_id === newRecord.payment_link_id) ||
               (newRecord.order_id && i.order_id === newRecord.order_id)
        );
        if (existingMock) return existingMock;
      }
      if (hasExplicitNumber) {
        const duplicateMock = inMemoryStore.invoices.find(
          i => Number(i.company_id) === Number(newRecord.company_id) &&
               i.doc_type === docType &&
               String(i.doc_number || '').trim().toLowerCase() === docNumber.toLowerCase()
        );
        if (duplicateMock) {
          const dupErr = new Error(
            `${docType === 'quotation' ? 'Quotation' : 'Invoice'} number "${docNumber}" already exists for this company. Please use a different number or edit the existing record.`
          );
          dupErr.statusCode = 400;
          throw dupErr;
        }
      }
      const newId = inMemoryStore.invoices.length > 0
        ? Math.max(...inMemoryStore.invoices.map(i => i.id)) + 1
        : 1;
      newRecord.id = newId;
      inMemoryStore.invoices.push(newRecord);
      return normalizeRetrievedDocument({ ...newRecord });
    }

    if (hasExplicitNumber) {
      const existingDup = newRecord.company_id
        ? await query(
            'SELECT id FROM `invoices` WHERE company_id = ? AND doc_type = ? AND LOWER(doc_number) = LOWER(?) LIMIT 1',
            [newRecord.company_id, docType, docNumber]
          )
        : await query(
            'SELECT id FROM `invoices` WHERE doc_type = ? AND LOWER(doc_number) = LOWER(?) LIMIT 1',
            [docType, docNumber]
          );
      if (existingDup && existingDup.length > 0) {
        const dupErr = new Error(
          `${docType === 'quotation' ? 'Quotation' : 'Invoice'} number "${docNumber}" already exists for this company. Please use a different number or edit the existing record.`
        );
        dupErr.statusCode = 400;
        throw dupErr;
      }
    }

    const insertSql = `
      INSERT INTO \`invoices\` (
        doc_type, doc_number, bill_type, issue_date, due_date, status,
        client_name, client_company, client_email, client_phone, client_address, client_city, client_state, client_pincode, client_gstin,
        company_id, company_name, company_tagline, company_address, company_registered_address, company_corporate_address,
        company_phone, company_email, company_gstin, company_pan, company_logo, company_stamp, company_signature,
        bank_name, bank_account_no, bank_ifsc, bank_branch, bank_account_holder, bank_upi_id,
        items, subtotal, discount_rate, discount_amount, tax_type, gst_rate,
        cgst_amount, sgst_amount, igst_amount, total_tax, additional_charges, additional_charges_details, round_off, grand_total, grand_total_in_words,
        currency_symbol, notes, terms, tenure_type, tenure_details, converted_from_id,
        payment_id, order_id, payment_link_id, payment_method
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    // Retry doc_number collision up to 3 times if concurrent invoices generate the same sequence
    for (let attempt = 1; attempt <= 3; attempt++) {
      const params = [
        newRecord.doc_type, newRecord.doc_number, newRecord.bill_type, newRecord.issue_date, newRecord.due_date, newRecord.status,
        newRecord.client_name, newRecord.client_company, newRecord.client_email, newRecord.client_phone, newRecord.client_address,
        newRecord.client_city, newRecord.client_state, newRecord.client_pincode, newRecord.client_gstin,
        newRecord.company_id, newRecord.company_name, newRecord.company_tagline, newRecord.company_address,
        newRecord.company_registered_address, newRecord.company_corporate_address,
        newRecord.company_phone, newRecord.company_email, newRecord.company_gstin,
        newRecord.company_pan, newRecord.company_logo, newRecord.company_stamp, newRecord.company_signature,
        newRecord.bank_name, newRecord.bank_account_no, newRecord.bank_ifsc, newRecord.bank_branch, newRecord.bank_account_holder, newRecord.bank_upi_id,
        JSON.stringify(newRecord.items), newRecord.subtotal, newRecord.discount_rate, newRecord.discount_amount, newRecord.tax_type, newRecord.gst_rate,
        newRecord.cgst_amount, newRecord.sgst_amount, newRecord.igst_amount, newRecord.total_tax, newRecord.additional_charges, JSON.stringify(newRecord.additional_charges_details), newRecord.round_off, newRecord.grand_total, newRecord.grand_total_in_words,
        newRecord.currency_symbol, newRecord.notes, newRecord.terms, newRecord.tenure_type, JSON.stringify(newRecord.tenure_details), newRecord.converted_from_id,
        newRecord.payment_id, newRecord.order_id, newRecord.payment_link_id, newRecord.payment_method
      ];

      try {
        const result = await query(insertSql, params);
        return this.getById(result.insertId);
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          if (newRecord.payment_id && err.message && err.message.includes('uniq_payment_id')) {
            const existing = await this.findByPaymentId(newRecord.payment_id);
            if (existing) return existing;
          }
          if (newRecord.payment_link_id && err.message && err.message.includes('uniq_payment_link_id')) {
            const existing = await this.findByPaymentLinkId(newRecord.payment_link_id);
            if (existing) return existing;
          }
          if (!data.doc_number && attempt < 3) {
            newRecord.doc_number = await this.getNextNumber(docType, data.issue_date, company?.id);
            continue;
          }
        }
        throw err;
      }
    }
  }

  /**
   * Updates an existing invoice or quotation.
   * Supports manually editing doc_number without throwing Unique Key errors:
   * if another record of the same doc_type holds the target number, that
   * existing record is preserved intact and reassigned to the next free number.
   */
  static async update(id, data) {
    const existing = await this.getById(id);
    if (!existing) return null;

    const requestedCompanyId = (data.company_id !== undefined && data.company_id !== null && String(data.company_id).trim() !== '')
      ? Number(data.company_id)
      : null;
    const isSwitchingCompany = Boolean(requestedCompanyId && requestedCompanyId !== Number(existing.company_id));
    const lookupId = requestedCompanyId || existing.company_id || null;
    const company = lookupId ? await CompanyModel.getById(lookupId) : (!existing.company_name ? await CompanyModel.get() : null);

    if (requestedCompanyId && !company) {
      const err = new Error('Selected company profile was not found.');
      err.statusCode = 400;
      throw err;
    }

    const merged = { ...existing, ...data };
    const targetDocType = merged.doc_type === 'quotation' ? 'quotation' : 'invoice';
    const targetDocNumber = String(merged.doc_number || existing.doc_number || '').trim() || existing.doc_number;
    merged.doc_type = targetDocType;
    merged.doc_number = targetDocNumber;
    merged.client_name = formatCustomerNameWithMr(merged.client_name);

    if (isSwitchingCompany || (requestedCompanyId && !existing.company_name)) {
      const snap = this.resolveCompanySnapshot(company, data, existing);
      Object.assign(merged, snap);
    } else if (company) {
      // Keep document's existing/edited snapshot, only backfill missing fields from its linked company
      merged.company_id = company.id;
      if (data.company_stamp === undefined && !existing.company_stamp) merged.company_stamp = company.stamp_url || '';
      if (data.company_signature === undefined && !existing.company_signature) merged.company_signature = company.signature_url || '';
      if (data.company_tagline === undefined && !existing.company_tagline) merged.company_tagline = company.tagline || '';
      if (data.company_registered_address === undefined && !existing.company_registered_address) {
        merged.company_registered_address = existing.company_address || company.registered_address || '';
      }
      if (data.company_corporate_address === undefined && !existing.company_corporate_address) {
        merged.company_corporate_address = company.corporate_address || '';
      }
    }

    const financials = calculateInvoiceFinancials(merged);
    const normalizedTenure = normalizeTenureData(merged.tenure_type, merged.tenure_details);

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const list = inMemoryStore.invoices || [];
      const idx = list.findIndex(i => Number(i.id) === Number(id));
      if (idx === -1) return null;

      let reassignedConflict = null;
      const usedLowerSet = new Set([targetDocNumber.toLowerCase()]);
      let conflictIdx = -1;
      for (let i = 0; i < list.length; i++) {
        if (Number(list[i].id) === Number(id)) continue;
        if (
          Number(list[i].company_id) === Number(merged.company_id) &&
          list[i].doc_type === targetDocType &&
          list[i].doc_number
        ) {
          const lower = String(list[i].doc_number).trim().toLowerCase();
          usedLowerSet.add(lower);
          if (lower === targetDocNumber.toLowerCase()) {
            conflictIdx = i;
          }
        }
      }

      if (conflictIdx !== -1) {
        const conflictRow = list[conflictIdx];
        const reassignedNum = this.findReassignmentNumber(targetDocNumber, usedLowerSet, conflictRow.issue_date, company?.doc_number_prefix);
        reassignedConflict = {
          id: conflictRow.id,
          from: conflictRow.doc_number,
          to: reassignedNum
        };
        list[conflictIdx] = {
          ...conflictRow,
          doc_number: reassignedNum,
          updated_at: new Date().toISOString()
        };
      }

      list[idx] = {
        ...merged,
        ...normalizedTenure,
        items: financials.items,
        subtotal: financials.subtotal,
        discount_rate: financials.discount_rate,
        discount_amount: financials.discount_amount,
        tax_type: financials.tax_type,
        gst_rate: financials.gst_rate,
        cgst_amount: financials.cgst_amount,
        sgst_amount: financials.sgst_amount,
        igst_amount: financials.igst_amount,
        total_tax: financials.total_tax,
        additional_charges: financials.additional_charges,
        additional_charges_details: financials.additional_charges_details,
        round_off: financials.round_off,
        grand_total: financials.grand_total,
        grand_total_in_words: financials.grand_total_in_words,
        updated_at: new Date().toISOString()
      };
      const saved = { ...list[idx] };
      if (reassignedConflict) saved._reassignedConflict = reassignedConflict;
      return saved;
    }

    const reassignedConflict = await withTransaction(async (txQuery) => {
      const otherRows = merged.company_id
        ? await txQuery(
            'SELECT id, doc_number, issue_date FROM `invoices` WHERE company_id = ? AND doc_type = ? AND id != ?',
            [Number(merged.company_id), targetDocType, Number(id)]
          )
        : await txQuery(
            'SELECT id, doc_number, issue_date FROM `invoices` WHERE doc_type = ? AND id != ?',
            [targetDocType, Number(id)]
          );

      let conflictInfo = null;
      const usedLowerSet = new Set([targetDocNumber.toLowerCase()]);
      let conflictRow = null;
      for (const row of otherRows || []) {
        if (row.doc_number) {
          const lower = String(row.doc_number).trim().toLowerCase();
          usedLowerSet.add(lower);
          if (lower === targetDocNumber.toLowerCase()) {
            conflictRow = row;
          }
        }
      }

      if (conflictRow) {
        const reassignedNum = this.findReassignmentNumber(targetDocNumber, usedLowerSet, conflictRow.issue_date, company?.doc_number_prefix);
        await txQuery(
          'UPDATE `invoices` SET doc_number = ? WHERE id = ?',
          [reassignedNum, Number(conflictRow.id)]
        );
        conflictInfo = {
          id: conflictRow.id,
          from: conflictRow.doc_number,
          to: reassignedNum
        };
      }

      const updateSql = `
        UPDATE \`invoices\` SET
          doc_type = ?, doc_number = ?, bill_type = ?, issue_date = ?, due_date = ?, status = ?,
          client_name = ?, client_company = ?, client_email = ?, client_phone = ?, client_address = ?, client_city = ?, client_state = ?, client_pincode = ?, client_gstin = ?,
          company_id = ?, company_name = ?, company_tagline = ?, company_address = ?, company_registered_address = ?, company_corporate_address = ?,
          company_phone = ?, company_email = ?, company_gstin = ?, company_pan = ?, company_logo = ?, company_stamp = ?, company_signature = ?,
          bank_name = ?, bank_account_no = ?, bank_ifsc = ?, bank_branch = ?, bank_account_holder = ?, bank_upi_id = ?,
          items = ?, subtotal = ?, discount_rate = ?, discount_amount = ?, tax_type = ?, gst_rate = ?,
          cgst_amount = ?, sgst_amount = ?, igst_amount = ?, total_tax = ?, additional_charges = ?, additional_charges_details = ?, round_off = ?, grand_total = ?, grand_total_in_words = ?,
          currency_symbol = ?, notes = ?, terms = ?, tenure_type = ?, tenure_details = ?
        WHERE id = ?
      `;

      const params = [
        merged.doc_type, merged.doc_number, financials.bill_type, merged.issue_date, merged.due_date || null, merged.status,
        merged.client_name, merged.client_company, merged.client_email, merged.client_phone, merged.client_address,
        merged.client_city, merged.client_state, merged.client_pincode, merged.client_gstin,
        merged.company_id || null, merged.company_name || '', merged.company_tagline || '', merged.company_address || '',
        merged.company_registered_address || merged.company_address || '', merged.company_corporate_address || '',
        merged.company_phone || '', merged.company_email || '', merged.company_gstin || '',
        merged.company_pan || '', merged.company_logo || '', merged.company_stamp || '', merged.company_signature || '',
        merged.bank_name, merged.bank_account_no, merged.bank_ifsc, merged.bank_branch, merged.bank_account_holder, merged.bank_upi_id,
        JSON.stringify(financials.items), financials.subtotal, financials.discount_rate, financials.discount_amount, financials.tax_type, financials.gst_rate,
        financials.cgst_amount, financials.sgst_amount, financials.igst_amount, financials.total_tax, financials.additional_charges, JSON.stringify(financials.additional_charges_details), financials.round_off, financials.grand_total, financials.grand_total_in_words,
        merged.currency_symbol, merged.notes, merged.terms, normalizedTenure.tenure_type, JSON.stringify(normalizedTenure.tenure_details),
        Number(id)
      ];

      await txQuery(updateSql, params);
      return conflictInfo;
    });

    const refreshed = await this.getById(id);
    if (refreshed && reassignedConflict) {
      refreshed._reassignedConflict = reassignedConflict;
    }
    return refreshed;
  }

  /**
   * Updates only document status (e.g., mark as Paid, Sent, Accepted)
   */
  static async updateStatus(id, status) {
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const doc = (inMemoryStore.invoices || []).find(i => Number(i.id) === Number(id));
      if (doc) {
        doc.status = status;
        doc.updated_at = new Date().toISOString();
        return doc;
      }
      return null;
    }

    await query('UPDATE `invoices` SET status = ? WHERE id = ?', [status, id]);
    return this.getById(id);
  }

  /**
   * Finds an invoice by Razorpay payment_id
   */
  static async findByPaymentId(paymentId) {
    if (!paymentId) return null;
    const cleanId = String(paymentId).trim();
    if (!cleanId) return null;
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      return normalizeRetrievedDocument((inMemoryStore.invoices || []).find(i => i.payment_id === cleanId) || null);
    }
    const rows = await query('SELECT * FROM `invoices` WHERE `payment_id` = ? LIMIT 1', [cleanId]);
    if (rows && rows.length > 0) {
      return normalizeRetrievedDocument(rows[0]);
    }
    return null;
  }

  /**
   * Finds an invoice by Razorpay order_id or payment_link id
   */
  static async findByOrderId(orderId) {
    if (!orderId) return null;
    const cleanId = String(orderId).trim();
    if (!cleanId) return null;
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      return normalizeRetrievedDocument((inMemoryStore.invoices || []).find(i => i.order_id === cleanId) || null);
    }
    const rows = await query('SELECT * FROM `invoices` WHERE `order_id` = ? LIMIT 1', [cleanId]);
    if (rows && rows.length > 0) {
      return normalizeRetrievedDocument(rows[0]);
    }
    return null;
  }

  /**
   * Finds an invoice by Razorpay payment_link_id
   */
  static async findByPaymentLinkId(paymentLinkId) {
    if (!paymentLinkId) return null;
    const cleanId = String(paymentLinkId).trim();
    if (!cleanId) return null;
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      return normalizeRetrievedDocument((inMemoryStore.invoices || []).find(i => i.payment_link_id === cleanId) || null);
    }
    const rows = await query('SELECT * FROM `invoices` WHERE `payment_link_id` = ? LIMIT 1', [cleanId]);
    if (rows && rows.length > 0) {
      return normalizeRetrievedDocument(rows[0]);
    }
    return null;
  }

  /**
   * Finds an invoice by payment_id, order_id, or payment_link_id to guarantee zero duplicate auto-invoices
   */
  static async findByPaymentOrOrder(paymentId, orderId, paymentLinkId) {
    if (paymentId) {
      const byPay = await this.findByPaymentId(paymentId);
      if (byPay) return byPay;
    }
    if (paymentLinkId) {
      const byLink = await this.findByPaymentLinkId(paymentLinkId);
      if (byLink) return byLink;
    }
    if (orderId) {
      const byOrd = await this.findByOrderId(orderId);
      if (byOrd) return byOrd;
    }
    return null;
  }

  /**
   * Deletes an invoice or quotation
   */
  static async delete(id) {
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      if (inMemoryStore.invoices) {
        inMemoryStore.invoices = inMemoryStore.invoices.filter(i => Number(i.id) !== Number(id));
      }
      return true;
    }

    await query('DELETE FROM `invoices` WHERE id = ?', [Number(id)]);
    return true;
  }

  /**
   * Converts an existing quotation into a new official invoice.
   * Assigns the next sequential invoice number, clears quotation-only note text,
   * sets doc_type='invoice', and marks the source quotation as accepted.
   */
  static async convertToInvoice(quotationId) {
    const quote = await this.getById(quotationId);
    if (!quote) throw new Error('Quotation not found');

    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const nextInvoiceNumber = await this.getNextNumber('invoice', todayStr, quote.company_id);

    const cleanedNotes = String(quote.notes || '')
      .replace(/Quotation valid for[^.\n]*\.?/gi, '')
      .trim();

    // Create the invoice copying all services, products, charges, and client details
    const invoiceData = {
      ...quote,
      id: undefined,
      doc_type: 'invoice',
      doc_number: nextInvoiceNumber,
      issue_date: todayStr,
      due_date: null,
      status: 'unpaid',
      notes: cleanedNotes,
      converted_from_id: quote.id,
      payment_id: null,
      order_id: null,
      payment_link_id: null,
      payment_method: null
    };

    const newInvoice = await this.create(invoiceData);

    // Update quote status to accepted / converted
    await this.updateStatus(quotationId, 'accepted');

    return newInvoice;
  }

  /**
   * Computes sales & billing revenue summary broken down into completely separate tracks:
   * - Total Invoice Value (`billAmount` / `totalInvoiceValue`) from Invoices only
   * - Total Quotation Value (`quotationAmount` / `totalQuotationValue`) from Quotations only
   * - Independent Product details & values (`productDetails`, invoiced vs quoted separately)
   * - Invoice breakdown: `productSalesAmount` & `itServicesAmount`
   */
  static async getSalesSummary({ company_id } = {}) {
    let docs = [];
    if (!getDbStatus().isMySQL) {
      docs = await this.getAll({ company_id });
    } else {
      let sql = 'SELECT id, doc_type, status, items, grand_total FROM `invoices` WHERE 1=1';
      const params = [];
      if (company_id && company_id !== 'all') {
        sql += ' AND company_id = ?';
        params.push(Number(company_id));
      }
      const rows = await query(sql, params);
      docs = (rows || []).map((row) => {
        let parsedItems = [];
        if (Array.isArray(row.items)) parsedItems = row.items;
        else if (typeof row.items === 'string' && row.items.trim()) {
          try { parsedItems = JSON.parse(row.items); } catch { parsedItems = []; }
        }
        return { ...row, items: parsedItems };
      });
    }
    const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

    let productSalesAmount = 0;
    let itServicesAmount = 0;
    let billAmount = 0;
    let quotationAmount = 0;

    let invoiceCount = 0;
    let paidInvoiceCount = 0;
    let quotationCount = 0;
    let productLineCount = 0;
    let serviceLineCount = 0;

    let invoicedProductValue = 0;
    let invoicedProductQty = 0;
    let quotedProductValue = 0;
    let quotedProductQty = 0;
    let quotedProductLineCount = 0;

    const productMap = new Map();

    for (const doc of docs || []) {
      const grandTotal = round2(parseFloat(doc.grand_total) || 0);
      const docType = String(doc.doc_type || '').trim().toLowerCase();
      const status = String(doc.status || '').trim().toLowerCase();

      if (status === 'cancelled') continue;

      const isQuotation = docType === 'quotation' || docType === 'estimate';
      const items = Array.isArray(doc.items) ? doc.items : [];

      let productRaw = 0;
      let serviceRaw = 0;

      for (const it of items) {
        const isProduct = String(it?.item_type || '').trim().toLowerCase() === 'product';
        const amt = parseFloat(it?.amount);
        const qty = isProduct
          ? (it?.qty !== undefined && it?.qty !== null && String(it.qty).trim() !== ''
            ? Math.max(0, parseFloat(it.qty) || 0)
            : 1)
          : 0;
        const rate = Math.max(0, parseFloat(it?.rate) || 0);

        let lineAmount = 0;
        if (!Number.isNaN(amt)) {
          lineAmount = Math.max(0, amt);
        } else if (isProduct) {
          lineAmount = round2(qty * rate);
        } else {
          lineAmount = round2(rate);
        }

        if (isProduct) {
          productRaw += lineAmount;

          const prodName = String(it?.service_title || it?.title || it?.product_name || 'Product').trim() || 'Product';
          const prodKey = prodName.toLowerCase();
          if (!productMap.has(prodKey)) {
            productMap.set(prodKey, {
              productName: prodName,
              invoicedQty: 0,
              invoicedValue: 0,
              invoiceDocIds: new Set(),
              quotedQty: 0,
              quotedValue: 0,
              quotationDocIds: new Set()
            });
          }
          const entry = productMap.get(prodKey);

          if (isQuotation) {
            quotedProductLineCount += 1;
            quotedProductQty += qty;
            quotedProductValue = round2(quotedProductValue + lineAmount);
            entry.quotedQty = round2(entry.quotedQty + qty);
            entry.quotedValue = round2(entry.quotedValue + lineAmount);
            entry.quotationDocIds.add(doc.id);
          } else {
            productLineCount += 1;
            invoicedProductQty += qty;
            invoicedProductValue = round2(invoicedProductValue + lineAmount);
            entry.invoicedQty = round2(entry.invoicedQty + qty);
            entry.invoicedValue = round2(entry.invoicedValue + lineAmount);
            entry.invoiceDocIds.add(doc.id);
          }
        } else if (!isQuotation) {
          serviceRaw += lineAmount;
          serviceLineCount += 1;
        }
      }

      if (isQuotation) {
        quotationCount += 1;
        quotationAmount = round2(quotationAmount + grandTotal);
        continue;
      }

      invoiceCount += 1;
      if (status === 'paid') paidInvoiceCount += 1;
      billAmount = round2(billAmount + grandTotal);

      const rawTotal = productRaw + serviceRaw;
      if (rawTotal > 0) {
        if (productRaw > 0 && serviceRaw === 0) {
          productSalesAmount = round2(productSalesAmount + grandTotal);
        } else if (serviceRaw > 0 && productRaw === 0) {
          itServicesAmount = round2(itServicesAmount + grandTotal);
        } else {
          const prodShare = round2((grandTotal * productRaw) / rawTotal);
          const svcShare = round2(grandTotal - prodShare);
          productSalesAmount = round2(productSalesAmount + prodShare);
          itServicesAmount = round2(itServicesAmount + svcShare);
        }
      }
    }

    const productDetails = Array.from(productMap.values())
      .map((entry) => {
        const totalQty = round2(entry.invoicedQty + entry.quotedQty);
        const combinedVal = round2(entry.invoicedValue + entry.quotedValue);
        return {
          productName: entry.productName,
          invoicedQty: entry.invoicedQty,
          invoicedValue: entry.invoicedValue,
          invoicedDocs: entry.invoiceDocIds.size,
          quotedQty: entry.quotedQty,
          quotedValue: entry.quotedValue,
          quotedDocs: entry.quotationDocIds.size,
          totalQty,
          avgUnitPrice: totalQty > 0 ? round2(combinedVal / totalQty) : 0
        };
      })
      .sort((a, b) => (b.invoicedValue + b.quotedValue) - (a.invoicedValue + a.quotedValue));

    return {
      productSalesAmount: round2(productSalesAmount),
      itServicesAmount: round2(itServicesAmount),
      billAmount: round2(billAmount),
      totalInvoiceValue: round2(billAmount),
      quotationAmount: round2(quotationAmount),
      totalQuotationValue: round2(quotationAmount),
      invoiceCount,
      paidInvoiceCount,
      quotationCount,
      productLineCount,
      serviceLineCount,
      invoicedProductValue: round2(invoicedProductValue),
      invoicedProductQty: round2(invoicedProductQty),
      quotedProductValue: round2(quotedProductValue),
      quotedProductQty: round2(quotedProductQty),
      quotedProductLineCount,
      uniqueProductCount: productDetails.length,
      productDetails
    };
  }
}

module.exports = InvoiceModel;

