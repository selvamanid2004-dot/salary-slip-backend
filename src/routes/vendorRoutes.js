/**
 * @file vendorRoutes.js
 * @description Simple API Routes for Vendor Payment Records.
 */

const express = require('express');
const router = express.Router();
const VendorController = require('../controllers/vendorController');
const { requirePermission, requireAnyPermission } = require('../middleware/authMiddleware');

router.get('/', requirePermission('vendors', 'view'), VendorController.list);
router.get('/:id', requirePermission('vendors', 'view'), VendorController.getById);
router.post('/', requirePermission('vendors', 'create'), VendorController.create);
router.post('/:id/payments', requirePermission('vendors', 'edit'), VendorController.addPayment);
router.get('/:id/bills', requirePermission('vendors', 'view'), VendorController.listBills);
router.post('/:id/bills', requireAnyPermission([{ module: 'vendors', action: 'create' }, { module: 'vendors', action: 'edit' }]), VendorController.uploadBills);
router.get('/:id/bills/:billId', requirePermission('vendors', 'view'), VendorController.getBillFile);
router.put('/:id/bills/:billId', requirePermission('vendors', 'edit'), VendorController.updateBill);
router.delete('/:id/bills/:billId', requireAnyPermission([{ module: 'vendors', action: 'delete' }, { module: 'vendors', action: 'edit' }]), VendorController.deleteBill);
router.put('/:id', requirePermission('vendors', 'edit'), VendorController.update);
router.delete('/:id', requirePermission('vendors', 'delete'), VendorController.remove);

module.exports = router;
