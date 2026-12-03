/**
 * @file vendorController.js
 * @description Controller for Vendor Management, Payment Recording, History Tracking, and Reports.
 */

const VendorModel = require('../models/Vendor');
const CompanyModel = require('../models/Company');
const { generateVendorReportHtml } = require('../services/vendorReportHtmlGenerator');
const logger = require('../utils/logger');

class VendorController {
  /**
   * GET /api/vendors
   * List all vendors with vendor-wise payable, paid, pending totals and dashboard summary
   */
  static async listVendors(req, res, next) {
    try {
      const { search, status, payment_status, category, outstanding_only } = req.query;
      const result = await VendorModel.getAll({
        search,
        status,
        payment_status,
        category,
        outstanding_only
      });
      res.json({
        success: true,
        count: result.vendors.length,
        data: result.vendors,
        summary: result.summary
      });
    } catch (err) {
      logger.error(`[VendorController] listVendors error: ${err.message}`);
      next(err);
    }
  }

  /**
   * GET /api/vendors/payments
   * List complete vendor payment history across all vendors
   */
  static async listPayments(req, res, next) {
    try {
      const { vendor_id, payment_method, search, from_date, to_date } = req.query;
      const payments = await VendorModel.getAllPayments({
        vendor_id,
        payment_method,
        search,
        from_date,
        to_date
      });
      res.json({
        success: true,
        count: payments.length,
        data: payments
      });
    } catch (err) {
      logger.error(`[VendorController] listPayments error: ${err.message}`);
      next(err);
    }
  }

  /**
   * GET /api/vendors/report
   * Generate vendor-wise payment report with complete transaction details
   */
  static async getReport(req, res, next) {
    try {
      const { vendor_id, from_date, to_date, status } = req.query;
      const report = await VendorModel.getReport({ vendor_id, from_date, to_date, status });
      res.json({ success: true, data: report });
    } catch (err) {
      logger.error(`[VendorController] getReport error: ${err.message}`);
      next(err);
    }
  }

  /**
   * GET /api/vendors/report/print
   * Returns printable HTML vendor-wise payment report
   */
  static async getReportPrintHtml(req, res, next) {
    try {
      const { vendor_id, from_date, to_date, status } = req.query;
      const [report, company] = await Promise.all([
        VendorModel.getReport({ vendor_id, from_date, to_date, status }),
        CompanyModel.get()
      ]);
      const html = generateVendorReportHtml(report, company);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch (err) {
      logger.error(`[VendorController] getReportPrintHtml error: ${err.message}`);
      next(err);
    }
  }

  /**
   * GET /api/vendors/:id
   * Get single vendor details with computed balance and full payment history
   */
  static async getVendorById(req, res, next) {
    try {
      const vendor = await VendorModel.getById(req.params.id);
      if (!vendor) {
        return res.status(404).json({ success: false, message: 'Vendor not found' });
      }
      res.json({ success: true, data: vendor });
    } catch (err) {
      logger.error(`[VendorController] getVendorById error: ${err.message}`);
      next(err);
    }
  }

  /**
   * POST /api/vendors
   * Create a new vendor (and optionally record an initial payment)
   */
  static async createVendor(req, res, next) {
    try {
      const { vendor_name, phone, total_payable, initial_amount_paid, amount_paid } = req.body;
      if (!vendor_name || !String(vendor_name).trim()) {
        return res.status(400).json({
          success: false,
          message: 'Vendor name is required.'
        });
      }
      if (!phone || !String(phone).trim()) {
        return res.status(400).json({
          success: false,
          message: 'Vendor contact phone number is required.'
        });
      }
      if (Number(total_payable) < 0 || Number(initial_amount_paid ?? amount_paid ?? 0) < 0) {
        return res.status(400).json({
          success: false,
          message: 'Amounts cannot be negative.'
        });
      }

      const created = await VendorModel.createVendor(req.body);
      logger.info(`[VendorController] Created vendor ${created.vendor_code} (${created.vendor_name})`);
      res.status(201).json({
        success: true,
        message: 'Vendor record saved successfully.',
        data: created
      });
    } catch (err) {
      logger.error(`[VendorController] createVendor error: ${err.message}`);
      next(err);
    }
  }

  /**
   * PUT /api/vendors/:id
   * Update vendor details and total payable
   */
  static async updateVendor(req, res, next) {
    try {
      const updated = await VendorModel.updateVendor(req.params.id, req.body);
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Vendor not found' });
      }
      logger.info(`[VendorController] Updated vendor ${updated.vendor_code}`);
      res.json({
        success: true,
        message: 'Vendor updated successfully.',
        data: updated
      });
    } catch (err) {
      logger.error(`[VendorController] updateVendor error: ${err.message}`);
      next(err);
    }
  }

