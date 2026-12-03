/**
 * @file vendorReportHtmlGenerator.js
 * @description Generates clean, print-ready A4 HTML reports for Vendor-Wise Payment Summaries
 * and complete Vendor Transaction Histories.
 */

const { formatCurrency } = require('../utils/currencyFormatter');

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
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return String(dateStr);
  }
}

function generateVendorReportHtml(report, company) {
  const { summary, vendorBreakdown, transactions, filters } = report;
  const currency = company?.currency_symbol || '₹';
  const compName = company?.company_name || 'WorkPulse Enterprise';
  const compAddress = company?.address || [
    company?.address_line1,
    company?.address_line2,
    company?.city,
    company?.state,
    company?.postal_code
  ].filter(Boolean).join(', ');

  const periodLabel = filters?.from_date || filters?.to_date
    ? `${filters.from_date ? formatDate(filters.from_date) : 'Start'} to ${filters.to_date ? formatDate(filters.to_date) : 'Today'}`
    : 'All Dates';

  const statusLabel = filters?.status === 'outstanding'
    ? 'Outstanding Vendors Only'
    : filters?.status === 'settled'
    ? 'Settled Vendors Only'
    : 'All Vendors';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Vendor Payment Report - ${escapeHtml(compName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Times New Roman", Times, serif; }
    body { color: #111827; font-size: 12.5px; line-height: 1.45; background: #ffffff; padding: 20px; }
    .container { max-width: 820px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 16px; }
    .company-title { font-size: 20px; font-weight: bold; color: #0f172a; }
    .company-sub { font-size: 12px; color: #475569; margin-top: 3px; }
    .report-title-box { text-align: right; }
    .report-title { font-size: 17px; font-weight: bold; color: #1e3a8a; text-transform: uppercase; letter-spacing: 0.04em; }
    .report-meta { font-size: 11.5px; color: #475569; margin-top: 4px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #f8fafc; }
    .kpi-label { font-size: 10.5px; text-transform: uppercase; color: #64748b; font-weight: bold; }
    .kpi-val { font-size: 15px; font-weight: bold; color: #0f172a; margin-top: 3px; }
    .section-title { font-size: 14px; font-weight: bold; color: #0f172a; margin: 16px 0 8px 0; border-left: 3px solid #1e3a8a; padding-left: 8px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: bold; color: #1e293b; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; }
    .badge-paid { background: #dcfce7; color: #166534; }
    .badge-partial { background: #fef3c7; color: #92400e; }
    .badge-pending { background: #fee2e2; color: #991b1b; }
    .badge-nodues { background: #f1f5f9; color: #475569; }
    .footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="no-print" style="margin-bottom: 14px; text-align: right;">
      <button onclick="window.print()" style="padding: 8px 16px; background: #1e3a8a; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 13px;">Print / Save as PDF</button>
    </div>

    <div class="header">
      <div>
        <div class="company-title">${escapeHtml(compName)}</div>
        ${compAddress ? `<div class="company-sub">${escapeHtml(compAddress)}</div>` : ''}
        ${company?.phone || company?.email ? `<div class="company-sub">${escapeHtml([company.phone, company.email].filter(Boolean).join(' • '))}</div>` : ''}
      </div>
      <div class="report-title-box">
        <div class="report-title">Vendor Payment Report</div>
        <div class="report-meta">Period: ${escapeHtml(periodLabel)}</div>
        <div class="report-meta">Filter: ${escapeHtml(statusLabel)} | Generated: ${escapeHtml(formatDate(report.generatedAt))}</div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-box">
        <div class="kpi-label">Vendors Included</div>
        <div class="kpi-val">${summary.vendorCount} (${summary.transactionCount} Txns)</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Payable</div>
        <div class="kpi-val">${escapeHtml(formatCurrency(summary.totalPayable, currency))}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Paid</div>
        <div class="kpi-val" style="color:#065f46;">${escapeHtml(formatCurrency(filters?.from_date || filters?.to_date ? summary.totalPaidInPeriod : summary.totalPaidAllTime, currency))}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Pending Balance</div>
        <div class="kpi-val" style="color:#991b1b;">${escapeHtml(formatCurrency(summary.totalPending, currency))}</div>
      </div>
    </div>

    <div class="section-title">Vendor-Wise Payment Summary</div>
    <table>
      <thead>
        <tr>
          <th>Code</th>
          <th>Vendor & Company</th>
          <th>Contact</th>
          <th class="num">Total Payable</th>
          <th class="num">Total Paid</th>
          <th class="num">Pending Balance</th>
          <th>Last Payment</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${vendorBreakdown.length === 0 ? `
          <tr><td colspan="8" style="text-align:center; color:#64748b; padding: 14px;">No vendor records found for the selected criteria.</td></tr>
        ` : vendorBreakdown.map(v => {
          const badgeClass =
            v.payment_status === 'Paid' ? 'badge-paid' :
            v.payment_status === 'Partial' ? 'badge-partial' :
            v.payment_status === 'Pending' ? 'badge-pending' : 'badge-nodues';
          return `
            <tr>
              <td><strong>${escapeHtml(v.vendor_code)}</strong></td>
              <td>
                <strong>${escapeHtml(v.vendor_name)}</strong>
                ${v.company_name ? `<br><span style="color:#475569;">${escapeHtml(v.company_name)}</span>` : ''}
              </td>
              <td>${escapeHtml(v.phone || '—')}${v.email ? `<br>${escapeHtml(v.email)}` : ''}</td>
              <td class="num">${escapeHtml(formatCurrency(v.total_payable, currency))}</td>
              <td class="num" style="color:#065f46; font-weight:bold;">${escapeHtml(formatCurrency(v.total_paid, currency))}</td>
              <td class="num" style="color:${v.pending_balance > 0 ? '#991b1b' : '#475569'}; font-weight:bold;">${escapeHtml(formatCurrency(v.pending_balance, currency))}</td>
              <td>${v.last_payment_date ? `${escapeHtml(formatDate(v.last_payment_date))}<br><span style="color:#64748b;">${escapeHtml(v.last_payment_method || '')}</span>` : '—'}</td>
              <td><span class="badge ${badgeClass}">${escapeHtml(v.payment_status)}</span></td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    <div class="section-title">Detailed Payment Transaction History (${transactions.length})</div>
    <table>
      <thead>
        <tr>
          <th>Receipt #</th>
          <th>Date</th>
          <th>Vendor / Company</th>
          <th>Method</th>
          <th>Txn / Bill Ref</th>
          <th>Description</th>
          <th class="num">Amount Paid</th>
        </tr>
      </thead>
      <tbody>
        ${transactions.length === 0 ? `
          <tr><td colspan="7" style="text-align:center; color:#64748b; padding: 14px;">No payment transactions found for the selected period.</td></tr>
        ` : transactions.map(tx => `
          <tr>
            <td><strong>${escapeHtml(tx.receipt_number)}</strong></td>
            <td>${escapeHtml(formatDate(tx.payment_date))}</td>
            <td><strong>${escapeHtml(tx.vendor_name)}</strong>${tx.company_name ? `<br><span style="color:#475569;">${escapeHtml(tx.company_name)}</span>` : ''}</td>
            <td>${escapeHtml(tx.payment_method)}</td>
            <td>${escapeHtml([tx.transaction_ref, tx.invoice_ref].filter(Boolean).join(' / ') || '—')}</td>
            <td>${escapeHtml(tx.description || tx.notes || '—')}</td>
            <td class="num" style="font-weight:bold; color:#065f46;">${escapeHtml(formatCurrency(tx.amount_paid, currency))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="footer">
      <span>Prepared by ${escapeHtml(compName)}</span>
      <span>System Generated Vendor Payment Statement</span>
    </div>
  </div>
</body>
</html>`;
}

module.exports = {
  generateVendorReportHtml
};
