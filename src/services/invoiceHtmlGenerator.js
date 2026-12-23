/**
 * @file invoiceHtmlGenerator.js
 * @description Generates clean, modern, print-ready HTML for IT Company Invoices and Quotations.
 * Optimized for A4 printing and PDF generation with Times New Roman typography,
 * properly scaled logo, single currency symbols, and without Terms and Conditions.
 */

const { formatCurrency } = require('../utils/currencyFormatter');
const { normalizeAdditionalCharges, formatCustomerNameWithMr, resolveServiceSacCode } = require('./billingCalculator');

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(dateStr) {
  if (!dateStr) return 'N/A';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return dateStr;
  }
}

function generateInvoiceHtml(invoice, company) {
  const isQuotation = String(invoice.doc_type || '').trim().toLowerCase() === 'quotation';
  const isGst = invoice.bill_type === 'gst';

  const docTitle = isQuotation
    ? (isGst ? 'SERVICE QUOTATION' : 'QUOTATION')
    : (isGst ? 'TAX INVOICE' : 'NON-GST INVOICE');

  const docNumberLabel = isQuotation ? 'Quotation No:' : 'Invoice No:';
  const dateLabel = isQuotation ? 'Quote Date:' : 'Invoice Date:';

  const currencySymbol = invoice.currency_symbol || company?.currency_symbol || '₹';

  // Parse items safely
  let items = [];
  if (Array.isArray(invoice.items)) {
    items = invoice.items;
  } else if (typeof invoice.items === 'string') {
    try {
      items = JSON.parse(invoice.items);
    } catch {
      items = [];
    }
  }

  const serviceItems = items.filter(it => it.item_type !== 'product').map(it => ({
    ...it,
    sac_code: resolveServiceSacCode({ ...it, item_type: 'service' })
  }));
  const productItems = items
    .filter(it => it.item_type === 'product')
    .map(it => ({
      ...it,
      sac_code: resolveServiceSacCode({ ...it, item_type: 'product' })
    }));
  const hasServices = serviceItems.length > 0;
  const hasProducts = productItems.length > 0;
  const showServiceSacCol = isGst || serviceItems.some(it => Boolean(it.sac_code));
  const showProductHsnCol = isGst || productItems.some(it => Boolean(it.sac_code));
  const formattedClientName = formatCustomerNameWithMr(invoice.client_name);
  const billingSectionTitle = hasServices && hasProducts
    ? 'Services & Products Billing'
    : (hasProducts ? 'Products Billing' : 'IT Services Billing');

  const formatServiceMetric = (item) => {
    if (item && item.metric_type === 'tenure') {
      const raw = String(item.tenure || '').trim();
      if (!raw) return 'Tenure: —';
      if (/^\d+(\.\d+)?$/.test(raw)) {
        return `Tenure: ${raw} ${Number(raw) === 1 ? 'Month' : 'Months'}`;
      }
      return `Tenure: ${raw}`;
    }
    const q = item && item.qty !== undefined && item.qty !== null && String(item.qty).trim() !== ''
      ? String(item.qty).trim()
      : '—';
    return `QNT: ${q}`;
  };

  const renderItemsTable = (sectionItems, kind, showSectionHeading) => {
    if (!sectionItems || sectionItems.length === 0) return '';
    const isProduct = kind === 'product';
    const headingText = isProduct ? 'Products' : 'IT Services';

    if (!isProduct) {
      return `
        ${showSectionHeading ? `<div class="section-label" style="margin-bottom: 6px;">${headingText}</div>` : ''}
        <table class="items-table">
          <thead>
            <tr>
              <th style="width: 6%;" class="text-center">#</th>
              <th style="width: ${showServiceSacCol ? '46%' : '56%'};">Service Description</th>
              ${showServiceSacCol ? `<th style="width: 12%; font-family: 'Times New Roman', Times, serif;" class="text-center">SAC Code</th>` : ''}
              <th style="width: ${showServiceSacCol ? '18%' : '20%'};" class="text-center">QNT / Tenure</th>
              <th style="width: 18%;" class="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${sectionItems.map((item, idx) => `
              <tr>
                <td class="text-center" style="color: #4b5563;">${idx + 1}</td>
                <td>
                  <div class="service-name">${escapeHtml(item.service_title || item.title)}</div>
                  ${item.description ? `<div class="service-desc">${escapeHtml(item.description)}</div>` : ''}
                </td>
                ${showServiceSacCol ? `<td class="text-center" style="font-family: 'Times New Roman', Times, serif;"><span class="sac-badge">${escapeHtml(item.sac_code || '—')}</span></td>` : ''}
                <td class="text-center">${escapeHtml(formatServiceMetric(item))}</td>
                <td class="text-right" style="font-weight: 800; color: #111827;">${formatCurrency(item.amount ?? item.rate ?? 0, currencySymbol)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    return `
      ${showSectionHeading ? `<div class="section-label" style="margin-bottom: 6px;">${headingText}</div>` : ''}
      <table class="items-table">
        <thead>
          <tr>
            <th style="width: 6%;" class="text-center">#</th>
            <th style="width: ${showProductHsnCol ? '44%' : '58%'};">Product Description</th>
            ${showProductHsnCol ? `<th style="width: 14%; font-family: 'Times New Roman', Times, serif;" class="text-center">HSN Code</th>` : ''}
            <th style="width: 10%;" class="text-center">Qty</th>
            <th style="width: 12%;" class="text-right">Price</th>
            <th style="width: 14%;" class="text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          ${sectionItems.map((item, idx) => {
            const pQty = item.qty !== undefined && item.qty !== null && String(item.qty).trim() !== ''
              ? Math.max(0, parseFloat(item.qty) || 0)
              : 1;
            const pRate = Math.max(0, parseFloat(item.rate) || 0);
            const pAmount = (item.amount !== undefined && item.amount !== null && !Number.isNaN(Number(item.amount)))
              ? Number(item.amount)
              : Math.round(pQty * pRate * 100) / 100;
            return `
            <tr>
              <td class="text-center" style="color: #4b5563;">${idx + 1}</td>
              <td>
                <div class="service-name">${escapeHtml(item.service_title || item.product_name || item.title)}</div>
                ${item.description ? `<div class="service-desc">${escapeHtml(item.description)}</div>` : ''}
              </td>
              ${showProductHsnCol ? `<td class="text-center" style="font-family: 'Times New Roman', Times, serif;"><span class="sac-badge" style="white-space: nowrap;">${escapeHtml(item.sac_code || '—')}</span></td>` : ''}
              <td class="text-center">${pQty}</td>
              <td class="text-right">${formatCurrency(pRate, currencySymbol)}</td>
              <td class="text-right" style="font-weight: 700; color: #111827;">${formatCurrency(pAmount, currencySymbol)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    `;
  };

  // Isolated Company info: match linked company only, prioritizing document snapshot first to avoid cross-company bleed
  const linkedCompany = (company && (!invoice.company_id || Number(company.id) === Number(invoice.company_id)))
    ? company
    : null;
  const compName = invoice.company_name || linkedCompany?.company_name || 'WorkPulse Inc.';
  const compTagline = (invoice.company_tagline !== undefined && invoice.company_tagline !== null)
    ? invoice.company_tagline
    : (linkedCompany?.tagline || '');
  const compRegisteredAddress = (invoice.company_registered_address !== undefined && invoice.company_registered_address !== null && invoice.company_registered_address !== '')
    ? invoice.company_registered_address
    : (invoice.company_address || linkedCompany?.registered_address || linkedCompany?.address || [
      linkedCompany?.address_line1,
      linkedCompany?.address_line2,
      linkedCompany?.city,
      linkedCompany?.state,
      linkedCompany?.postal_code
    ].filter(Boolean).join(', '));
  const compCorporateAddress = (invoice.company_corporate_address !== undefined && invoice.company_corporate_address !== null)
    ? invoice.company_corporate_address
    : (linkedCompany?.corporate_address || '');
  const compPhone = invoice.company_phone || linkedCompany?.phone || linkedCompany?.mobile_number || '';
  const compEmail = invoice.company_email || linkedCompany?.email || '';
  const compGstin = invoice.company_gstin || linkedCompany?.gst_number || '';
  const compLogo = (invoice.company_logo !== undefined && invoice.company_logo !== null)
    ? (invoice.company_logo || (invoice.company_id ? '' : (linkedCompany?.logo_url || '')))
    : (linkedCompany?.logo_url || '');
  const compStamp = (invoice.company_stamp !== undefined && invoice.company_stamp !== null)
    ? (invoice.company_stamp || (invoice.company_id ? '' : (linkedCompany?.stamp_url || '')))
    : (linkedCompany?.stamp_url || '');
  const compSignature = (invoice.company_signature !== undefined && invoice.company_signature !== null)
    ? (invoice.company_signature || (invoice.company_id ? '' : (linkedCompany?.signature_url || '')))
    : (linkedCompany?.signature_url || '');
  const hasStampOrSig = Boolean(compStamp || compSignature);

  // Bank Details
  const bankName = invoice.bank_name || linkedCompany?.bank_name || '';
  const bankAccount = invoice.bank_account_no || linkedCompany?.bank_account_no || '';
  const bankIfsc = invoice.bank_ifsc || linkedCompany?.bank_ifsc_code || '';
  const bankBranch = invoice.bank_branch || linkedCompany?.bank_branch || '';
  const bankHolder = invoice.bank_account_holder || linkedCompany?.bank_account_holder || compName;
  const bankUpi = invoice.bank_upi_id || linkedCompany?.bank_upi_id || '';

  const hasBankDetails = Boolean(bankName || bankAccount || bankIfsc || bankBranch || bankUpi);

  // Derive CGST / SGST display percentages cleanly (supports custom unequal rates & 0%)
  const taxableVal = Math.max(0, (Number(invoice.subtotal) || 0) - (Number(invoice.discount_amount) || 0));
  const cgstAmt = Number(invoice.cgst_amount) || 0;
  const sgstAmt = Number(invoice.sgst_amount) || 0;
  const resolvedCgstRate = invoice.cgst_rate !== undefined && invoice.cgst_rate !== null
    ? Number(invoice.cgst_rate)
    : (taxableVal > 0 && Math.abs(cgstAmt - sgstAmt) > 0.01
      ? Math.round((cgstAmt / taxableVal) * 10000) / 100
      : Math.round(((Number(invoice.gst_rate ?? 0)) / 2) * 100) / 100);
  const resolvedSgstRate = invoice.sgst_rate !== undefined && invoice.sgst_rate !== null
    ? Number(invoice.sgst_rate)
    : (taxableVal > 0 && Math.abs(cgstAmt - sgstAmt) > 0.01
      ? Math.round((sgstAmt / taxableVal) * 10000) / 100
      : Math.round(((Number(invoice.gst_rate ?? 0)) / 2) * 100) / 100);

  const { additional_charges_details: additionalChargesList } =
    normalizeAdditionalCharges(invoice.additional_charges_details, invoice.additional_charges);

  const roundOffVal = Math.round((parseFloat(invoice.round_off) || 0) * 100) / 100;
  const roundOffFormatted = roundOffVal > 0
    ? `+${formatCurrency(roundOffVal, currencySymbol)}`
    : roundOffVal < 0
      ? `-${formatCurrency(Math.abs(roundOffVal), currencySymbol)}`
      : formatCurrency(0, currencySymbol);

  // Parse Terms & Conditions lines
  const termsLines = String(invoice.terms || '')
    .split(/\r?\n/)
    .map(t => t.trim())
    .filter(Boolean);

  // Dynamic density scaling so standard/medium docs keep Signature on Page 1
  const totalDescChars = items.reduce((acc, it) => acc + String(it.description || '').length, 0);
  const contentWeight =
    items.length * 2 +
    termsLines.length +
    (hasServices && hasProducts ? 2 : 0) +
    Math.floor(totalDescChars / 140);
  const isTight = contentWeight >= 16;
  const isCompact = !isTight && contentWeight >= 8;

  // Filter unwanted sentence or quotation validity text from notes when converted to invoice
  let cleanedNotes = (invoice.notes || '')
    .replace(/Thank you for your business\.\s*Net payable within 15 days\./gi, '')
    .trim();
  if (!isQuotation) {
    cleanedNotes = cleanedNotes.replace(/Quotation valid for[^.\n]*\.?/gi, '').trim();
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(docTitle)} - ${escapeHtml(invoice.doc_number)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: ${isTight ? '6mm 8mm' : '8mm 10mm'};
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: "Times New Roman", Times, serif;
    }
    body {
      font-family: "Times New Roman", Times, serif;
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
      font-weight: 700;
      line-height: ${isTight ? '1.32' : isCompact ? '1.38' : '1.44'};
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .invoice-container {
      width: 800px;
      margin: 0 auto;
      padding: ${isTight ? '14px 22px' : isCompact ? '18px 26px' : '24px 32px'};
      background: #ffffff;
    }

    /* Top Header */
    .header-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${isTight ? '6px' : isCompact ? '8px' : '12px'};
    }
    .header-table td {
      vertical-align: top;
    }
    .company-logo {
      max-height: ${isTight ? '60px' : isCompact ? '74px' : '92px'};
      max-width: 250px;
      width: auto;
      height: auto;
      object-fit: contain;
      margin-bottom: ${isTight ? '6px' : isCompact ? '8px' : '10px'};
      display: block;
    }
    .company-name {
      font-size: ${isTight ? '19px' : isCompact ? '20.5px' : '22px'};
      font-weight: 900;
      color: #0f172a;
      letter-spacing: 0.01em;
      line-height: 1.2;
    }
    .company-tagline {
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
      font-weight: 700;
      color: #1e293b;
      font-style: italic;
      margin-top: 2px;
    }
    .company-info {
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
      font-weight: 700;
      color: #0f172a;
      margin-top: 5px;
      line-height: ${isTight ? '1.32' : isCompact ? '1.38' : '1.44'};
    }
    .doc-title-block {
      text-align: right;
    }
    .doc-badge {
      display: inline-block;
      font-size: ${isTight ? '19px' : isCompact ? '20.5px' : '22px'};
      font-weight: 900;
      letter-spacing: 0.04em;
      color: ${isGst ? '#1e3a8a' : '#065f46'};
      text-transform: uppercase;
    }
    .doc-type-sub {
      display: inline-block;
      background: ${isGst ? '#eff6ff' : '#ecfdf5'};
      color: ${isGst ? '#1e40af' : '#047857'};
      border: 1.5px solid ${isGst ? '#93c5fd' : '#6ee7b7'};
      padding: 2px 9px;
      border-radius: 3px;
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      margin-top: 4px;
    }
    .doc-meta-table {
      margin-top: 10px;
      margin-left: auto;
      border-collapse: collapse;
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
    }
    .doc-meta-table td {
      padding: 2px 6px;
    }
    .doc-meta-label {
      color: #1e293b;
      font-weight: 700;
      text-align: right;
    }
    .doc-meta-val {
      color: #0f172a;
      font-weight: 800;
      text-align: right;
    }

    .divider {
      height: 2px;
      background: #e5e7eb;
      margin: ${isTight ? '6px 0 8px 0' : isCompact ? '8px 0 12px 0' : '10px 0 14px 0'};
    }

    /* Client and Billing Information */
    .bill-to-grid {
      width: 100%;
      border-collapse: separate;
      border-spacing: 12px 0;
      margin-bottom: ${isTight ? '10px' : isCompact ? '12px' : '14px'};
      margin-left: -12px;
      margin-right: -12px;
    }
    .bill-to-box {
      width: 58%;
      vertical-align: top;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: ${isTight ? '8px 10px' : isCompact ? '10px 12px' : '12px 14px'};
    }
    .bank-quick-box {
      width: 42%;
      vertical-align: top;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: ${isTight ? '8px 10px' : isCompact ? '10px 12px' : '12px 14px'};
    }
    .section-label {
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #1e3a8a;
      margin-bottom: 4px;
    }
    .client-title {
      font-size: 15.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .client-company {
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
      font-weight: 700;
      color: #1e293b;
      margin-top: 2px;
    }
    .client-detail-text {
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
      font-weight: 700;
      color: #1e293b;
      margin-top: 4px;
      line-height: ${isTight ? '1.32' : isCompact ? '1.38' : '1.44'};
    }

    /* IT Services Line Items Table */
    .items-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${isTight ? '10px' : isCompact ? '12px' : '14px'};
    }
    .items-table thead {
      display: table-header-group;
    }
    .items-table tr,
    .words-box,
    .bank-card,
    .totals-table,
    .terms-item,
    .footer-section,
    .sign-box {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .items-table th {
      background: #111827;
      color: #ffffff;
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: ${isTight ? '6px 8px' : isCompact ? '7px 9px' : '8px 10px'};
      text-align: left;
    }
    .items-table th.text-right,
    .items-table td.text-right {
      text-align: right;
    }
    .items-table th.text-center,
    .items-table td.text-center {
      text-align: center;
    }
    .items-table td {
      padding: ${isTight ? '5px 8px' : isCompact ? '6px 9px' : '8px 10px'};
      border-bottom: 1px solid #cbd5e1;
      vertical-align: top;
      font-size: ${isTight ? '11.5px' : isCompact ? '12.5px' : '13px'};
      font-weight: 700;
      color: #0f172a;
    }
    .items-table tr:nth-child(even) td {
      background-color: #f9fafb;
    }
    .service-name {
      font-weight: 800;
      color: #0f172a;
      font-size: ${isTight ? '12.5px' : isCompact ? '13px' : '13.5px'};
    }
    .service-desc {
      font-size: ${isTight ? '11px' : isCompact ? '11.5px' : '12px'};
      font-weight: 700;
      color: #1e293b;
      margin-top: 2px;
      white-space: pre-line;
    }
    .sac-badge {
      display: inline-block;
      font-family: 'Times New Roman', Times, serif;
      font-size: 12px;
      font-weight: 800;
      background: #f1f5f9;
      color: #0f172a;
      padding: 2px 7px;
      border-radius: 3px;
    }

    /* Financials & Calculation section */
    .bottom-section {
      width: 100%;
      border-collapse: collapse;
      margin-top: 14px;
    }
    .bottom-section td {
      vertical-align: top;
    }
    .bank-and-words {
      width: 56%;
      padding-right: 16px;
    }
    .totals-box {
      width: 44%;
    }
    .totals-table {
      width: 100%;
      border-collapse: collapse;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      overflow: hidden;
    }
    .totals-table td {
      padding: 8px 14px;
      font-size: 13.5px;
      font-weight: 700;
    }
    .totals-label {
      color: #0f172a;
      font-weight: 800;
    }
    .totals-val {
      text-align: right;
      font-weight: 800;
      color: #0f172a;
    }
    .grand-total-row td {
      background: #0f172a;
      color: #ffffff;
      padding: 12px 14px;
      font-size: 15.5px;
      font-weight: 900;
    }
    .grand-total-row .totals-val {
      color: #ffffff;
      font-size: 18px;
      font-weight: 900;
    }

    /* Words Box */
    .words-box {
      background: #f3f4f6;
      border-left: 4px solid #1e3a8a;
      padding: 10px 14px;
      border-radius: 0 4px 4px 0;
      margin-bottom: 14px;
    }
    .words-title {
      font-size: 11.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #1e3a8a;
    }
    .words-text {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 3px;
    }

    /* Bank Account Block */
    .bank-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 12px 14px;
      background: #f9fafb;
      margin-bottom: 14px;
    }
    .bank-title {
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #1e3a8a;
      margin-bottom: 8px;
    }
    .bank-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      font-weight: 700;
    }
    .bank-table td {
      padding: 2px 0;
    }
    .bank-lbl {
      width: 132px;
      color: #1e293b;
      font-weight: 700;
    }
    .bank-v {
      color: #0f172a;
      font-weight: 800;
    }

    /* Terms & Conditions */
    .terms-card {
      margin-top: ${isTight ? '8px' : isCompact ? '10px' : '14px'};
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: ${isTight ? '8px 12px' : isCompact ? '9px 14px' : '10px 14px'};
      background: #f9fafb;
    }
    .terms-title {
      font-size: 11.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #1e3a8a;
      margin-bottom: 5px;
    }
    .terms-list {
      font-size: ${isTight ? '11px' : isCompact ? '11.5px' : '12px'};
      font-weight: 700;
      color: #0f172a;
      line-height: ${isTight ? '1.32' : isCompact ? '1.38' : '1.44'};
    }
    .terms-item {
      margin-bottom: 2px;
    }

    /* Footer: Authorized Signatory */
    .footer-section {
      margin-top: ${hasStampOrSig ? (isTight ? '6px' : isCompact ? '8px' : '12px') : (isTight ? '10px' : isCompact ? '14px' : '20px')};
      padding-top: ${hasStampOrSig ? (isTight ? '2px' : isCompact ? '4px' : '6px') : (isTight ? '4px' : isCompact ? '6px' : '10px')};
      display: flex;
      justify-content: flex-end;
      align-items: flex-end;
    }
    .sign-box {
      text-align: right;
      min-width: ${hasStampOrSig ? '265px' : '220px'};
    }
    .sign-media-row {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 14px;
      margin-bottom: 6px;
    }
    .sign-stamp-img {
      width: ${isTight ? '76px' : isCompact ? '88px' : '104px'};
      height: ${isTight ? '76px' : isCompact ? '88px' : '104px'};
      object-fit: contain;
      display: block;
      flex-shrink: 0;
    }
    .sign-sig-img {
      max-height: ${isTight ? '32px' : isCompact ? '38px' : '42px'};
      max-width: ${isTight ? '120px' : isCompact ? '132px' : '145px'};
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      flex-shrink: 0;
    }
    .sign-line {
      width: ${hasStampOrSig ? '255px' : '180px'};
      border-top: 1.5px solid #1e293b;
      margin-left: auto;
      margin-bottom: 6px;
    }
    .sign-title {
      font-size: 13.5px;
      font-weight: 700;
      color: #111827;
    }
    .sign-subtitle {
      font-size: 12px;
      color: #4b5563;
      margin-top: 2px;
    }

    @media print {
      body {
        background: #ffffff;
      }
      .invoice-container {
        padding: 0;
        width: 100%;
        max-width: 100%;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="invoice-container">
    <!-- Header -->
    <table class="header-table">
      <tr>
        <td style="width: 56%; padding-right: 16px;">
          ${compLogo ? `<img src="${compLogo}" alt="Company Logo" class="company-logo" />` : ''}
          <div class="company-name">${escapeHtml(compName)}</div>
          ${compTagline ? `<div class="company-tagline">${escapeHtml(compTagline)}</div>` : ''}
          <div class="company-info">
            ${compCorporateAddress ? `<div><strong>Corporate Address:</strong> ${escapeHtml(compCorporateAddress)}</div>` : ''}
            ${compRegisteredAddress ? `<div><strong>Registered Office:</strong> ${escapeHtml(compRegisteredAddress)}</div>` : ''}
            ${compPhone ? `<div><strong>Phone:</strong> ${escapeHtml(compPhone)}</div>` : ''}
            ${compEmail ? `<div><strong>Email:</strong> ${escapeHtml(compEmail)}</div>` : ''}
            ${isGst && compGstin ? `<div><strong>GSTIN:</strong> ${escapeHtml(compGstin)}</div>` : ''}
          </div>
        </td>
        <td style="width: 42%;">
          <div class="doc-title-block">
            <div class="doc-badge">${escapeHtml(docTitle)}</div>
            <div>
              <span class="doc-type-sub">${isGst
                ? (isQuotation ? 'GST Compliant' : 'GST Invoice')
                : (isQuotation ? 'Standard Quotation' : 'Non-GST Invoice')}</span>
            </div>
            <table class="doc-meta-table">
              <tr>
                <td class="doc-meta-label">${docNumberLabel}</td>
                <td class="doc-meta-val">${escapeHtml(invoice.doc_number)}</td>
              </tr>
              <tr>
                <td class="doc-meta-label">${dateLabel}</td>
                <td class="doc-meta-val">${formatDate(invoice.issue_date)}</td>
              </tr>
              <tr>
                <td class="doc-meta-label">Status:</td>
                <td class="doc-meta-val" style="text-transform: capitalize;">${escapeHtml(invoice.status || 'Draft')}</td>
              </tr>
            </table>
          </div>
        </td>
      </tr>
    </table>

    <div class="divider"></div>

    <!-- Client / Bill To -->
    <table class="bill-to-grid">
      <tr>
        <td class="bill-to-box">
          <div class="section-label">Bill To / Client Details</div>
          <div class="client-title">${escapeHtml(formattedClientName)}</div>
          ${invoice.client_company ? `<div class="client-company">${escapeHtml(invoice.client_company)}</div>` : ''}
          <div class="client-detail-text">
            ${invoice.client_address ? `<div>${escapeHtml(invoice.client_address)}</div>` : ''}
            ${(invoice.client_city || invoice.client_state || invoice.client_pincode) ? `
              <div>${[invoice.client_city, invoice.client_state, invoice.client_pincode].filter(Boolean).map(escapeHtml).join(', ')}</div>
            ` : ''}
            ${invoice.client_phone ? `<div><strong>Phone:</strong> ${escapeHtml(invoice.client_phone)}</div>` : ''}
            ${invoice.client_email ? `<div><strong>Email:</strong> ${escapeHtml(invoice.client_email)}</div>` : ''}
            ${isGst && invoice.client_gstin ? `<div><strong>Client GSTIN:</strong> ${escapeHtml(invoice.client_gstin)}</div>` : ''}
          </div>
        </td>
        <td class="bank-quick-box">
          <div class="section-label">${billingSectionTitle}</div>
          <div style="font-size: 13px; color: #374151; line-height: 1.55;">
            <div><strong>Billing Type:</strong> ${isGst ? (isQuotation ? 'GST Quotation' : 'GST Invoice') : (isQuotation ? 'Standard Quotation' : 'Non-GST Invoice')}</div>
            <div><strong>Currency:</strong> ${escapeHtml(currencySymbol)} INR</div>
            ${isGst ? (hasServices && hasProducts
              ? `<div><strong>Category:</strong> IT Services & Products</div>`
              : hasProducts
                ? `<div><strong>Category:</strong> Product Supply</div>`
                : `<div><strong>Category:</strong> IT Services</div>`) : ''}
            ${cleanedNotes ? `<div style="margin-top: 8px; font-style: italic; color: #4b5563; border-top: 1px dashed #d1d5db; padding-top: 6px;">"${escapeHtml(cleanedNotes)}"</div>` : ''}
          </div>
        </td>
      </tr>
    </table>

    <!-- Services & Products Tables -->
    ${renderItemsTable(serviceItems, 'service', hasServices && hasProducts)}
    ${renderItemsTable(productItems, 'product', hasServices && hasProducts)}

    <!-- Financials & Bank Details -->
    <table class="bottom-section">
      <tr>
        <td class="bank-and-words">
          <!-- Total in words -->
          <div class="words-box">
            <div class="words-title">Grand Total in Words</div>
            <div class="words-text">${escapeHtml(invoice.grand_total_in_words || 'Zero Rupees Only')}</div>
          </div>

          <!-- Company Bank Account Details -->
          ${hasBankDetails ? `
          <div class="bank-card">
            <div class="bank-title">Company Bank Account Details</div>
            <table class="bank-table">
              <tbody>
                ${bankHolder ? `<tr><td class="bank-lbl">Account Name:</td><td class="bank-v">${escapeHtml(bankHolder)}</td></tr>` : ''}
                ${bankName ? `<tr><td class="bank-lbl">Bank Name:</td><td class="bank-v">${escapeHtml(bankName)}</td></tr>` : ''}
                ${bankAccount ? `<tr><td class="bank-lbl">Account Number:</td><td class="bank-v">${escapeHtml(bankAccount)}</td></tr>` : ''}
                ${bankIfsc ? `<tr><td class="bank-lbl">IFSC Code:</td><td class="bank-v">${escapeHtml(bankIfsc)}</td></tr>` : ''}
                ${bankBranch ? `<tr><td class="bank-lbl">Branch Name:</td><td class="bank-v">${escapeHtml(bankBranch)}</td></tr>` : ''}
                ${bankUpi ? `<tr><td class="bank-lbl">UPI ID:</td><td class="bank-v">${escapeHtml(bankUpi)}</td></tr>` : ''}
              </tbody>
            </table>
          </div>
          ` : ''}
        </td>

        <td class="totals-box">
          <table class="totals-table">
            <tr>
              <td class="totals-label">Subtotal:</td>
              <td class="totals-val">${formatCurrency(invoice.subtotal || 0, currencySymbol)}</td>
            </tr>
            ${parseFloat(invoice.discount_amount) > 0 ? `
            <tr>
              <td class="totals-label">Discount ${invoice.discount_rate > 0 ? `(${invoice.discount_rate}%)` : ''}:</td>
              <td class="totals-val" style="color: #dc2626;">-${formatCurrency(invoice.discount_amount, currencySymbol)}</td>
            </tr>
            <tr>
              <td class="totals-label">Taxable Amount:</td>
              <td class="totals-val">${formatCurrency((invoice.subtotal || 0) - (invoice.discount_amount || 0), currencySymbol)}</td>
            </tr>` : ''}

            ${isGst ? `
              ${invoice.tax_type === 'igst' ? `
                <tr>
                  <td class="totals-label">IGST (${invoice.gst_rate ?? 0}%):</td>
                  <td class="totals-val">${formatCurrency(invoice.igst_amount ?? invoice.total_tax ?? 0, currencySymbol)}</td>
                </tr>
              ` : `
                <tr>
                  <td class="totals-label">CGST (${resolvedCgstRate}%):</td>
                  <td class="totals-val">${formatCurrency(invoice.cgst_amount || 0, currencySymbol)}</td>
                </tr>
                <tr>
                  <td class="totals-label">SGST (${resolvedSgstRate}%):</td>
                  <td class="totals-val">${formatCurrency(invoice.sgst_amount || 0, currencySymbol)}</td>
                </tr>
              `}
              <tr>
                <td class="totals-label" style="color: #1e3a8a; font-weight: 700; border-top: 1px solid #e5e7eb;">Total GST:</td>
                <td class="totals-val" style="color: #1e3a8a; border-top: 1px solid #e5e7eb;">${formatCurrency(invoice.total_tax || 0, currencySymbol)}</td>
              </tr>
            ` : ''}

            ${additionalChargesList.map(ch => `
            <tr>
              <td class="totals-label" style="border-top: 1px solid #e5e7eb;">${escapeHtml(ch.label || 'Additional Charges')}:</td>
              <td class="totals-val" style="border-top: 1px solid #e5e7eb;">+${formatCurrency(ch.amount, currencySymbol)}</td>
            </tr>`).join('')}

            <tr>
              <td class="totals-label" style="border-top: 1px solid #e5e7eb;">Round Off:</td>
              <td class="totals-val" style="border-top: 1px solid #e5e7eb; color: ${roundOffVal < 0 ? '#dc2626' : roundOffVal > 0 ? '#047857' : '#0f172a'};">${roundOffFormatted}</td>
            </tr>

            <tr class="grand-total-row">
              <td>Grand Total:</td>
              <td class="totals-val">${formatCurrency(invoice.grand_total || 0, currencySymbol)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Terms & Conditions -->
    ${termsLines.length > 0 ? `
    <div class="terms-card">
      <div class="terms-title">Terms &amp; Conditions</div>
      <div class="terms-list">
        ${termsLines.map((line, i) => `<div class="terms-item">${/^\d+[\).\s]|^[•\-\*]/.test(line) ? escapeHtml(line) : `${i + 1}. ${escapeHtml(line)}`}</div>`).join('')}
      </div>
    </div>
    ` : ''}

    <!-- Footer: Authorized Signatory -->
    <div class="footer-section">
      <div class="sign-box">
        ${hasStampOrSig ? `
        <div class="sign-media-row">
          ${compStamp ? `<img src="${compStamp}" alt="Company Stamp" class="sign-stamp-img" />` : ''}
          ${compSignature ? `<img src="${compSignature}" alt="Authorized Signature" class="sign-sig-img" />` : ''}
        </div>
        ` : ''}
        <div class="sign-line"></div>
        <div class="sign-title">For ${escapeHtml(compName)}</div>
        <div class="sign-subtitle">Authorized Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

module.exports = {
  generateInvoiceHtml
};
