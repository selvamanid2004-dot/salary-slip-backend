/**
 * @file Company.js
 * @description Data access layer for Company Profile information.
 */

const { query, inMemoryStore, getDbStatus } = require('../config/database');

function resolveDocPrefix(companyName = '', explicitPrefix = '') {
  const cleanedExplicit = String(explicitPrefix || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  if (cleanedExplicit) return cleanedExplicit;

  const clean = String(companyName || '').trim();
  if (/^applepro/i.test(clean)) return 'AP';
  if (/^easy\s*meet/i.test(clean)) return 'EM';
  if (/^the\s+sanjay\s+mart/i.test(clean) || /sanjay\s+mart/i.test(clean)) return 'TSM';
  if (/^ipo(\b|$)/i.test(clean)) return 'IPO';

  const words = clean.toUpperCase().replace(/[^A-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 1 && words[0].length <= 6) return words[0];
  const filtered = words.filter(w => !['THE', 'PVT', 'LTD', 'PRIVATE', 'LIMITED', 'LLP', 'INC', 'CO', 'COMPANY'].includes(w));
  const target = filtered.length > 0 ? filtered : words;
  if (target.length === 1) return target[0].slice(0, 3) || 'DOC';
  return target.map(w => w[0]).join('').slice(0, 4) || 'DOC';
}

function normalizeCompanyRow(company) {
  if (!company) return null;
  const legacyAddr = [
    company.address_line1,
    company.address_line2,
    company.city,
    company.state,
    company.postal_code
  ].filter(Boolean).join(', ');
  const regAddr = company.registered_address || company.address || legacyAddr || '';
  const corpAddr = company.corporate_address || '';

  return {
    ...company,
    id: Number(company.id),
    is_default: Number(company.is_default) === 1 ? 1 : 0,
    doc_number_prefix: resolveDocPrefix(company.company_name, company.doc_number_prefix),
    registered_address: regAddr,
    corporate_address: corpAddr,
    address: regAddr,
    mobile_number: company.mobile_number || company.phone || '',
    phone: company.phone || company.mobile_number || '',
    logo_url: company.logo_url || '',
    stamp_url: company.stamp_url || '',
    signature_url: company.signature_url || ''
  };
}

class CompanyModel {
  static resolveDocPrefix(companyName, explicitPrefix) {
    return resolveDocPrefix(companyName, explicitPrefix);
  }

  static normalize(company) {
    return normalizeCompanyRow(company);
  }

  /**
   * Lists all saved company profiles ordered by default first, then creation ID.
   */
  static async getAll() {
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const list = [...(inMemoryStore.company_profile || [])].map(normalizeCompanyRow);
      return list.sort((a, b) => (b.is_default - a.is_default) || (a.id - b.id));
    }

    const rows = await query('SELECT * FROM `company_profile` ORDER BY is_default DESC, id ASC');
    return (rows || []).map(normalizeCompanyRow);
  }

  /**
   * Retrieves a specific company profile by ID.
   */
  static async getById(id) {
    if (!id) return null;
    const numId = Number(id);
    if (Number.isNaN(numId) || numId <= 0) return null;

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const found = (inMemoryStore.company_profile || []).find(c => Number(c.id) === numId);
      return normalizeCompanyRow(found || null);
    }

    const rows = await query('SELECT * FROM `company_profile` WHERE id = ? LIMIT 1', [numId]);
    return (rows && rows.length > 0) ? normalizeCompanyRow(rows[0]) : null;
  }

  /**
   * Retrieves a company profile: specific ID if passed, otherwise default company (or first row).
   */
  static async get(id = null) {
    if (id !== null && id !== undefined && String(id).trim() !== '') {
      const byId = await this.getById(id);
      if (byId) return byId;
    }

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const list = inMemoryStore.company_profile || [];
      const def = list.find(c => Number(c.is_default) === 1) || list[0] || null;
      return normalizeCompanyRow(def);
    }

    const rows = await query('SELECT * FROM `company_profile` ORDER BY is_default DESC, id ASC LIMIT 1');
    if (rows && rows.length > 0) {
      return normalizeCompanyRow(rows[0]);
    }
    return normalizeCompanyRow(inMemoryStore.company_profile?.[0] || null);
  }

  /**
   * Creates a new company profile.
   */
  static async create(data) {
    const companyName = String(data.company_name || '').trim();
    if (!companyName) {
      const err = new Error('Company name is required.');
      err.statusCode = 400;
      throw err;
    }

    const regAddress = String(data.registered_address ?? data.address ?? data.address_line1 ?? '').trim();
    const corpAddress = String(data.corporate_address ?? '').trim();
    const line1Safe = String(data.address_line1 ?? regAddress).substring(0, 255);
    const phoneVal = String(data.phone ?? data.mobile_number ?? '').trim();
    const docPrefix = resolveDocPrefix(companyName, data.doc_number_prefix);

    const existingList = await this.getAll();
    const shouldBeDefault = data.is_default === true || Number(data.is_default) === 1 || existingList.length === 0;

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      if (!inMemoryStore.company_profile) inMemoryStore.company_profile = [];
      if (shouldBeDefault) {
        inMemoryStore.company_profile = inMemoryStore.company_profile.map(c => ({ ...c, is_default: 0 }));
      }
      const nextId = inMemoryStore.company_profile.length > 0
        ? Math.max(...inMemoryStore.company_profile.map(c => Number(c.id) || 0)) + 1
        : 1;
      const newCompany = {
        id: nextId,
        company_name: companyName,
        tagline: data.tagline || '',
        address_line1: line1Safe,
        address_line2: data.address_line2 || '',
        registered_address: regAddress,
        corporate_address: corpAddress,
        city: data.city || '',
        state: data.state || '',
        postal_code: data.postal_code || '',
        country: data.country || 'India',
        email: data.email || '',
        phone: phoneVal,
        mobile_number: phoneVal,
        website: data.website || '',
        pan_number: data.pan_number || '',
        gst_number: data.gst_number || '',
        currency_symbol: data.currency_symbol || '₹',
        currency_code: data.currency_code || 'INR',
        authorized_signatory_name: data.authorized_signatory_name || 'HR Manager',
        authorized_signatory_title: data.authorized_signatory_title || 'Authorized Signatory',
        logo_url: data.logo_url || '',
        stamp_url: data.stamp_url || '',
        signature_url: data.signature_url || '',
        bank_name: data.bank_name || '',
        bank_account_no: data.bank_account_no || '',
        bank_ifsc_code: data.bank_ifsc_code || '',
        bank_branch: data.bank_branch || '',
        bank_account_holder: data.bank_account_holder || companyName,
        bank_upi_id: data.bank_upi_id || '',
        doc_number_prefix: docPrefix,
        is_default: shouldBeDefault ? 1 : 0
      };
      inMemoryStore.company_profile.push(newCompany);
      return normalizeCompanyRow(newCompany);
    }

    if (shouldBeDefault) {
      await query('UPDATE `company_profile` SET is_default = 0');
    }

    const insertSql = `
      INSERT INTO \`company_profile\` (
        company_name, tagline, address_line1, address_line2, city, state, postal_code,
        country, email, phone, website, pan_number, gst_number, currency_symbol, currency_code,
        authorized_signatory_name, authorized_signatory_title, logo_url, stamp_url, signature_url,
        bank_name, bank_account_no, bank_ifsc_code, bank_branch, bank_account_holder, bank_upi_id,
        registered_address, corporate_address, doc_number_prefix, is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const res = await query(insertSql, [
      companyName, data.tagline || '', line1Safe, data.address_line2 || '',
      data.city || '', data.state || '', data.postal_code || '', data.country || 'India', data.email || '',
      phoneVal, data.website || '', data.pan_number || '', data.gst_number || '',
      data.currency_symbol || '₹', data.currency_code || 'INR',
      data.authorized_signatory_name || 'HR Manager',
      data.authorized_signatory_title || 'Authorized Signatory',
      data.logo_url || '',
      data.stamp_url || '',
      data.signature_url || '',
      data.bank_name || '', data.bank_account_no || '', data.bank_ifsc_code || '',
      data.bank_branch || '', data.bank_account_holder || companyName, data.bank_upi_id || '',
      regAddress, corpAddress, docPrefix, shouldBeDefault ? 1 : 0
    ]);

    return this.getById(res.insertId);
  }

  /**
   * Updates an existing company profile by ID (or updates the default company when ID is omitted).
   */
  static async update(data, targetId = null) {
    const resolvedId = targetId || data?.id || null;
    const existing = resolvedId ? await this.getById(resolvedId) : await this.get();

    if (!existing) {
      if (resolvedId) return null;
      return this.create({ ...data, is_default: 1 });
    }

    const regAddress = data.registered_address !== undefined
      ? String(data.registered_address || '').trim()
      : (data.address !== undefined ? String(data.address || '').trim() : (existing.registered_address || existing.address_line1 || ''));
    const corpAddress = data.corporate_address !== undefined
      ? String(data.corporate_address || '').trim()
      : (existing.corporate_address || '');
    const line1Safe = (data.address_line1 !== undefined ? String(data.address_line1 || '') : regAddress).substring(0, 255);
    const phoneVal = data.phone !== undefined
      ? String(data.phone || '')
      : (data.mobile_number !== undefined ? String(data.mobile_number || '') : existing.phone);
    const makeDefault = data.is_default === true || Number(data.is_default) === 1;
    const updatedName = data.company_name !== undefined ? data.company_name : existing.company_name;
    const docPrefix = data.doc_number_prefix !== undefined
      ? resolveDocPrefix(updatedName, data.doc_number_prefix)
      : (existing.doc_number_prefix || resolveDocPrefix(updatedName));

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const list = inMemoryStore.company_profile || [];
      const idx = list.findIndex(c => Number(c.id) === Number(existing.id));
      if (idx === -1) return null;
      if (makeDefault) {
        list.forEach(c => { c.is_default = 0; });
      }
      list[idx] = {
        ...list[idx],
        ...data,
        id: existing.id,
        address_line1: line1Safe,
        registered_address: regAddress,
        corporate_address: corpAddress,
        phone: phoneVal,
        mobile_number: phoneVal,
        doc_number_prefix: docPrefix,
        is_default: makeDefault ? 1 : existing.is_default
      };
      return normalizeCompanyRow(list[idx]);
    }

    if (makeDefault) {
      await query('UPDATE `company_profile` SET is_default = 0 WHERE id != ?', [existing.id]);
    }

    const updateSql = `
      UPDATE \`company_profile\` SET
        company_name = ?, tagline = ?, address_line1 = ?, address_line2 = ?,
        city = ?, state = ?, postal_code = ?, country = ?, email = ?,
        phone = ?, website = ?, pan_number = ?, gst_number = ?,
        currency_symbol = ?, currency_code = ?, authorized_signatory_name = ?,
        authorized_signatory_title = ?, logo_url = ?, stamp_url = ?, signature_url = ?,
        bank_name = ?, bank_account_no = ?, bank_ifsc_code = ?, bank_branch = ?,
        bank_account_holder = ?, bank_upi_id = ?,
        registered_address = ?, corporate_address = ?, doc_number_prefix = ?, is_default = ?
      WHERE id = ?
    `;

    await query(updateSql, [
      updatedName,
      data.tagline !== undefined ? data.tagline : existing.tagline,
      line1Safe,
      data.address_line2 !== undefined ? data.address_line2 : (data.registered_address !== undefined ? '' : existing.address_line2),
      data.city !== undefined ? data.city : (data.registered_address !== undefined ? '' : existing.city),
      data.state !== undefined ? data.state : (data.registered_address !== undefined ? '' : existing.state),
      data.postal_code !== undefined ? data.postal_code : (data.registered_address !== undefined ? '' : existing.postal_code),
      data.country !== undefined ? data.country : existing.country,
      data.email !== undefined ? data.email : existing.email,
      phoneVal,
      data.website !== undefined ? data.website : existing.website,
      data.pan_number !== undefined ? data.pan_number : existing.pan_number,
      data.gst_number !== undefined ? data.gst_number : existing.gst_number,
      data.currency_symbol !== undefined ? data.currency_symbol : existing.currency_symbol,
      data.currency_code !== undefined ? data.currency_code : existing.currency_code,
      data.authorized_signatory_name !== undefined ? data.authorized_signatory_name : existing.authorized_signatory_name,
      data.authorized_signatory_title !== undefined ? data.authorized_signatory_title : existing.authorized_signatory_title,
      data.logo_url !== undefined ? data.logo_url : existing.logo_url,
      data.stamp_url !== undefined ? data.stamp_url : (existing.stamp_url || ''),
      data.signature_url !== undefined ? data.signature_url : (existing.signature_url || ''),
      data.bank_name !== undefined ? data.bank_name : (existing.bank_name || ''),
      data.bank_account_no !== undefined ? data.bank_account_no : (existing.bank_account_no || ''),
      data.bank_ifsc_code !== undefined ? data.bank_ifsc_code : (existing.bank_ifsc_code || ''),
      data.bank_branch !== undefined ? data.bank_branch : (existing.bank_branch || ''),
      data.bank_account_holder !== undefined ? data.bank_account_holder : (existing.bank_account_holder || ''),
      data.bank_upi_id !== undefined ? data.bank_upi_id : (existing.bank_upi_id || ''),
      regAddress,
      corpAddress,
      docPrefix,
      makeDefault ? 1 : existing.is_default,
      existing.id
    ]);

    return this.getById(existing.id);
  }

  /**
   * Marks a company profile as the default active company.
   */
  static async setDefault(id) {
    const target = await this.getById(id);
    if (!target) return null;

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.company_profile = (inMemoryStore.company_profile || []).map(c => ({
        ...c,
        is_default: Number(c.id) === Number(id) ? 1 : 0
      }));
      return this.getById(id);
    }

    await query('UPDATE `company_profile` SET is_default = 0');
    await query('UPDATE `company_profile` SET is_default = 1 WHERE id = ?', [Number(id)]);
    return this.getById(id);
  }

  /**
   * Deletes a company profile (prevents deleting the last remaining company).
   */
  static async delete(id) {
    const all = await this.getAll();
    const target = all.find(c => Number(c.id) === Number(id));
    if (!target) return { deleted: false, reason: 'not_found' };
    if (all.length <= 1) {
      const err = new Error('At least one company profile must remain active.');
      err.statusCode = 400;
      throw err;
    }

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.company_profile = (inMemoryStore.company_profile || []).filter(c => Number(c.id) !== Number(id));
      if (target.is_default && inMemoryStore.company_profile.length > 0) {
        inMemoryStore.company_profile[0].is_default = 1;
      }
      return { deleted: true, id: Number(id) };
    }

    await query('DELETE FROM `company_profile` WHERE id = ?', [Number(id)]);
    if (target.is_default) {
      const remaining = await this.getAll();
      if (remaining.length > 0) {
        await query('UPDATE `company_profile` SET is_default = 1 WHERE id = ?', [remaining[0].id]);
      }
    }
    return { deleted: true, id: Number(id) };
  }
}

module.exports = CompanyModel;
