/**
 * @file paymentController.js
 * @description Handles Razorpay order creation, payment verification, and webhook processing
 * for automatic GST invoice creation in the Billing Module.
 */

const {
  createRazorpayOrder,
  verifyPaymentSignature,
  verifyWebhookSignature,
  fetchPaymentDetails,
  getRazorpayInstance
} = require('../services/razorpayService');
const InvoiceModel = require('../models/Invoice');
const CompanyModel = require('../models/Company');
const { waitForDatabaseReady, ensureInvoicePaymentColumns } = require('../config/initDb');
const logger = require('../utils/logger');

// Per-payment/order lock map to prevent concurrent webhook race conditions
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

async function runWithPaymentLock(lockKey, task) {
  if (!lockKey) {
    return task();
  }
  const previous = inFlightPaymentLocks.get(lockKey) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  inFlightPaymentLocks.set(lockKey, current);
  try {
    return await current;
  } finally {
    if (inFlightPaymentLocks.get(lockKey) === current) {
      inFlightPaymentLocks.delete(lockKey);
    }
  }
}

class PaymentController {
  /**
   * GET /api/payments/config
   * Returns whether Razorpay is configured and public key_id for frontend Checkout
   */
  static async getConfig(req, res) {
    try {
      const key_id = process.env.RAZORPAY_KEY_ID || '';
      const isConfigured = Boolean(key_id && process.env.RAZORPAY_KEY_SECRET);

      return res.json({
        success: true,
        data: {
          isConfigured,
          keyId: key_id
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
        isGst = true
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
        billType: isGst ? 'gst' : 'non_gst'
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
    billType = 'gst'
  }) {
    // Ensure database connection and schema migrations are ready (critical on Render cold-start webhooks)
    await waitForDatabaseReady();
    await ensureInvoicePaymentColumns();

    const cleanPaymentId = paymentId ? String(paymentId).trim() : '';
    const cleanOrderId = orderId ? String(orderId).trim() : '';
    const lockKey = cleanPaymentId || cleanOrderId || null;

    return runWithPaymentLock(lockKey, async () => {
      // Check if an invoice for this payment ID or order ID already exists
      const existing = await InvoiceModel.findByPaymentOrOrder(cleanPaymentId, cleanOrderId);
      if (existing) {
        // Enrich generic/empty fields if a later event (e.g. payment_link.paid) carries richer details
        const patch = {};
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
        if (paymentLinkId && existing.notes && !existing.notes.includes(paymentLinkId)) {
          patch.notes = `${existing.notes} | Payment Link ID: ${paymentLinkId}`;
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
          logger.info(`[PaymentController] Enriched existing auto-invoice #${existing.doc_number} for payment ${cleanPaymentId || cleanOrderId}`);
          return updated || existing;
        }

        logger.info(`[PaymentController] Invoice already exists for payment ${cleanPaymentId || cleanOrderId} (#${existing.doc_number})`);
        return existing;
      }

      // 1. Fetch company profile snapshot
      await CompanyModel.get();

      // 2. Prepare line items and calculate tax
      // For a GST bill where the customer paid a total amount (e.g., ₹11,800),
      // Grand Total = ₹11,800.
      // If GST rate is 18%, Subtotal = 11,800 / 1.18 = ₹10,000, Total GST = ₹1,800.
      const normalizedBillType = billType === 'non_gst' ? 'non_gst' : 'gst';
      const isGst = normalizedBillType === 'gst';
      const gstRate = isGst ? 18.00 : 0.00;
      const totalAmount = Number(amountPaid) || 0;

      let subtotal = totalAmount;
      if (isGst && gstRate > 0) {
        subtotal = Math.round((totalAmount / (1 + (gstRate / 100))) * 100) / 100;
      }

      const serviceTitle = serviceData.serviceTitle || 'IT Services & Software Solutions';
      const serviceDescription = serviceData.serviceDescription || `Payment received via Razorpay (Transaction ID: ${cleanPaymentId || 'N/A'})`;
      const sacCode = serviceData.sacCode || (isGst ? '998314' : '');

      const items = [
        {
          id: 'item_1',
          service_title: serviceTitle,
          description: serviceDescription,
          sac_code: sacCode,
          qty: 1,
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
      if (paymentLinkId) {
        noteParts.push(`Payment Link ID: ${paymentLinkId}`);
      } else if (cleanOrderId) {
        noteParts.push(`Order ID: ${cleanOrderId}`);
      }

      // Build complete invoice payload
      const invoicePayload = {
        doc_type: 'invoice',
        bill_type: normalizedBillType,
        issue_date: issueDateStr,
        due_date: issueDateStr,
        status: 'paid', // Marked as paid because customer completed payment

        // Customer details
        client_name: (customerData.clientName || customerData.name || '').trim() || 'Valued Customer',
        client_company: (customerData.clientCompany || customerData.company || '').trim(),
        client_email: (customerData.clientEmail || customerData.email || '').trim(),
        client_phone: (customerData.clientPhone || customerData.phone || '').trim(),
        client_address: (customerData.clientAddress || customerData.address || '').trim(),
        client_city: (customerData.clientCity || customerData.city || '').trim(),
        client_state: (customerData.clientState || customerData.state || '').trim(),
        client_pincode: (customerData.clientPincode || customerData.pincode || '').trim(),
        client_gstin: (customerData.clientGstin || customerData.gstin || '').trim(),

        // Service items
        items,
        discount_rate: 0,
        discount_amount: 0,
        tax_type: isGst ? 'cgst_sgst' : 'none',
        gst_rate: gstRate,

        // Payment details
        payment_id: cleanPaymentId || null,
        order_id: cleanOrderId || null,
        payment_method: paymentMethod || 'Razorpay Online',

        notes: noteParts.join(' | ')
      };

      const newInvoice = await InvoiceModel.create(invoicePayload);
      logger.info(`[PaymentController] Successfully created auto-invoice #${newInvoice.doc_number} for payment ${cleanPaymentId || cleanOrderId}`);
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
        billType = 'gst'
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
        paymentMethod = paymentInfo.method ? `Razorpay (${paymentInfo.method.toUpperCase()})` : 'Razorpay';
        if (paymentInfo.amount) {
          verifiedAmount = paymentInfo.amount / 100;
        }
        if (paymentInfo.created_at) {
          paymentCreatedAt = paymentInfo.created_at;
        }
      }

      // Generate GST Invoice in the Billing Module
      const invoice = await PaymentController.createInvoiceFromPayment({
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        paymentMethod,
        amountPaid: verifiedAmount,
        paymentDate: paymentCreatedAt,
        customerData,
        serviceData,
        billType
      });

      return res.json({
        success: true,
        message: 'Payment verified and GST invoice generated successfully!',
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
   * POST /api/payments/webhook
   * Razorpay Webhook endpoint for 100% automated background capture
   */
  static async handleWebhook(req, res) {
    try {
      const signature = req.headers['x-razorpay-signature'];
      const rawBody = req.rawBody || JSON.stringify(req.body);

      // Verify webhook signature if secret configured
      if (process.env.RAZORPAY_WEBHOOK_SECRET) {
        const isValid = verifyWebhookSignature(rawBody, signature);
        if (!isValid) {
          logger.warn('[PaymentController] Webhook signature verification failed');
          return res.status(400).json({ status: 'invalid_signature' });
        }
      }

      const event = req.body?.event;
      logger.info(`[PaymentController] Received Razorpay Webhook: ${event}`);

      // Handle payment capture, order paid, or payment link paid events
      if (
        event === 'payment.captured' ||
        event === 'order.paid' ||
        event === 'payment_link.paid'
      ) {
        const payment = req.body.payload?.payment?.entity;
        const orderEntity = req.body.payload?.order?.entity;
        const paymentLink = req.body.payload?.payment_link?.entity;

        // Extract IDs reliably across all 3 event shapes
        const paymentId =
          payment?.id ||
          paymentLink?.payment_id ||
          paymentLink?.payments?.[0]?.payment_id ||
          (paymentLink?.id ? `plink_${paymentLink.id}` : '');

        const orderId =
          payment?.order_id ||
          orderEntity?.id ||
          paymentLink?.order_id ||
          paymentLink?.id ||
          '';

        const amountInPaise =
          payment?.amount ??
          paymentLink?.amount_paid ??
          paymentLink?.amount ??
          orderEntity?.amount_paid ??
          orderEntity?.amount ??
          0;
        const amountPaid = Number(amountInPaise) / 100;

        // Merge notes safely so empty {} / [] in payment.notes does not hide paymentLink.notes or order.notes
        const notes = {
          ...normalizeNotes(orderEntity?.notes),
          ...normalizeNotes(paymentLink?.notes),
          ...normalizeNotes(payment?.notes)
        };

        // Extract customer details from notes, payment_link, or payment entity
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
          `Payment received via Razorpay Payment Link (${paymentId || orderId})`;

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
          paymentLinkId: paymentLink?.id || '',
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
            clientGstin: notes.clientGstin || notes.client_gstin || notes.gstin || ''
          },
          serviceData: {
            serviceTitle,
            serviceDescription,
            sacCode: notes.sacCode || notes.sac_code || '998314'
          },
          billType
        });

        return res.json({
          status: 'ok',
          invoiceId: invoice?.id,
          docNumber: invoice?.doc_number
        });
      }

      return res.json({ status: 'ok' });
    } catch (err) {
      logger.error(`[PaymentController] Webhook processing error: ${err.message}`, { stack: err.stack });
      return res.status(500).json({ error: err.message });
    }
  }
}

module.exports = PaymentController;

