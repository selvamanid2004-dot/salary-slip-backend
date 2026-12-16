/**
 * @file vehicleController.js
 * @description Controller for Vehicle Fleet Management, Image Gallery, and Service/Insurance Reminders.
 */

const VehicleModel = require('../models/Vehicle');
const logger = require('../utils/logger');

class VehicleController {
  /**
   * GET /api/vehicles
   */
  static async list(req, res, next) {
    try {
      const { search, status, fuel_type, reminder_filter, company_id } = req.query;
      const [vehicles, summary] = await Promise.all([
        VehicleModel.getAll({ search, status, fuel_type, reminder_filter, company_id }),
        VehicleModel.getSummary({ company_id })
      ]);
      res.json({
        success: true,
        count: vehicles.length,
        summary,
        data: vehicles
      });
    } catch (err) {
      logger.error(`[VehicleController] List error: ${err.message}`);
      next(err);
    }
  }

  /**
   * GET /api/vehicles/summary
   */
  static async getSummary(req, res, next) {
    try {
      const { company_id } = req.query;
      const summary = await VehicleModel.getSummary({ company_id });
      res.json({ success: true, data: summary });
    } catch (err) {
      logger.error(`[VehicleController] Summary error: ${err.message}`);
      next(err);
    }
  }

  /**
   * GET /api/vehicles/:id
   */
  static async getById(req, res, next) {
    try {
      const vehicle = await VehicleModel.getById(req.params.id);
      if (!vehicle) {
        return res.status(404).json({ success: false, message: 'Vehicle not found' });
      }
      res.json({ success: true, data: vehicle });
    } catch (err) {
      logger.error(`[VehicleController] GetById error: ${err.message}`);
      next(err);
    }
  }

  /**
   * POST /api/vehicles
   */
  static async create(req, res, next) {
    try {
      const created = await VehicleModel.create(req.body);
      logger.info(`[VehicleController] Added vehicle #${created.id}: ${created.vehicle_number} (${created.vehicle_name})`);
      res.status(201).json({
        success: true,
        message: `Vehicle ${created.vehicle_number} added successfully.`,
        data: created
      });
    } catch (err) {
      logger.error(`[VehicleController] Create error: ${err.message}`);
      next(err);
    }
  }

  /**
   * PUT /api/vehicles/:id
   */
  static async update(req, res, next) {
    try {
      const updated = await VehicleModel.update(req.params.id, req.body);
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Vehicle not found' });
      }
      logger.info(`[VehicleController] Updated vehicle #${updated.id}: ${updated.vehicle_number}`);
      res.json({
        success: true,
        message: `Vehicle ${updated.vehicle_number} updated successfully.`,
        data: updated
      });
    } catch (err) {
      logger.error(`[VehicleController] Update error: ${err.message}`);
      next(err);
    }
  }

  /**
   * POST /api/vehicles/:id/images
   */
  static async uploadImages(req, res, next) {
    try {
      const vehicle = await VehicleModel.getById(req.params.id);
      if (!vehicle) {
        return res.status(404).json({ success: false, message: 'Vehicle not found' });
      }
      const { images } = req.body;
      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ success: false, message: 'Please provide at least one image to upload.' });
      }
      await VehicleModel.addImages(req.params.id, images);
      const updated = await VehicleModel.getById(req.params.id);
      res.status(201).json({
        success: true,
        message: `${images.length} vehicle image(s) uploaded.`,
        data: updated
      });
    } catch (err) {
      logger.error(`[VehicleController] UploadImages error: ${err.message}`);
      next(err);
    }
  }

  /**
   * PATCH /api/vehicles/:id/images/:imageId/primary
   */
  static async setPrimaryImage(req, res, next) {
    try {
      await VehicleModel.setPrimaryImage(req.params.id, req.params.imageId);
      const updated = await VehicleModel.getById(req.params.id);
      res.json({ success: true, message: 'Primary vehicle photo updated.', data: updated });
    } catch (err) {
      logger.error(`[VehicleController] SetPrimaryImage error: ${err.message}`);
      next(err);
    }
  }

  /**
   * DELETE /api/vehicles/:id/images/:imageId
   */
  static async deleteImage(req, res, next) {
    try {
      await VehicleModel.deleteImage(req.params.id, req.params.imageId);
      const updated = await VehicleModel.getById(req.params.id);
      res.json({ success: true, message: 'Vehicle image deleted.', data: updated });
    } catch (err) {
      logger.error(`[VehicleController] DeleteImage error: ${err.message}`);
      next(err);
    }
  }

  /**
   * DELETE /api/vehicles/:id
   */
  static async remove(req, res, next) {
    try {
      const existing = await VehicleModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Vehicle not found' });
      }
      await VehicleModel.remove(req.params.id);
      logger.info(`[VehicleController] Deleted vehicle ${existing.vehicle_number}`);
      res.json({
        success: true,
        message: `Vehicle ${existing.vehicle_number} deleted successfully.`
      });
    } catch (err) {
      logger.error(`[VehicleController] Delete error: ${err.message}`);
      next(err);
    }
  }
}

module.exports = VehicleController;
