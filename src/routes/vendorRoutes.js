/**
 * @file vendorRoutes.js
 * @description API Routes for Vendor Payment Management Module.
 */

const express = require('express');
const router = express.Router();
const VendorController = require('../controllers/vendorController');

// Vendor-wise reports (placed before /:id to avoid param collision)
router.get('/report/print', VendorController.getReportPrintHtml);
router.get('/report', VendorController.getReport);

// Payment history endpoints across all vendors
router.get('/payments', VendorController.listPayments);
router.put('/payments/:paymentId', VendorController.updatePayment);
router.delete('/payments/:paymentId', VendorController.deletePayment);

// Vendor master CRUD & per-vendor payment recording
router.get('/', VendorController.listVendors);
router.get('/:id', VendorController.getVendorById);
router.post('/', VendorController.createVendor);
router.put('/:id', VendorController.updateVendor);
router.delete('/:id', VendorController.deleteVendor);
router.post('/:id/payments', VendorController.recordPayment);

module.exports = router;
