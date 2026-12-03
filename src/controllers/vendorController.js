/**
 * @file vendorController.js
 * @description Simple controller for saving, listing, updating, and deleting Vendor Payment Records.
 */

const VendorRecordModel = require('../models/Vendor');
const logger = require('../utils/logger');

class VendorController {
  static async list(req, res, next) {
    try {
      const records = await VendorRecordModel.getAll();
      res.json({ success: true, count: records.length, data: records });
    } catch (err) {
      logger.error(`[VendorController] list error: ${err.message}`);
      next(err);
    }
  }

  static async getById(req, res, next) {
    try {
      const record = await VendorRecordModel.getById(req.params.id);
      if (!record) {
        return res.status(404).json({ success: false, message: 'Vendor payment record not found' });
      }
      res.json({ success: true, data: record });
    } catch (err) {
      logger.error(`[VendorController] getById error: ${err.message}`);
      next(err);
    }
  }

  static async create(req, res, next) {
    try {
      const { vendor_name, mobile_number, address, product_name, product_price, advance_paid_amount } = req.body;
      if (!vendor_name || !String(vendor_name).trim()) {
        return res.status(400).json({ success: false, message: 'Vendor Name is required.' });
      }
      if (!mobile_number || !String(mobile_number).trim()) {
        return res.status(400).json({ success: false, message: 'Mobile Number is required.' });
      }
      if (!address || !String(address).trim()) {
        return res.status(400).json({ success: false, message: 'Address is required.' });
      }
      if (!product_name || !String(product_name).trim()) {
        return res.status(400).json({ success: false, message: 'Product Name is required.' });
      }
      if (Number(product_price) < 0 || Number(advance_paid_amount) < 0) {
        return res.status(400).json({ success: false, message: 'Amounts cannot be negative.' });
      }

      const created = await VendorRecordModel.create(req.body);
      logger.info(`[VendorController] Saved vendor payment record #${created.id} for ${created.vendor_name}`);
      res.status(201).json({
        success: true,
        message: 'Vendor payment record saved successfully.',
        data: created
      });
    } catch (err) {
      logger.error(`[VendorController] create error: ${err.message}`);
      next(err);
    }
  }

  static async update(req, res, next) {
    try {
      const updated = await VendorRecordModel.update(req.params.id, req.body);
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Vendor payment record not found' });
      }
      res.json({
        success: true,
        message: 'Vendor payment record updated successfully.',
        data: updated
      });
    } catch (err) {
      logger.error(`[VendorController] update error: ${err.message}`);
      next(err);
    }
  }

  static async remove(req, res, next) {
    try {
      const existing = await VendorRecordModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Vendor payment record not found' });
      }
      await VendorRecordModel.delete(req.params.id);
      res.json({
        success: true,
        message: 'Vendor payment record deleted.'
      });
    } catch (err) {
      logger.error(`[VendorController] delete error: ${err.message}`);
      next(err);
    }
  }
}

module.exports = VendorController;
