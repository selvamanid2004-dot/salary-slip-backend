/**
 * @file vendorController.js
 * @description Controller for saving, listing, filtering, updating, recording installments,
 * and deleting Vendor Payment Records.
 */

const VendorRecordModel = require('../models/Vendor');
const logger = require('../utils/logger');

class VendorController {
  static async list(req, res, next) {
    try {
      const { search, status, payment_mode, from_date, to_date } = req.query || {};
      const records = await VendorRecordModel.getAll({ search, status, payment_mode, from_date, to_date });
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
      const { vendor_name, mobile_number, address, product_name, product_price, unit_price, quantity, advance_paid_amount } = req.body;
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
        return res.status(400).json({ success: false, message: 'Product / Service Name is required.' });
      }
      if (
        Number(product_price) < 0 ||
        Number(unit_price) < 0 ||
        Number(advance_paid_amount) < 0 ||
        (quantity !== undefined && Number(quantity) < 0)
      ) {
        return res.status(400).json({ success: false, message: 'Quantities and amounts cannot be negative.' });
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
      const { product_price, unit_price, quantity, advance_paid_amount } = req.body;
      if (
        (product_price !== undefined && Number(product_price) < 0) ||
        (unit_price !== undefined && Number(unit_price) < 0) ||
        (advance_paid_amount !== undefined && Number(advance_paid_amount) < 0) ||
        (quantity !== undefined && Number(quantity) < 0)
      ) {
        return res.status(400).json({ success: false, message: 'Quantities and amounts cannot be negative.' });
      }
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

  static async addPayment(req, res, next) {
    try {
      const amount = Number(req.body.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Payment amount must be greater than zero.' });
      }
      const updated = await VendorRecordModel.addPayment(req.params.id, req.body);
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Vendor payment record not found' });
      }
      logger.info(`[VendorController] Recorded installment ₹${amount} for vendor record #${updated.id}`);
      res.json({
        success: true,
        message: 'Payment installment recorded successfully.',
        data: updated
      });
    } catch (err) {
      logger.error(`[VendorController] addPayment error: ${err.message}`);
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