  /**
   * DELETE /api/vendors/:id
   * Delete a vendor and its payment records
   */
  static async deleteVendor(req, res, next) {
    try {
      const existing = await VendorModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Vendor not found' });
      }
      await VendorModel.deleteVendor(req.params.id);
      logger.info(`[VendorController] Deleted vendor ${existing.vendor_code}`);
      res.json({
        success: true,
        message: `Vendor ${existing.vendor_name} deleted successfully.`
      });
    } catch (err) {
      logger.error(`[VendorController] deleteVendor error: ${err.message}`);
      next(err);
    }
  }

  /**
   * POST /api/vendors/:id/payments
   * Record a new payment made to a vendor (and optionally add a new bill_amount to total_payable)
   */
  static async recordPayment(req, res, next) {
    try {
      const { amount_paid, bill_amount, payment_date, payment_method } = req.body;
      const paidVal = Number(amount_paid) || 0;
      const billVal = Number(bill_amount) || 0;

      if (paidVal <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Payment amount paid must be greater than zero.'
        });
      }
      if (billVal < 0) {
        return res.status(400).json({
          success: false,
          message: 'Bill amount cannot be negative.'
        });
      }
      if (!payment_date) {
        return res.status(400).json({
          success: false,
          message: 'Payment date is required.'
        });
      }
      if (!payment_method) {
        return res.status(400).json({
          success: false,
          message: 'Payment method is required.'
        });
      }

      const result = await VendorModel.recordPayment(req.params.id, req.body);
      logger.info(`[VendorController] Recorded payment ${result.payment.receipt_number} (${paidVal}) for vendor #${req.params.id}`);
      res.status(201).json({
        success: true,
        message: 'Vendor payment recorded successfully.',
        data: result
      });
    } catch (err) {
      if (err.message === 'Vendor not found') {
        return res.status(404).json({ success: false, message: err.message });
      }
      logger.error(`[VendorController] recordPayment error: ${err.message}`);
      next(err);
    }
  }

  /**
   * PUT /api/vendors/payments/:paymentId
   * Update an existing payment transaction
   */
  static async updatePayment(req, res, next) {
    try {
      if (req.body.amount_paid !== undefined && Number(req.body.amount_paid) <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Payment amount paid must be greater than zero.'
        });
      }
      const result = await VendorModel.updatePayment(req.params.paymentId, req.body);
      if (!result) {
        return res.status(404).json({ success: false, message: 'Payment record not found' });
      }
      logger.info(`[VendorController] Updated payment #${req.params.paymentId}`);
      res.json({
        success: true,
        message: 'Payment record updated successfully.',
        data: result
      });
    } catch (err) {
      logger.error(`[VendorController] updatePayment error: ${err.message}`);
      next(err);
    }
  }

  /**
   * DELETE /api/vendors/payments/:paymentId
   * Delete a vendor payment transaction
   */
  static async deletePayment(req, res, next) {
    try {
      const ok = await VendorModel.deletePayment(req.params.paymentId);
      if (!ok) {
        return res.status(404).json({ success: false, message: 'Payment record not found' });
      }
      logger.info(`[VendorController] Deleted payment #${req.params.paymentId}`);
      res.json({
        success: true,
        message: 'Payment record deleted successfully.'
      });
    } catch (err) {
      logger.error(`[VendorController] deletePayment error: ${err.message}`);
      next(err);
    }
  }
}

module.exports = VendorController;
