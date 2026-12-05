/**
 * @file billingCalculator.js
 * @description IT Service catalog, pricing, tax, and total calculation engine.
 * Supports both GST and Non-GST bill computations according to Indian IT service billing standards.
 */

const { numberToWords } = require('../utils/numberToWords');

// Standard Indian IT Service Catalog with standard HSN/SAC codes
const IT_SERVICES_CATALOG = [
  {
    title: 'Website Development',
    sac_code: '998314',
    description: 'Custom responsive web application design, frontend architecture, and deployment.'
  },
  {
    title: 'Mobile App Development',
    sac_code: '998314',
    description: 'Native or cross-platform iOS & Android mobile application development and publishing.'
  },
  {
    title: 'Custom Software Development',
    sac_code: '998314',
    description: 'Bespoke enterprise software architecture, business logic implementation, and API integration.'
  },
  {
    title: 'UI/UX Design & Prototyping',
    sac_code: '998314',
    description: 'User research, wireframing, high-fidelity Figma mockups, and responsive component library.'
  },
  {
    title: 'Digital Marketing & PPC Campaign',
    sac_code: '998313',
    description: 'Targeted multi-channel ad campaign management, performance analytics, and conversion optimization.'
  },
  {
    title: 'Search Engine Optimization (SEO)',
    sac_code: '998313',
    description: 'Technical SEO audit, on-page optimization, content strategy, keyword research, and SERP monitoring.'
  },
  {
    title: 'Cloud Architecture & DevOps Setup',
    sac_code: '998315',
    description: 'Cloud infrastructure provisioning (AWS/GCP/Azure), CI/CD pipelines, containerization, and monitoring.'
  },
  {
    title: 'API Integration & Backend Architecture',
    sac_code: '998314',
    description: 'RESTful/GraphQL API design, database schema optimization, microservices, and security audits.'
  },
  {
    title: 'Website Maintenance & Support',
    sac_code: '998313',
    description: 'Monthly SLA uptime monitoring, security patches, regular backups, and feature enhancements.'
  },
  {
    title: 'QA & Software Testing',
    sac_code: '998316',
    description: 'Manual and automated regression, load, unit, and end-to-end software quality assurance.'
  },
  {
    title: 'Cybersecurity & Code Audit',
    sac_code: '998319',
    description: 'Vulnerability assessment, penetration testing, compliance checks, and secure code review.'
  },
  {
    title: 'E-Commerce Solution Development',
    sac_code: '998314',
    description: 'Full-featured online store setup, payment gateway integrations, catalog, and order management.'
  }
];

// Predefined Products Catalog with standard HSN/SAC codes
const PRODUCTS_CATALOG = [
  {
    title: 'Premium Wooden Diary Gift Combo',
    sac_code: '',
    description: ''
  },
  {
    title: 'Premium Diary Gift Combo – Blue',
    sac_code: '',
    description: ''
  },
  {
    title: 'Premium Diary Gift Combo – Brown',
    sac_code: '',
    description: ''
  },
  {
    title: 'Premium Diary Gift Combo – Black',
    sac_code: '',
    description: ''
  },
  {
    title: 'Premium Wooden Finished Frame Calendar',
    sac_code: '',
    description: ''
  },
  {
    title: 'Software License (Annual)',
    sac_code: '997331',
    description: 'Annual commercial software subscription and usage license.'
  },
  {
    title: 'Domain Name Registration',
    sac_code: '998319',
    description: 'Domain name registration, DNS configuration, and annual renewal.'
  },
  {
    title: 'SSL Security Certificate',
    sac_code: '998319',
    description: 'DV/OV/EV SSL/TLS encryption certificate installation and renewal.'
  },
  {
    title: 'Cloud Web Hosting Plan',
    sac_code: '998315',
    description: 'Managed cloud hosting environment with SSL, automated backups, and monitoring.'
  },
  {
    title: 'Business Email Suite',
    sac_code: '998315',
    description: 'Professional custom-domain business email accounts and collaboration suite.'
  },
  {
    title: 'Enterprise Workstation / Laptop',
    sac_code: '8471',
    description: 'Business-grade laptop/desktop hardware unit with OS setup.'
  },
  {
    title: 'Networking Router / Firewall',
    sac_code: '8517',
    description: 'Enterprise-grade router, switch, or hardware firewall appliance.'
  },
  {
    title: 'Biometric Attendance Device',
    sac_code: '8543',
    description: 'Fingerprint / face recognition attendance and access control terminal.'
  },
  {
    title: 'POS Billing Terminal',
    sac_code: '8470',
    description: 'Point-of-sale billing terminal and thermal receipt printer hardware.'
  },
  {
    title: 'Antivirus & Endpoint Security',
    sac_code: '8523',
    description: 'Managed endpoint security and threat protection license.'
  }
];

