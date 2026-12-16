/**
 * @file invoiceRoutes.js
 * @description API Routes for Quotation and Billing Module (GST and Non-GST IT Services).
 */

const express = require('express');
const router = express.Router();
const InvoiceController = require('../controllers/invoiceController');
const { requirePermission, requireAnyViewPermission } = require('../middleware/authMiddleware');

// Sales & billing revenue breakdown summary
router.get('/summary', requireAnyViewPermission(['billing', 'dashboard']), InvoiceController.getSummary);

// Standard IT Services catalog
router.get('/catalog', requireAnyViewPermission(['billing', 'dashboard']), InvoiceController.getCatalog);

// Next sequential document number
router.get('/next-number', requireAnyViewPermission(['billing', 'dashboard']), InvoiceController.getNextNumber);

// Printable HTML view (can be opened in new tab for native printing)
router.get('/:id/print', requireAnyViewPermission(['billing', 'dashboard']), InvoiceController.getPrintHtml);

// List invoices / quotations
router.get('/', requireAnyViewPermission(['billing', 'dashboard']), InvoiceController.list);

// Single invoice / quotation
router.get('/:id', requireAnyViewPermission(['billing', 'dashboard']), InvoiceController.getById);

// Create new invoice / quotation
router.post('/', requirePermission('billing', 'create'), InvoiceController.create);

// Update existing invoice / quotation
router.put('/:id', requirePermission('billing', 'edit'), InvoiceController.update);

// Update document status
router.patch('/:id/status', requirePermission('billing', 'edit'), InvoiceController.updateStatus);

// Convert quotation to invoice
router.post('/:id/convert', requirePermission('billing', 'create'), InvoiceController.convert);

// Delete document
router.delete('/:id', requirePermission('billing', 'delete'), InvoiceController.delete);

module.exports = router;

