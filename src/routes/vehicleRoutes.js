/**
 * @file vehicleRoutes.js
 * @description API Routes for Vehicle Management, Gallery Images, and Automated Reminders.
 */

const express = require('express');
const router = express.Router();
const VehicleController = require('../controllers/vehicleController');
const { requirePermission, requireAnyViewPermission, requireAnyPermission } = require('../middleware/authMiddleware');

// Fleet summary & upcoming automatic reminders (must precede /:id)
router.get('/summary', requireAnyViewPermission(['vehicles', 'dashboard']), VehicleController.getSummary);

// Vehicle CRUD
router.get('/', requirePermission('vehicles', 'view'), VehicleController.list);
router.get('/:id', requirePermission('vehicles', 'view'), VehicleController.getById);
router.post('/', requirePermission('vehicles', 'create'), VehicleController.create);
router.put('/:id', requirePermission('vehicles', 'edit'), VehicleController.update);
router.delete('/:id', requirePermission('vehicles', 'delete'), VehicleController.remove);

// Vehicle Images Management
router.post('/:id/images', requireAnyPermission([{ module: 'vehicles', action: 'create' }, { module: 'vehicles', action: 'edit' }]), VehicleController.uploadImages);
router.patch('/:id/images/:imageId/primary', requirePermission('vehicles', 'edit'), VehicleController.setPrimaryImage);
router.delete('/:id/images/:imageId', requireAnyPermission([{ module: 'vehicles', action: 'delete' }, { module: 'vehicles', action: 'edit' }]), VehicleController.deleteImage);

module.exports = router;