function parseNum(value, fallback = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const cleaned = String(value ?? '').replace(/,/g, '').trim();
  if (!cleaned) return fallback;
  const parsed = parseFloat(cleaned);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function normalizeAdditionalCharges(rawDetails, rawTotal) {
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

  let details = parsed
    .map((entry, idx) => ({
      id: entry?.id || `charge-${idx + 1}`,
      label: String(entry?.label ?? entry?.title ?? entry?.name ?? '').trim(),
      amount: Math.round(Math.max(0, parseNum(entry?.amount, 0)) * 100) / 100
    }))
    .filter(e => e.amount > 0);

  if (details.length === 0) {
    const flatVal = Math.round(Math.max(0, parseNum(rawTotal, 0)) * 100) / 100;
    if (flatVal > 0) {
      details = [{ id: 'charge-1', label: 'Additional Charges', amount: flatVal }];
    }
  }

  const total = Math.round(details.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
  return { additional_charges: total, additional_charges_details: details };
}

/**
 * Calculates all totals, taxes, and amounts in words for an invoice or quotation
 * @param {Object} data 
 * @returns {Object} Calculated financials
 */
function calculateInvoiceFinancials(data) {
  const billType = data.bill_type === 'non_gst' ? 'non_gst' : 'gst';
  const rawItems = Array.isArray(data.items) ? data.items : [];

  // Normalize items (services keep manual amount without qty/tenure multiplication; products use qty * rate)
  let subtotal = 0;
  const items = rawItems.map((item, index) => {
    const itemType = String(item.item_type || '').trim().toLowerCase() === 'product' ? 'product' : 'service';
    const defaultTitle = itemType === 'product' ? 'Product' : 'IT Service';
    const sacCode = item.sac_code !== undefined && item.sac_code !== null && String(item.sac_code).trim() !== ''
      ? String(item.sac_code).trim()
      : '';

    if (itemType === 'service') {
      const metricType = item.metric_type === 'tenure' ? 'tenure' : 'qnt';
      const tenure = metricType === 'tenure' ? String(item.tenure || '').trim() : '';
      const qtyRaw = item.qty !== undefined && item.qty !== null && String(item.qty).trim() !== ''
        ? (Number.isNaN(Number(item.qty)) ? String(item.qty).trim() : Math.max(0, parseNum(item.qty, 0)))
        : '';
      const rawAmount = item.rate !== undefined && item.rate !== ''
        ? item.rate
        : (item.charge !== undefined && item.charge !== '' ? item.charge : (item.amount ?? 0));
      const manualAmount = Math.round(Math.max(0, parseNum(rawAmount, 0)) * 100) / 100;
      subtotal += manualAmount;

      return {
        id: item.id || index + 1,
        item_type: 'service',
        service_title: (item.service_title || item.title || item.product_name || defaultTitle).trim(),
        description: (item.description || '').trim(),
        sac_code: sacCode,
        metric_type: metricType,
        qty: qtyRaw,
        tenure,
        unit: item.unit || 'Service',
        rate: manualAmount,
        amount: manualAmount
      };
    }

    const qty = (item.qty !== undefined && item.qty !== null && String(item.qty).trim() !== '')
      ? Math.max(0, parseNum(item.qty, 0))
      : 1;
    const rate = Math.max(0, parseNum(item.rate !== undefined && item.rate !== '' ? item.rate : (item.charge ?? 0), 0));
    const amount = Math.round((qty * rate) * 100) / 100;
    subtotal += amount;

    return {
      id: item.id || index + 1,
      item_type: 'product',
      service_title: (item.service_title || item.title || item.product_name || defaultTitle).trim(),
      description: (item.description || '').trim(),
      sac_code: sacCode,
      qty,
      unit: item.unit || 'Unit',
      rate,
      amount
    };
  });

  subtotal = Math.round(subtotal * 100) / 100;

  // Discount calculation
  let discountAmount = 0;
  const discountRate = Math.max(0, parseNum(data.discount_rate, 0));
  if (discountRate > 0) {
    discountAmount = Math.round(((subtotal * discountRate) / 100) * 100) / 100;
  } else if (parseNum(data.discount_amount, 0) > 0) {
    discountAmount = Math.min(subtotal, parseNum(data.discount_amount, 0));
  }

  const taxableAmount = Math.max(0, subtotal - discountAmount);

  // Tax calculation (supports independent editable CGST %, SGST %, or IGST %)
  let taxType = 'none';
  let gstRate = 0;
  let cgstRate = 0;
  let sgstRate = 0;
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  let totalTax = 0;

  if (billType === 'gst') {
    const requestedTaxType = data.tax_type;
    const hasExplicitCgst =
      data.cgst_rate !== undefined && data.cgst_rate !== null && String(data.cgst_rate).trim() !== '' && !Number.isNaN(parseNum(data.cgst_rate, NaN));
    const hasExplicitSgst =
      data.sgst_rate !== undefined && data.sgst_rate !== null && String(data.sgst_rate).trim() !== '' && !Number.isNaN(parseNum(data.sgst_rate, NaN));
    const hasExplicitIgst =
      data.igst_rate !== undefined && data.igst_rate !== null && String(data.igst_rate).trim() !== '' && !Number.isNaN(parseNum(data.igst_rate, NaN));
    const parsedGstRate = parseNum(data.gst_rate, NaN);
    const hasGstRate =
      data.gst_rate !== undefined && data.gst_rate !== null && String(data.gst_rate).trim() !== '' && !Number.isNaN(parsedGstRate);

    if (requestedTaxType === 'igst') {
      taxType = 'igst';
      gstRate = hasExplicitIgst
        ? Math.max(0, parseNum(data.igst_rate, 0))
        : (hasGstRate ? Math.max(0, parsedGstRate) : 0);
      gstRate = Math.round(gstRate * 100) / 100;
      igstAmount = Math.round(((taxableAmount * gstRate) / 100) * 100) / 100;
      totalTax = igstAmount;
    } else {
      taxType = 'cgst_sgst';
      const fallbackTotal = hasGstRate ? Math.max(0, parsedGstRate) : 0;
      cgstRate = hasExplicitCgst ? Math.max(0, parseNum(data.cgst_rate, 0)) : fallbackTotal / 2;
      sgstRate = hasExplicitSgst ? Math.max(0, parseNum(data.sgst_rate, 0)) : fallbackTotal / 2;
      cgstRate = Math.round(cgstRate * 100) / 100;
      sgstRate = Math.round(sgstRate * 100) / 100;
      gstRate = Math.round((cgstRate + sgstRate) * 100) / 100;
      cgstAmount = Math.round(((taxableAmount * cgstRate) / 100) * 100) / 100;
      sgstAmount = Math.round(((taxableAmount * sgstRate) / 100) * 100) / 100;
      totalTax = Math.round((cgstAmount + sgstAmount) * 100) / 100;
    }
  }

  const { additional_charges: additionalCharges, additional_charges_details: additionalChargesDetails } =
    normalizeAdditionalCharges(data.additional_charges_details, data.additional_charges);

  const parsedRoundOff = parseNum(data.round_off, NaN);
  const roundOff = !Number.isNaN(parsedRoundOff) ? Math.round(parsedRoundOff * 100) / 100 : 0;

  const grandTotal = Math.round(Math.max(0, taxableAmount + totalTax + additionalCharges + roundOff) * 100) / 100;
  const currencyCode = data.currency_code || 'INR';
  const grandTotalInWords = numberToWords(grandTotal, currencyCode === 'INR' ? 'Rupees' : 'Dollars');

  return {
    bill_type: billType,
    items,
    subtotal,
    discount_rate: discountRate,
    discount_amount: discountAmount,
    taxable_amount: taxableAmount,
    tax_type: taxType,
    gst_rate: gstRate,
    cgst_rate: cgstRate,
    sgst_rate: sgstRate,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    igst_amount: igstAmount,
    total_tax: totalTax,
    additional_charges: additionalCharges,
    additional_charges_details: additionalChargesDetails,
    round_off: roundOff,
    grand_total: grandTotal,
    grand_total_in_words: grandTotalInWords
  };
}

module.exports = {
  IT_SERVICES_CATALOG,
  PRODUCTS_CATALOG,
  normalizeAdditionalCharges,
  calculateInvoiceFinancials
};

