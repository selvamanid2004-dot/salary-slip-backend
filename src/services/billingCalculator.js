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
    sac_code: '4820',
    description: ''
  },
  {
    title: 'Premium Diary Gift Combo – Blue',
    sac_code: '4820',
    description: ''
  },
  {
    title: 'Premium Diary Gift Combo – Brown',
    sac_code: '4820',
    description: ''
  },
  {
    title: 'Premium Diary Gift Combo – Black',
    sac_code: '4820',
    description: ''
  },
  {
    title: 'Premium Wooden Finished Frame Calendar',
    sac_code: '4910',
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

function round2(num) {
  return Math.round((Number(num) || 0) * 100) / 100;
}

function formatCustomerNameWithMr(rawName) {
  const str = String(rawName || '').trim();
  if (!str) return '';
  let cleaned = str.replace(/^(?:mr\.?\s*)+/i, '').trim();
  if (!cleaned) return str;
  cleaned = cleaned.replace(/\.([A-Za-z]{2,})/g, '. $1').replace(/\s+/g, ' ').trim();

  const formattedWords = cleaned.split(' ').map((word) => {
    const parts = word.split('.');
    return parts.map((seg) => {
      if (!seg) return '';
      if (seg.length === 1) return seg.toUpperCase();
      return seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase();
    }).join('.');
  });

  return `MR. ${formattedWords.join(' ')}`;
}

function resolveProductHsnCode(item) {
  const currentSac = item?.sac_code !== undefined && item?.sac_code !== null && String(item.sac_code).trim() !== ''
    ? String(item.sac_code).trim()
    : '';
  const combinedText = `${item?.service_title || ''} ${item?.title || ''} ${item?.product_name || ''} ${item?.description || ''}`
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  const hasDiary = /diar(?:y|ies)|dair(?:y|ies)/i.test(combinedText);
  const hasCalendar = /cal[ae]nd(?:[ae]r?)|cal[ae]nt[ae]r/i.test(combinedText);

  let autoHsn = '';
  if (hasDiary && hasCalendar) {
    autoHsn = '4820, 4910';
  } else if (hasDiary) {
    autoHsn = '4820';
  } else if (hasCalendar) {
    autoHsn = '4910';
  }

  // Replace empty codes or misplaced IT service SAC codes (9983xx) with the product HSN
  if (!currentSac || /^9983/i.test(currentSac)) {
    return autoHsn;
  }
  // If a combined diary + calendar item only stored a single partial HSN, normalize to both
  if (autoHsn === '4820, 4910' && (currentSac === '4820' || currentSac === '4910')) {
    return autoHsn;
  }
  return currentSac;
}

function resolveServiceSacCode(item) {
  const itemType = String(item?.item_type || '').trim().toLowerCase() === 'product' ? 'product' : 'service';
  if (itemType === 'product') {
    return resolveProductHsnCode(item);
  }

  const currentSac = item?.sac_code !== undefined && item?.sac_code !== null && String(item.sac_code).trim() !== ''
    ? String(item.sac_code).trim()
    : '';

  const title = String(item?.service_title || item?.title || item?.product_name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (/web\s*site|web\s*dev|website\s*devel/.test(title)) {
    return '998314';
  }
  if (/d[ia]?g[ia]?t[ae]?l\s*m[ae]rk[ae]t|didital\s*market|dgital\s*market|social\s*media/.test(title)) {
    return '998313';
  }
  return currentSac;
}

function normalizeLineItemsForCalc(rawItems) {
  let subtotal = 0;
  const items = rawItems.map((item, index) => {
    const itemType = String(item.item_type || '').trim().toLowerCase() === 'product' ? 'product' : 'service';
    const defaultTitle = itemType === 'product' ? 'Product' : 'IT Service';
    const sacCode = resolveServiceSacCode({ ...item, item_type: itemType });

    if (itemType === 'service') {
      const metricType = item.metric_type === 'tenure' ? 'tenure' : 'qnt';
      const tenure = metricType === 'tenure' ? String(item.tenure || '').trim() : '';
      const qtyRaw = item.qty !== undefined && item.qty !== null && String(item.qty).trim() !== ''
        ? (Number.isNaN(Number(item.qty)) ? String(item.qty).trim() : Math.max(0, parseNum(item.qty, 0)))
        : '';
      const rawAmount = item.rate !== undefined && item.rate !== ''
        ? item.rate
        : (item.charge !== undefined && item.charge !== '' ? item.charge : (item.amount ?? 0));
      const manualAmount = round2(Math.max(0, parseNum(rawAmount, 0)));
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
    const amount = round2(qty * rate);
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

  return { items, subtotal: round2(subtotal) };
}

function resolveTaxRates(data, billType) {
  if (billType !== 'gst') {
    return { taxType: 'none', gstRate: 0, cgstRate: 0, sgstRate: 0 };
  }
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
    const igst = round2(hasExplicitIgst ? Math.max(0, parseNum(data.igst_rate, 0)) : (hasGstRate ? Math.max(0, parsedGstRate) : 0));
    return { taxType: 'igst', gstRate: igst, cgstRate: 0, sgstRate: 0 };
  }
  const fallbackTotal = hasGstRate ? Math.max(0, parsedGstRate) : 0;
  const cgstRate = round2(hasExplicitCgst ? Math.max(0, parseNum(data.cgst_rate, 0)) : fallbackTotal / 2);
  const sgstRate = round2(hasExplicitSgst ? Math.max(0, parseNum(data.sgst_rate, 0)) : fallbackTotal / 2);
  return { taxType: 'cgst_sgst', gstRate: round2(cgstRate + sgstRate), cgstRate, sgstRate };
}

function computeTaxesFromTaxable(taxableAmount, billType, taxRates) {
  if (billType !== 'gst' || taxableAmount <= 0) {
    return { cgstAmount: 0, sgstAmount: 0, igstAmount: 0, totalTax: 0 };
  }
  if (taxRates.taxType === 'igst') {
    const igstAmount = round2((taxableAmount * taxRates.gstRate) / 100);
    return { cgstAmount: 0, sgstAmount: 0, igstAmount, totalTax: igstAmount };
  }
  const cgstAmount = round2((taxableAmount * taxRates.cgstRate) / 100);
  const sgstAmount = round2((taxableAmount * taxRates.sgstRate) / 100);
  return { cgstAmount, sgstAmount, igstAmount: 0, totalTax: round2(cgstAmount + sgstAmount) };
}

/**
 * Adjusts item prices and round-off inversely so the final grand total
 * matches a manually specified target Grand Total for GST or Non-GST documents.
 */
function adjustItemsForTargetGrandTotal(baseItems, targetGrandTotal, billType, taxRates, data, additionalCharges) {
  const goal = round2(Math.max(0, parseNum(targetGrandTotal, 0)));
  const netNeeded = round2(Math.max(0, goal - additionalCharges));
  const totalPct = billType === 'gst' ? taxRates.gstRate : 0;

  // Solve for best taxable amount within +-0.05 neighborhood to avoid avoidable round-off
  const idealTaxable = totalPct > 0 ? netNeeded / (1 + totalPct / 100) : netNeeded;
  const baseTaxable = round2(idealTaxable);
  let bestTaxable = Math.max(0, baseTaxable);
  let smallestGap = Infinity;

  for (let delta = -0.05; delta <= 0.0501; delta += 0.01) {
    const cand = round2(Math.max(0, baseTaxable + delta));
    const tx = computeTaxesFromTaxable(cand, billType, taxRates);
    const gap = Math.abs(round2(cand + tx.totalTax) - netNeeded);
    if (gap < smallestGap - 1e-6 || (Math.abs(gap - smallestGap) <= 1e-6 && Math.abs(cand - idealTaxable) < Math.abs(bestTaxable - idealTaxable))) {
      smallestGap = gap;
      bestTaxable = cand;
    }
  }

  // Invert discount
  const discountRate = Math.max(0, parseNum(data.discount_rate, 0));
  const flatDiscount = Math.max(0, parseNum(data.discount_amount, 0));
  let targetSubtotal = bestTaxable;
  if (bestTaxable > 0) {
    if (discountRate > 0 && discountRate < 100) {
      const idealSub = round2(bestTaxable / (1 - discountRate / 100));
      let matchedSub = idealSub;
      for (let d = -0.03; d <= 0.0301; d += 0.01) {
        const candSub = round2(Math.max(0, idealSub + d));
        const disc = round2((candSub * discountRate) / 100);
        if (round2(candSub - disc) === bestTaxable) {
          matchedSub = candSub;
          break;
        }
      }
      targetSubtotal = matchedSub;
    } else if (discountRate === 0 && flatDiscount > 0) {
      targetSubtotal = round2(bestTaxable + flatDiscount);
    }
  } else if (discountRate === 0 && flatDiscount === 0) {
    targetSubtotal = 0;
  }

  let workingItems = baseItems.map(it => ({ ...it }));
  if (workingItems.length === 0) {
    workingItems = [{
      id: 1,
      item_type: 'service',
      service_title: 'IT Services',
      description: '',
      sac_code: '',
      metric_type: 'qnt',
      qty: '',
      tenure: '',
      unit: 'Service',
      rate: targetSubtotal,
      amount: targetSubtotal
    }];
  } else {
    const currentSum = round2(workingItems.reduce((s, it) => s + round2(it.amount), 0));
    if (currentSum > 0) {
      const ratio = targetSubtotal / currentSum;
      workingItems = workingItems.map((it) => {
        if (round2(it.amount) <= 0) return it;
        const scaledAmt = round2(it.amount * ratio);
        if (it.item_type === 'service') {
          return { ...it, rate: scaledAmt, amount: scaledAmt };
        }
        const qty = it.qty > 0 ? it.qty : 1;
        const newRate = round2(scaledAmt / qty);
        return { ...it, qty, rate: newRate, amount: round2(qty * newRate) };
      });
    } else {
      // Distribute across all active items proportionally by quantity/unit weight
      const activeIndices = workingItems
        .map((it, idx) => ({ it, idx }))
        .filter(({ it }) => it.service_title && String(it.service_title).trim() !== '');
      const targets = activeIndices.length > 0
        ? activeIndices
        : workingItems.map((it, idx) => ({ it, idx }));

      const totalWeight = round2(
        targets.reduce((sum, { it }) => sum + (it.item_type === 'product' ? (it.qty > 0 ? it.qty : 1) : 1), 0)
      ) || 1;
      const unitValue = targetSubtotal / totalWeight;

      targets.forEach(({ it, idx }) => {
        if (it.item_type === 'service') {
          const amt = round2(unitValue);
          workingItems[idx] = { ...it, rate: amt, amount: amt };
        } else {
          const qty = it.qty > 0 ? it.qty : 1;
          const newRate = round2(unitValue);
          workingItems[idx] = { ...it, qty, rate: newRate, amount: round2(qty * newRate) };
        }
      });
    }

    // Absorb 1-2 cent scaling residuals cleanly into a flexible item while keeping qty untouched
    const actualSub = round2(workingItems.reduce((s, it) => s + round2(it.amount), 0));
    let subDiff = round2(targetSubtotal - actualSub);
    if (subDiff !== 0) {
      for (let i = workingItems.length - 1; i >= 0; i -= 1) {
        const it = workingItems[i];
        if (it.item_type === 'service' || it.qty === 1) {
          const adjusted = round2(it.amount + subDiff);
          if (adjusted >= 0) {
            workingItems[i] = { ...it, rate: adjusted, amount: adjusted };
            subDiff = 0;
            break;
          }
        }
      }
      if (subDiff !== 0) {
        for (let i = workingItems.length - 1; i >= 0; i -= 1) {
          const it = workingItems[i];
          const qty = it.qty > 0 ? it.qty : 1;
          const stepSteps = Math.round(subDiff / (0.01 * qty));
          if (stepSteps !== 0) {
            const newRate = round2(it.rate + stepSteps * 0.01);
            if (newRate >= 0) {
              const newAmt = round2(qty * newRate);
              subDiff = round2(subDiff - (newAmt - it.amount));
              workingItems[i] = { ...it, rate: newRate, amount: newAmt };
              if (Math.abs(subDiff) < 0.01) break;
            }
          }
        }
      }
    }
  }

  return workingItems;
}

/**
 * Calculates all totals, taxes, and amounts in words for an invoice or quotation
 * @param {Object} data 
 * @returns {Object} Calculated financials
 */
function calculateInvoiceFinancials(data) {
  const billType = data.bill_type === 'non_gst' ? 'non_gst' : 'gst';
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const { additional_charges: additionalCharges, additional_charges_details: additionalChargesDetails } =
    normalizeAdditionalCharges(data.additional_charges_details, data.additional_charges);
  const taxRates = resolveTaxRates(data, billType);

  let normalized = normalizeLineItemsForCalc(rawItems);
  const lockGrandTotal = Boolean(data.lock_grand_total) &&
    data.target_grand_total !== undefined &&
    data.target_grand_total !== null &&
    String(data.target_grand_total).trim() !== '';

  if (lockGrandTotal) {
    const adjustedItems = adjustItemsForTargetGrandTotal(
      normalized.items,
      data.target_grand_total,
      billType,
      taxRates,
      data,
      additionalCharges
    );
    normalized = normalizeLineItemsForCalc(adjustedItems);
  }

  const items = normalized.items;
  const subtotal = normalized.subtotal;

  // Discount calculation
  let discountAmount = 0;
  const discountRate = Math.max(0, parseNum(data.discount_rate, 0));
  if (discountRate > 0) {
    discountAmount = round2((subtotal * discountRate) / 100);
    discountAmount = Math.min(subtotal, discountAmount);
  } else if (parseNum(data.discount_amount, 0) > 0) {
    discountAmount = Math.min(subtotal, round2(parseNum(data.discount_amount, 0)));
  }

  const taxableAmount = round2(Math.max(0, subtotal - discountAmount));

  const { cgstAmount, sgstAmount, igstAmount, totalTax } = computeTaxesFromTaxable(taxableAmount, billType, taxRates);

  let roundOff;
  if (lockGrandTotal) {
    const goal = round2(Math.max(0, parseNum(data.target_grand_total, 0)));
    roundOff = round2(goal - (taxableAmount + totalTax + additionalCharges));
  } else {
    const parsedRoundOff = parseNum(data.round_off, NaN);
    roundOff = !Number.isNaN(parsedRoundOff) ? round2(parsedRoundOff) : 0;
  }

  const grandTotal = round2(Math.max(0, taxableAmount + totalTax + additionalCharges + roundOff));
  const currencyCode = data.currency_code || 'INR';
  const grandTotalInWords = numberToWords(grandTotal, currencyCode === 'INR' ? 'Rupees' : 'Dollars');

  return {
    bill_type: billType,
    items,
    subtotal,
    discount_rate: discountRate,
    discount_amount: discountAmount,
    taxable_amount: taxableAmount,
    tax_type: taxRates.taxType,
    gst_rate: taxRates.gstRate,
    cgst_rate: taxRates.cgstRate,
    sgst_rate: taxRates.sgstRate,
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
  calculateInvoiceFinancials,
  formatCustomerNameWithMr,
  resolveServiceSacCode,
  resolveProductHsnCode
};

