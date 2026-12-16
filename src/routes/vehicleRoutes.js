/**
 * @file vehicleRoutes.js
 * @description API Routes for Vehicle Management, Gallery Images, and Automated Reminders.
 */

const express = require('express');
const router = express.Router();
const VehicleController = require('../controllers/vehicleController');

// Fleet summary & upcoming automatic reminders (must precede /:id)
router.get('/summary', VehicleController.getSummary);

// Vehicle CRUD
router.get('/', VehicleController.list);
router.get('/:id', VehicleController.getById);
router.post('/', VehicleController.create);
router.put('/:id', VehicleController.update);
router.delete('/:id', VehicleController.remove);

// Vehicle Images Management
router.post('/:id/images', VehicleController.uploadImages);
router.patch('/:id/images/:imageId/primary', VehicleController.setPrimaryImage);
router.delete('/:id/images/:imageId', VehicleController.deleteImage);

module.exports = router;
