/**
 * @file paymentController.js
 * @description Handles Razorpay order creation, payment verification, and webhook processing
 * for automatic GST invoice creation in the Billing Module.
 */

const {
  createRazorpayOrder,
  createRazorpayPaymentLink,
  verifyPaymentSignature,
  verifyWebhookSignature,
  fetchPaymentDetails,
  fetchPaymentLinkDetails,
  fetchRecentPayments,
  fetchRecentPaymentLinks,
  getRazorpayInstance
} = require('../services/razorpayService');
const InvoiceModel = require('../models/Invoice');
const CompanyModel = require('../models/Company');
const { waitForDatabaseReady, ensureInvoicePaymentColumns } = require('../config/initDb');
const logger = require('../utils/logger');

// Lock map keyed across all Razorpay identifiers to prevent concurrent duplicate creation
const inFlightPaymentLocks = new Map();

function normalizeNotes(notes) {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) {
    return {};
  }
  return notes;
}

/**
 * Formats a Unix epoch timestamp (seconds) or Date into YYYY-MM-DD in IST (Asia/Kolkata).
 */
function formatPaymentDate(unixSeconds) {
  const dateObj = unixSeconds ? new Date(Number(unixSeconds) * 1000) : new Date();
  if (Number.isNaN(dateObj.getTime())) {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return dateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

async function runWithPaymentLock(keys, task) {
  const uniqueKeys = [...new Set((Array.isArray(keys) ? keys : [keys]).filter(Boolean).map(String))].sort();
  if (uniqueKeys.length === 0) {
    return task();
  }
  const waitPromises = uniqueKeys.map(k => inFlightPaymentLocks.get(k) || Promise.resolve());
  const current = Promise.all(waitPromises.map(p => p.catch(() => {}))).then(task);
  for (const k of uniqueKeys) {
    inFlightPaymentLocks.set(k, current);
  }
  try {
    return await current;
  } finally {
    for (const k of uniqueKeys) {
      if (inFlightPaymentLocks.get(k) === current) {
        inFlightPaymentLocks.delete(k);
      }
    }
  }
}

class PaymentController {
  /**
   * GET /api/payments/config
   * Returns whether Razorpay and webhook secret are configured
   */
  static async getConfig(req, res) {
    try {
      const key_id = String(process.env.RAZORPAY_KEY_ID || '').trim();
      const isConfigured = Boolean(key_id && String(process.env.RAZORPAY_KEY_SECRET || '').trim());
      const webhookConfigured = Boolean(String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim());

      return res.json({
        success: true,
        data: {
          isConfigured,
          webhookConfigured,
          keyId: key_id,
          webhookPath: '/api/payments/webhook'
        }
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  /**
   * POST /api/payments/create-order
   * Creates a new Razorpay order for customer checkout
   */
  static async createOrder(req, res) {
    try {
      const {
        amount,
        clientName,
        clientCompany,
        clientEmail,
        clientPhone,
        clientAddress,
        clientCity,
        clientPincode,
        clientGstin,
        serviceTitle,
        serviceDescription,
        sacCode,
        isGst = true,
        companyId
      } = req.body;

      if (!amount || Number(amount) <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Valid amount in INR is required'
        });
      }

      if (!clientName || !clientPhone) {
        return res.status(400).json({
          success: false,
          message: 'Customer name and phone number are required'
        });
      }

      // Notes are stored in Razorpay order metadata
      const notes = {
        clientName: String(clientName || '').substring(0, 40),
        clientCompany: String(clientCompany || '').substring(0, 40),
        clientEmail: String(clientEmail || '').substring(0, 40),
        clientPhone: String(clientPhone || '').substring(0, 20),
        clientAddress: String(clientAddress || '').substring(0, 100),
        clientCity: String(clientCity || '').substring(0, 30),
        clientPincode: String(clientPincode || '').substring(0, 10),
        clientGstin: String(clientGstin || '').substring(0, 20),
        serviceTitle: String(serviceTitle || 'IT Professional Services').substring(0, 50),
        serviceDescription: String(serviceDescription || '').substring(0, 100),
        sacCode: String(sacCode || '998314').substring(0, 10),
        billType: isGst ? 'gst' : 'non_gst',
        ...(companyId ? { companyId: String(companyId) } : {})
      };

      const order = await createRazorpayOrder({
        amountInRupees: amount,
        receipt: `ord_${Date.now()}`,
        notes
      });

      return res.json({
        success: true,
        data: {
          orderId: order.id,
          amount: order.amount, // in paise
          currency: order.currency,
          keyId: process.env.RAZORPAY_KEY_ID
        }
      });
    } catch (err) {
      logger.error(`[PaymentController] createOrder error: ${err.message}`);
      return res.status(500).json({
        success: false,
        message: err.message || 'Failed to initiate Razorpay order'
      });
    }
  }

  /**
   * Helper function: Generates and saves a full GST / Non-GST invoice from Razorpay payment details.
   * Ensures cold-start DB readiness, prevents duplicate invoices via lock + DB lookup,
   * and enriches placeholder fields if a richer event (e.g. payment_link.paid) arrives after payment.captured.
   */
  static async createInvoiceFromPayment({
    orderId,
    paymentId,
    paymentLinkId = '',
    paymentMethod = 'Online / Razorpay',
    amountPaid, // In INR
    paymentDate, // Optional YYYY-MM-DD or Unix timestamp (seconds)
    customerData = {},
    serviceData = {},
    billType = 'gst',
    companyId = null
  }) {
    // Ensure database connection and schema migrations are ready (critical on Render cold-start webhooks)
    await waitForDatabaseReady();
    await ensureInvoicePaymentColumns();

    const cleanPaymentId = paymentId ? String(paymentId).trim() : '';
    const cleanOrderId = orderId ? String(orderId).trim() : '';
    const cleanLinkId = paymentLinkId ? String(paymentLinkId).trim() : '';

    return runWithPaymentLock([cleanPaymentId, cleanOrderId, cleanLinkId], async () => {
      // Check if an invoice for this payment, order, or payment link already exists
      const existing = await InvoiceModel.findByPaymentOrOrder(cleanPaymentId, cleanOrderId, cleanLinkId);
      if (existing) {
        const patch = {};
        if (cleanPaymentId && (!existing.payment_id || existing.payment_id.startsWith('plink_')) && !cleanPaymentId.startsWith('plink_')) {
          patch.payment_id = cleanPaymentId;
        }
        if (cleanLinkId && !existing.payment_link_id) {
          patch.payment_link_id = cleanLinkId;
        }
        if (cleanOrderId && !existing.order_id) {
          patch.order_id = cleanOrderId;
        }
        const incomingName = (customerData.clientName || customerData.name || '').trim();
        if (incomingName && incomingName !== 'Valued Customer' && (!existing.client_name || existing.client_name === 'Valued Customer')) {
          patch.client_name = incomingName;
        }
        const incomingFields = {
          client_email: (customerData.clientEmail || customerData.email || '').trim(),
          client_phone: (customerData.clientPhone || customerData.phone || '').trim(),
          client_company: (customerData.clientCompany || customerData.company || '').trim(),
          client_address: (customerData.clientAddress || customerData.address || '').trim(),
          client_city: (customerData.clientCity || customerData.city || '').trim(),
          client_state: (customerData.clientState || customerData.state || '').trim(),
          client_pincode: (customerData.clientPincode || customerData.pincode || '').trim(),
          client_gstin: (customerData.clientGstin || customerData.gstin || '').trim()
        };
        for (const [col, val] of Object.entries(incomingFields)) {
          if (val && !existing[col]) {
            patch[col] = val;
          }
        }
        if (cleanLinkId && existing.notes && !existing.notes.includes(cleanLinkId)) {
          patch.notes = `${existing.notes} | Payment Link ID: ${cleanLinkId}`;
        }

        const incomingTitle = (serviceData.serviceTitle || '').trim();
        const existingItems = Array.isArray(existing.items) ? existing.items : [];
        if (
          incomingTitle &&
          incomingTitle !== 'IT Professional Services' &&
          incomingTitle !== 'IT Services & Software Solutions' &&
          existingItems.length === 1 &&
          (existingItems[0].service_title === 'IT Professional Services' || existingItems[0].service_title === 'IT Services & Software Solutions')
        ) {
          patch.items = [
            {
              ...existingItems[0],
              service_title: incomingTitle,
              description: serviceData.serviceDescription || existingItems[0].description
            }
          ];
        }

        if (Object.keys(patch).length > 0) {
          const updated = await InvoiceModel.update(existing.id, patch);
          logger.info(`[PaymentController] Enriched existing auto-invoice #${existing.doc_number} for payment ${cleanPaymentId || cleanLinkId || cleanOrderId}`);
          return updated || existing;
        }

        logger.info(`[PaymentController] Invoice already exists for payment ${cleanPaymentId || cleanLinkId || cleanOrderId} (#${existing.doc_number})`);
        return existing;
      }

      // 1. Fetch selected or default company profile snapshot
      const resolvedCompId = companyId || customerData.companyId || null;
      if (resolvedCompId) {
        await CompanyModel.getById(resolvedCompId);
      } else {
        await CompanyModel.get();
      }

      // 2. Prepare line items, tax breakdown, and exact paid round_off reconciliation
      const normalizedBillType = billType === 'non_gst' ? 'non_gst' : 'gst';
      const isGst = normalizedBillType === 'gst';
      const gstRate = isGst ? 18.00 : 0.00;
      const cgstRate = isGst ? 9.00 : 0.00;
      const sgstRate = isGst ? 9.00 : 0.00;
      const totalAmount = Math.round((Number(amountPaid) || 0) * 100) / 100;

      let subtotal = totalAmount;
      let roundOff = 0;
      if (isGst && gstRate > 0) {
        subtotal = Math.round((totalAmount / (1 + (gstRate / 100))) * 100) / 100;
        const cgstAmt = Math.round(((subtotal * cgstRate) / 100) * 100) / 100;
        const sgstAmt = Math.round(((subtotal * sgstRate) / 100) * 100) / 100;
        const diff = Math.round((totalAmount - (subtotal + cgstAmt + sgstAmt)) * 100) / 100;
        if (Math.abs(diff) <= 0.1) {
          roundOff = diff;
        }
      }

      const serviceTitle = serviceData.serviceTitle || 'IT Services & Software Solutions';
      const serviceDescription = serviceData.serviceDescription || `Payment received via Razorpay (Transaction ID: ${cleanPaymentId || cleanLinkId || 'N/A'})`;
      const sacCode = serviceData.sacCode || (isGst ? '998314' : '');

      const items = [
        {
          id: 'item_1',
          item_type: 'service',
          service_title: serviceTitle,
          description: serviceDescription,
          sac_code: sacCode,
          metric_type: 'qnt',
          qty: '1',
          rate: subtotal,
          amount: subtotal
        }
      ];

      const issueDateStr = typeof paymentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(paymentDate)
        ? paymentDate
        : formatPaymentDate(typeof paymentDate === 'number' ? paymentDate : undefined);

      const noteParts = [
        `Payment confirmed via ${paymentMethod || 'Razorpay'}.`,
        `Transaction ID: ${cleanPaymentId || 'N/A'}`,
        `Payment Date: ${issueDateStr}`
      ];
      if (cleanLinkId) {
        noteParts.push(`Payment Link ID: ${cleanLinkId}`);
      } else if (cleanOrderId) {
        noteParts.push(`Order ID: ${cleanOrderId}`);
      }

      const invoicePayload = {
        doc_type: 'invoice',
        bill_type: normalizedBillType,
        company_id: resolvedCompId || undefined,
        issue_date: issueDateStr,
        due_date: null,
        status: 'paid',

        client_name: (customerData.clientName || customerData.name || '').trim() || 'Valued Customer',
        client_company: (customerData.clientCompany || customerData.company || '').trim(),
        client_email: (customerData.clientEmail || customerData.email || '').trim(),
        client_phone: (customerData.clientPhone || customerData.phone || '').trim(),
        client_address: (customerData.clientAddress || customerData.address || '').trim(),
        client_city: (customerData.clientCity || customerData.city || '').trim(),
        client_state: (customerData.clientState || customerData.state || '').trim(),
        client_pincode: (customerData.clientPincode || customerData.pincode || '').trim(),
        client_gstin: (customerData.clientGstin || customerData.gstin || '').trim(),

        items,
        discount_rate: 0,
        discount_amount: 0,
        tax_type: isGst ? 'cgst_sgst' : 'none',
        gst_rate: gstRate,
        cgst_rate: cgstRate,
        sgst_rate: sgstRate,
        round_off: roundOff,

        payment_id: cleanPaymentId || null,
        order_id: cleanOrderId || null,
        payment_link_id: cleanLinkId || null,
        payment_method: paymentMethod || 'Razorpay Online',
        converted_from_id: customerData.quotationId || null,

        notes: noteParts.join(' | ')
      };

      const newInvoice = await InvoiceModel.create(invoicePayload);
      if (customerData.quotationId) {
        await InvoiceModel.updateStatus(customerData.quotationId, 'accepted').catch(() => {});
      }
      logger.info(`[PaymentController] Successfully created auto-invoice #${newInvoice.doc_number} for payment ${cleanPaymentId || cleanLinkId || cleanOrderId}`);
      return newInvoice;
    });
  }

  /**
   * POST /api/payments/verify
   * Called by frontend immediately upon Razorpay checkout completion
   */
  static async verifyAndCreateInvoice(req, res) {
    try {
      const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        customerData = {},
        serviceData = {},
        amount, // in INR
        billType = 'gst',
        companyId = null
      } = req.body;

      if (!razorpay_payment_id) {
        return res.status(400).json({ success: false, message: 'Payment ID is missing' });
      }

      // Verify signature if order_id is present
      if (razorpay_order_id && razorpay_signature) {
        const isValid = verifyPaymentSignature({
          order_id: razorpay_order_id,
          payment_id: razorpay_payment_id,
          signature: razorpay_signature
        });

        if (!isValid) {
          logger.warn(`[PaymentController] Invalid payment signature for order ${razorpay_order_id}`);
          return res.status(400).json({ success: false, message: 'Invalid payment signature' });
        }
      }

      // Fetch verified payment from Razorpay API
      let paymentMethod = 'Razorpay';
      let verifiedAmount = amount;
      let paymentCreatedAt = null;
      const paymentInfo = await fetchPaymentDetails(razorpay_payment_id);
      if (paymentInfo) {
        if (paymentInfo.status && paymentInfo.status !== 'captured' && paymentInfo.status !== 'authorized') {
          return res.status(400).json({
            success: false,
            message: `Payment is not confirmed (status: ${paymentInfo.status}). Invoice will not be generated.`
          });
        }
        paymentMethod = paymentInfo.method ? `Razorpay (${paymentInfo.method.toUpperCase()})` : 'Razorpay';
        if (paymentInfo.amount) {
          verifiedAmount = paymentInfo.amount / 100;
        }
        if (paymentInfo.created_at) {
          paymentCreatedAt = paymentInfo.created_at;
        }
      }

      // Generate Invoice in the Billing Module
      const invoice = await PaymentController.createInvoiceFromPayment({
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        paymentMethod,
        amountPaid: verifiedAmount,
        paymentDate: paymentCreatedAt,
        customerData,
        serviceData,
        billType,
        companyId: companyId || customerData?.companyId || null
      });

      return res.json({
        success: true,
        message: 'Payment verified and invoice generated successfully!',
        data: {
          invoiceId: invoice.id,
          docNumber: invoice.doc_number,
          invoice
        }
      });
    } catch (err) {
      logger.error(`[PaymentController] verifyAndCreateInvoice error: ${err.message}`);
      return res.status(500).json({
        success: false,
        message: err.message || 'Payment verification failed'
      });
    }
  }

  /**
   * POST /api/payments/create-payment-link
   * Creates a shareable Razorpay Payment Link that triggers automatic invoice creation on payment
   */
  static async createPaymentLink(req, res) {
    try {
      const {
        amount,
        clientName,
        clientCompany,
        clientEmail,
        clientPhone,
        clientAddress,
        clientCity,
        clientPincode,
        clientGstin,
        serviceTitle,
        serviceDescription,
        sacCode,
        isGst = true,
        quotationId,
        companyId
      } = req.body;

      if (!amount || Number(amount) <= 0) {
        return res.status(400).json({ success: false, message: 'Valid amount in INR is required' });
      }
      if (!clientName || !clientPhone) {
        return res.status(400).json({ success: false, message: 'Customer name and phone number are required' });
      }

      const notes = {
        clientName: String(clientName || '').substring(0, 40),
        clientCompany: String(clientCompany || '').substring(0, 40),
        clientEmail: String(clientEmail || '').substring(0, 40),
        clientPhone: String(clientPhone || '').substring(0, 20),
        clientAddress: String(clientAddress || '').substring(0, 100),
        clientCity: String(clientCity || '').substring(0, 30),
        clientPincode: String(clientPincode || '').substring(0, 10),
        clientGstin: String(clientGstin || '').substring(0, 20),
        serviceTitle: String(serviceTitle || 'IT Professional Services').substring(0, 50),
        serviceDescription: String(serviceDescription || '').substring(0, 100),
        sacCode: String(sacCode || '998314').substring(0, 10),
        billType: isGst ? 'gst' : 'non_gst',
        ...(quotationId ? { quotationId: String(quotationId) } : {}),
        ...(companyId ? { companyId: String(companyId) } : {})
      };

      const link = await createRazorpayPaymentLink({
        amountInRupees: amount,
        description: serviceTitle || 'IT Services & Billing Payment',
        customer: { name: clientName, email: clientEmail, phone: clientPhone },
        notes
      });

      return res.json({
        success: true,
        message: 'Razorpay Payment Link created successfully.',
        data: {
          id: link.id,
          shortUrl: link.short_url,
          status: link.status,
          amount: Number(link.amount || 0) / 100
        }
      });
    } catch (err) {
      logger.error(`[PaymentController] createPaymentLink error: ${err.message}`);
      return res.status(500).json({
        success: false,
        message: err.message || 'Failed to create Razorpay payment link'
      });
    }
  }

  /**
   * POST /api/payments/sync
   * Reconciles recent paid Razorpay payment links & captured payments into invoices
   */
  static async syncPaidPayments(req, res) {
    try {
      const rzp = getRazorpayInstance();
      if (!rzp) {
        return res.status(400).json({
          success: false,
          message: 'Razorpay API keys are not configured on the server.'
        });
      }

      const [links, payments] = await Promise.all([
        fetchRecentPaymentLinks(25).catch(() => []),
        fetchRecentPayments(25).catch(() => [])
      ]);

      const createdInvoices = [];
      let existingCount = 0;

      // 1. Sync paid Payment Links first (richer customer/service metadata)
      for (const link of links) {
        if (link.status !== 'paid') continue;
        const notes = normalizeNotes(link.notes);
        const firstPayId = link.payments?.[0]?.payment_id || '';
        const existing = await InvoiceModel.findByPaymentOrOrder(firstPayId, link.order_id, link.id);
        if (existing) {
          existingCount++;
          continue;
        }
        const paidInr = Number(link.amount_paid ?? link.amount ?? 0) / 100;
        if (paidInr <= 0) continue;

        const inv = await PaymentController.createInvoiceFromPayment({
          orderId: link.order_id || '',
          paymentId: firstPayId,
          paymentLinkId: link.id,
          paymentMethod: 'Razorpay Payment Link',
          amountPaid: paidInr,
          paymentDate: link.updated_at || link.created_at,
          customerData: {
            clientName: notes.clientName || link.customer?.name || 'Valued Customer',
            clientCompany: notes.clientCompany || '',
            clientEmail: notes.clientEmail || link.customer?.email || '',
            clientPhone: notes.clientPhone || link.customer?.contact || '',
            clientAddress: notes.clientAddress || '',
            clientCity: notes.clientCity || '',
            clientPincode: notes.clientPincode || '',
            clientGstin: notes.clientGstin || '',
            quotationId: notes.quotationId ? Number(notes.quotationId) : null
          },
          serviceData: {
            serviceTitle: notes.serviceTitle || link.description || 'IT Professional Services',
            serviceDescription: notes.serviceDescription || link.description || `Payment via Razorpay Payment Link (${link.id})`,
            sacCode: notes.sacCode || '998314'
          },
          billType: (notes.billType || 'gst').toLowerCase() === 'non_gst' ? 'non_gst' : 'gst',
          companyId: notes.companyId ? Number(notes.companyId) : null
        });
        createdInvoices.push(inv);
      }

      // 2. Sync any captured standalone Payments not already covered
      for (const pay of payments) {
        if (pay.status !== 'captured') continue;
        const notes = normalizeNotes(pay.notes);
        const existing = await InvoiceModel.findByPaymentOrOrder(pay.id, pay.order_id, notes.payment_link_id);
        if (existing) {
          existingCount++;
          continue;
        }
        const paidInr = Number(pay.amount || 0) / 100;
        if (paidInr <= 0) continue;

        const inv = await PaymentController.createInvoiceFromPayment({
          orderId: pay.order_id || '',
          paymentId: pay.id,
          paymentLinkId: notes.payment_link_id || '',
          paymentMethod: pay.method ? `Razorpay (${pay.method.toUpperCase()})` : 'Razorpay Online',
          amountPaid: paidInr,
          paymentDate: pay.created_at,
          customerData: {
            clientName: notes.clientName || notes.name || (pay.email ? pay.email.split('@')[0] : '') || 'Valued Customer',
            clientCompany: notes.clientCompany || '',
            clientEmail: pay.email || notes.clientEmail || '',
            clientPhone: pay.contact || notes.clientPhone || '',
            clientAddress: notes.clientAddress || '',
            clientCity: notes.clientCity || '',
            clientPincode: notes.clientPincode || '',
            clientGstin: notes.clientGstin || ''
          },
          serviceData: {
            serviceTitle: notes.serviceTitle || pay.description || 'IT Professional Services',
            serviceDescription: notes.serviceDescription || pay.description || `Payment received via Razorpay (${pay.id})`,
            sacCode: notes.sacCode || '998314'
          },
          billType: (notes.billType || 'gst').toLowerCase() === 'non_gst' ? 'non_gst' : 'gst',
          companyId: notes.companyId ? Number(notes.companyId) : null
        });
        createdInvoices.push(inv);
      }

      return res.json({
        success: true,
        message: createdInvoices.length > 0
          ? `Synced ${createdInvoices.length} paid Razorpay payment(s) into sequential invoices.`
          : 'All paid Razorpay payments already have generated invoices.',
        data: {
          syncedCount: createdInvoices.length,
          existingCount,
          invoices: createdInvoices
        }
      });
    } catch (err) {
      logger.error(`[PaymentController] syncPaidPayments error: ${err.message}`);
      return res.status(500).json({ success: false, message: err.message || 'Sync failed' });
    }
  }

  /**
   * POST /api/payments/webhook
   * Razorpay Webhook endpoint for automated verified payment link & checkout capture
   */
  static async handleWebhook(req, res) {
    try {
      const signature = req.headers['x-razorpay-signature'];
      const rawBody = req.rawBody || JSON.stringify(req.body);
      const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();

      let signatureVerified = false;
      if (webhookSecret) {
        signatureVerified = verifyWebhookSignature(rawBody, signature, webhookSecret);
        if (!signatureVerified) {
          logger.warn('[PaymentController] Webhook signature verification failed');
          return res.status(400).json({ success: false, status: 'invalid_signature' });
        }
      }

      const event = req.body?.event;
      logger.info(`[PaymentController] Received Razorpay Webhook: ${event} (sigVerified=${signatureVerified})`);

      if (
        event !== 'payment.captured' &&
        event !== 'order.paid' &&
        event !== 'payment_link.paid'
      ) {
        return res.json({ status: 'ignored', event });
      }

      let payment = req.body.payload?.payment?.entity || null;
      const orderEntity = req.body.payload?.order?.entity || null;
      let paymentLink = req.body.payload?.payment_link?.entity || null;

      // Confirm payment status is strictly successful before generating an invoice
      if (event === 'payment.captured' && payment?.status && payment.status !== 'captured') {
        logger.warn(`[PaymentController] Ignoring payment.captured with non-captured status: ${payment.status}`);
        return res.json({ status: 'ignored_unpaid', paymentStatus: payment.status });
      }
      if (event === 'payment_link.paid' && paymentLink?.status && paymentLink.status !== 'paid') {
        logger.warn(`[PaymentController] Ignoring payment_link.paid with non-paid status: ${paymentLink.status}`);
        return res.json({ status: 'ignored_unpaid', paymentLinkStatus: paymentLink.status });
      }
      if (event === 'order.paid' && orderEntity?.status && orderEntity.status !== 'paid') {
        logger.warn(`[PaymentController] Ignoring order.paid with non-paid status: ${orderEntity.status}`);
        return res.json({ status: 'ignored_unpaid', orderStatus: orderEntity.status });
      }

      let paymentLinkId = paymentLink?.id || '';
      let paymentId =
        payment?.id ||
        paymentLink?.payment_id ||
        paymentLink?.payments?.[0]?.payment_id ||
        '';
      const orderId =
        payment?.order_id ||
        orderEntity?.id ||
        paymentLink?.order_id ||
        '';

      // When Razorpay API keys are configured, fetch authoritative link/payment details if incomplete OR if webhook secret was omitted
      let apiVerified = false;
      if (paymentLinkId && (!paymentId || !signatureVerified)) {
        const fetchedLink = await fetchPaymentLinkDetails(paymentLinkId);
        if (fetchedLink) {
          paymentLink = { ...paymentLink, ...fetchedLink };
          if (fetchedLink.status === 'paid') {
            apiVerified = true;
          }
          if (!paymentId && fetchedLink.payments?.[0]?.payment_id) {
            paymentId = fetchedLink.payments[0].payment_id;
          }
        }
      }
      if (paymentId && (!payment || !signatureVerified)) {
        const fetchedPay = await fetchPaymentDetails(paymentId);
        if (fetchedPay) {
          payment = { ...payment, ...fetchedPay };
          if (fetchedPay.status === 'captured') {
            apiVerified = true;
          }
        }
      }

      if (!signatureVerified && !apiVerified) {
        logger.warn('[PaymentController] Rejected unverified Razorpay webhook (set RAZORPAY_WEBHOOK_SECRET or live Razorpay API keys)');
        return res.status(400).json({
          success: false,
          status: 'unverified_webhook',
          message: 'Webhook signature verification requires RAZORPAY_WEBHOOK_SECRET or live Razorpay API confirmation.'
        });
      }

      const amountInPaise =
        payment?.amount ??
        paymentLink?.amount_paid ??
        paymentLink?.amount ??
        orderEntity?.amount_paid ??
        orderEntity?.amount ??
        0;
      const amountPaid = Number(amountInPaise) / 100;
      if (amountPaid <= 0) {
        return res.status(400).json({ success: false, status: 'invalid_amount' });
      }

      const notes = {
        ...normalizeNotes(orderEntity?.notes),
        ...normalizeNotes(paymentLink?.notes),
        ...normalizeNotes(payment?.notes)
      };

      if (!paymentLinkId && notes.payment_link_id) {
        paymentLinkId = String(notes.payment_link_id).trim();
      }

      const customerEmail =
        payment?.email ||
        paymentLink?.customer?.email ||
        notes.clientEmail ||
        notes.client_email ||
        notes.email ||
        '';

      const customerPhone =
        payment?.contact ||
        paymentLink?.customer?.contact ||
        notes.clientPhone ||
        notes.client_phone ||
        notes.phone ||
        '';

      const customerName =
        notes.clientName ||
        notes.client_name ||
        notes.customer_name ||
        notes.name ||
        paymentLink?.customer?.name ||
        (customerEmail ? customerEmail.split('@')[0] : '') ||
        'Valued Customer';

      const serviceTitle =
        notes.serviceTitle ||
        notes.service_title ||
        paymentLink?.description ||
        payment?.description ||
        'IT Professional Services';

      const serviceDescription =
        notes.serviceDescription ||
        notes.service_description ||
        paymentLink?.description ||
        payment?.description ||
        `Payment received via Razorpay Payment Link (${paymentId || paymentLinkId || orderId})`;

      const paymentTimestamp =
        payment?.created_at ||
        paymentLink?.updated_at ||
        orderEntity?.created_at ||
        req.body?.created_at;

      const billType = (notes.billType || notes.bill_type || 'gst').toLowerCase() === 'non_gst'
        ? 'non_gst'
        : 'gst';

      const invoice = await PaymentController.createInvoiceFromPayment({
        orderId,
        paymentId,
        paymentLinkId,
        paymentMethod: payment?.method ? `Razorpay (${payment.method.toUpperCase()})` : 'Razorpay Payment Link',
        amountPaid,
        paymentDate: paymentTimestamp,
        customerData: {
          clientName: customerName,
          clientCompany: notes.clientCompany || notes.client_company || notes.company || '',
          clientEmail: customerEmail,
          clientPhone: customerPhone,
          clientAddress: notes.clientAddress || notes.client_address || notes.address || '',
          clientCity: notes.clientCity || notes.client_city || notes.city || '',
          clientState: notes.clientState || notes.client_state || notes.state || '',
          clientPincode: notes.clientPincode || notes.client_pincode || notes.pincode || '',
          clientGstin: notes.clientGstin || notes.client_gstin || notes.gstin || '',
          quotationId: notes.quotationId ? Number(notes.quotationId) : null
        },
        serviceData: {
          serviceTitle,
          serviceDescription,
          sacCode: notes.sacCode || notes.sac_code || '998314'
        },
        billType,
        companyId: notes.companyId || notes.company_id ? Number(notes.companyId || notes.company_id) : null
      });

      return res.json({
        success: true,
        status: 'ok',
        invoiceId: invoice?.id,
        docNumber: invoice?.doc_number
      });
    } catch (err) {
      logger.error(`[PaymentController] Webhook processing error: ${err.message}`, { stack: err.stack });
      return res.status(500).json({ error: err.message });
    }
  }
}

module.exports = PaymentController;

