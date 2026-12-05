/**
 * @file paymentRoutes.js
 * @description Routes for Razorpay payment initialization, verification, and webhooks.
 */

const express = require('express');
const router = express.Router();
const PaymentController = require('../controllers/paymentController');
const { requireAuth } = require('../middleware/authMiddleware');

// Public config: Check if Razorpay is configured and get keyId
router.get('/config', PaymentController.getConfig);

// Create order
router.post('/create-order', PaymentController.createOrder);

// Create Razorpay Payment Link (protected)
router.post('/create-payment-link', requireAuth, PaymentController.createPaymentLink);

// Sync paid Razorpay payment links / captured payments into invoices (protected)
router.post('/sync', requireAuth, PaymentController.syncPaidPayments);

// Verify payment and auto-generate invoice
router.post('/verify', PaymentController.verifyAndCreateInvoice);

// Razorpay webhook endpoint (public, verified by Razorpay HMAC signature / API confirmation)
router.post('/webhook', PaymentController.handleWebhook);

module.exports = router;

