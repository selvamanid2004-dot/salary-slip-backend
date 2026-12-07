/**
 * @file vendorRoutes.js
 * @description Simple API Routes for Vendor Payment Records.
 */

const express = require('express');
const router = express.Router();
const VendorController = require('../controllers/vendorController');

router.get('/', VendorController.list);
router.get('/:id', VendorController.getById);
router.post('/', VendorController.create);
router.post('/:id/payments', VendorController.addPayment);
router.get('/:id/bills', VendorController.listBills);
router.post('/:id/bills', VendorController.uploadBills);
router.get('/:id/bills/:billId', VendorController.getBillFile);
router.put('/:id/bills/:billId', VendorController.updateBill);
router.delete('/:id/bills/:billId', VendorController.deleteBill);
router.put('/:id', VendorController.update);
router.delete('/:id', VendorController.remove);

module.exports = router;
