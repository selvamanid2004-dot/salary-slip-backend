/**
 * @file razorpayService.js
 * @description Razorpay client wrapper and order/webhook utility functions.
 */

const Razorpay = require('razorpay');
const crypto = require('crypto');
const logger = require('../utils/logger');

let razorpayInstance = null;
let cachedCredsKey = '';

function getRazorpayInstance() {
  const key_id = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const key_secret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();

  if (!key_id || !key_secret) {
    razorpayInstance = null;
    cachedCredsKey = '';
    return null;
  }

  const credsKey = `${key_id}:${key_secret}`;
  if (!razorpayInstance || cachedCredsKey !== credsKey) {
    razorpayInstance = new Razorpay({
      key_id,
      key_secret
    });
    cachedCredsKey = credsKey;
  }
  return razorpayInstance;
}

/**
 * Creates a Razorpay Order
 */
async function createRazorpayOrder({ amountInRupees, receipt, notes = {} }) {
  const rzp = getRazorpayInstance();
  if (!rzp) {
    throw new Error('Razorpay keys not configured. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend .env');
  }

  const amountInPaise = Math.round(Number(amountInRupees) * 100);

  const options = {
    amount: amountInPaise,
    currency: 'INR',
    receipt: String(receipt || `rcpt_${Date.now()}`).substring(0, 40),
    notes: {
      ...notes
    }
  };

  const order = await rzp.orders.create(options);
  return order;
}

/**
 * Creates a Razorpay Payment Link with customer & service metadata in notes
 */
async function createRazorpayPaymentLink({ amountInRupees, description, customer = {}, notes = {} }) {
  const rzp = getRazorpayInstance();
  if (!rzp) {
    throw new Error('Razorpay keys not configured. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend .env');
  }

  const amountInPaise = Math.round(Number(amountInRupees) * 100);
  const contact = String(customer.phone || customer.contact || '').trim();
  const email = String(customer.email || '').trim();
  const name = String(customer.name || '').trim() || 'Customer';

  const linkPayload = {
    amount: amountInPaise,
    currency: 'INR',
    accept_partial: false,
    description: String(description || 'IT Services & Billing Payment').substring(0, 2048),
    customer: {
      name,
      ...(email ? { email } : {}),
      ...(contact ? { contact } : {})
    },
    notify: {
      sms: Boolean(contact),
      email: Boolean(email)
    },
    reminder_enable: true,
    notes: {
      ...notes
    }
  };

  return rzp.paymentLink.create(linkPayload);
}

/**
 * Verifies Razorpay Checkout Payment Signature
 */
function verifyPaymentSignature({ order_id, payment_id, signature }) {
  const key_secret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!key_secret || !order_id || !payment_id || !signature) return false;

  const hmac = crypto.createHmac('sha256', key_secret);
  hmac.update(`${order_id}|${payment_id}`);
  const generatedSignature = hmac.digest('hex');

  const sigStr = String(signature).trim();
  if (generatedSignature.length !== sigStr.length) return false;
  return crypto.timingSafeEqual(Buffer.from(generatedSignature, 'utf8'), Buffer.from(sigStr, 'utf8'));
}

/**
 * Verifies Razorpay Webhook Signature using constant-time HMAC SHA-256 comparison
 */
function verifyWebhookSignature(rawBody, signature, secret) {
  const webhookSecret = String(secret || process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret || !signature || !rawBody) return false;

  const hmac = crypto.createHmac('sha256', webhookSecret);
  hmac.update(rawBody);
  const expectedSignature = hmac.digest('hex');

  const sigStr = String(signature).trim();
  if (expectedSignature.length !== sigStr.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expectedSignature, 'utf8'), Buffer.from(sigStr, 'utf8'));
}

/**
 * Fetches Payment Details from Razorpay API
 */
async function fetchPaymentDetails(paymentId) {
  const rzp = getRazorpayInstance();
  if (!rzp || !paymentId) return null;
  try {
    return await rzp.payments.fetch(paymentId);
  } catch (err) {
    logger.error(`[Razorpay] Failed to fetch payment ${paymentId}: ${err.message}`);
    return null;
  }
}

/**
 * Fetches Payment Link Details from Razorpay API
 */
async function fetchPaymentLinkDetails(paymentLinkId) {
  const rzp = getRazorpayInstance();
  if (!rzp || !paymentLinkId) return null;
  try {
    return await rzp.paymentLink.fetch(paymentLinkId);
  } catch (err) {
    logger.error(`[Razorpay] Failed to fetch payment link ${paymentLinkId}: ${err.message}`);
    return null;
  }
}

/**
 * Fetches recent captured payments and paid payment links for reconciliation
 */
async function fetchRecentPayments(count = 25) {
  const rzp = getRazorpayInstance();
  if (!rzp) return [];
  const res = await rzp.payments.all({ count });
  return res?.items || [];
}

async function fetchRecentPaymentLinks(count = 25) {
  const rzp = getRazorpayInstance();
  if (!rzp) return [];
  const res = await rzp.paymentLink.all({ count });
  return res?.payment_links || res?.items || [];
}

module.exports = {
  getRazorpayInstance,
  createRazorpayOrder,
  createRazorpayPaymentLink,
  verifyPaymentSignature,
  verifyWebhookSignature,
  fetchPaymentDetails,
  fetchPaymentLinkDetails,
  fetchRecentPayments,
  fetchRecentPaymentLinks
};

