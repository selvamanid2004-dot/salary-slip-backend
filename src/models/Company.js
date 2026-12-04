/**
 * @file Company.js
 * @description Data access layer for Company Profile information.
 */

const { query, inMemoryStore } = require('../config/database');

class CompanyModel {
  static async get() {
    let company = null;
    const rows = await query('SELECT * FROM `company_profile` LIMIT 1');
    if (rows && rows.length > 0) {
      company = rows[0];
    } else {
      company = inMemoryStore.company_profile[0] || null;
    }

    if (company) {
      const legacyAddr = [company.address_line1, company.address_line2, company.city, company.state, company.postal_code].filter(Boolean).join(', ');
      const regAddr = company.registered_address || company.address || legacyAddr;
      const corpAddr = company.corporate_address || '';
      return {
        ...company,
        registered_address: regAddr,
        corporate_address: corpAddr,
        address: regAddr,
        mobile_number: company.mobile_number || company.phone || '',
        logo_url: company.logo_url || '',
        stamp_url: company.stamp_url || '',
        signature_url: company.signature_url || ''
      };
    }

    return null;
  }

  static async update(data) {
    const existing = await this.get();
    const regAddress = data.registered_address !== undefined
      ? String(data.registered_address || '').trim()
      : (data.address !== undefined ? String(data.address || '').trim() : (existing?.registered_address || existing?.address_line1 || ''));
    const corpAddress = data.corporate_address !== undefined
      ? String(data.corporate_address || '').trim()
      : (existing?.corporate_address || '');
    const line1Safe = (data.address_line1 !== undefined ? String(data.address_line1 || '') : regAddress).substring(0, 255);

    if (!existing) {
      const insertSql = `
        INSERT INTO \`company_profile\` (
          company_name, tagline, address_line1, address_line2, city, state, postal_code,
          country, email, phone, website, pan_number, gst_number, currency_symbol, currency_code,
          authorized_signatory_name, authorized_signatory_title, logo_url, stamp_url, signature_url,
          bank_name, bank_account_no, bank_ifsc_code, bank_branch, bank_account_holder, bank_upi_id,
          registered_address, corporate_address
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await query(insertSql, [
        data.company_name, data.tagline || '', line1Safe, data.address_line2 || '',
        data.city || '', data.state || '', data.postal_code || '', data.country || 'India', data.email || '',
        data.phone || '', data.website || '', data.pan_number || '', data.gst_number || '',
        data.currency_symbol || '₹', data.currency_code || 'INR',
        data.authorized_signatory_name || 'HR Manager',
        data.authorized_signatory_title || 'Authorized Signatory',
        data.logo_url || '',
        data.stamp_url || '',
        data.signature_url || '',
        data.bank_name || '', data.bank_account_no || '', data.bank_ifsc_code || '',
        data.bank_branch || '', data.bank_account_holder || '', data.bank_upi_id || '',
        regAddress, corpAddress
      ]);
      return this.get();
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
        registered_address = ?, corporate_address = ?
      WHERE id = ?
    `;

    await query(updateSql, [
      data.company_name !== undefined ? data.company_name : existing.company_name,
      data.tagline !== undefined ? data.tagline : existing.tagline,
      line1Safe,
      data.address_line2 !== undefined ? data.address_line2 : (data.registered_address !== undefined ? '' : existing.address_line2),
      data.city !== undefined ? data.city : (data.registered_address !== undefined ? '' : existing.city),
      data.state !== undefined ? data.state : (data.registered_address !== undefined ? '' : existing.state),
      data.postal_code !== undefined ? data.postal_code : (data.registered_address !== undefined ? '' : existing.postal_code),
      data.country !== undefined ? data.country : existing.country,
      data.email !== undefined ? data.email : existing.email,
      data.phone !== undefined ? data.phone : existing.phone,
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
      existing.id
    ]);

    // Also update in-memory cache if applicable
    if (inMemoryStore.company_profile.length > 0) {
      Object.assign(inMemoryStore.company_profile[0], {
        ...data,
        address_line1: line1Safe,
        registered_address: regAddress,
        corporate_address: corpAddress
      });
    }

    return this.get();
  }
}

module.exports = CompanyModel;
