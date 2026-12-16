/**
 * @file userRoutes.js
 * @description Routes for Super Admin User Management & Permission Control.
 */

const express = require('express');
const router = express.Router();
const UserController = require('../controllers/userController');
const { requireSuperAdmin } = require('../middleware/authMiddleware');

router.use(requireSuperAdmin);

router.get('/modules', UserController.getModules);
router.get('/', UserController.list);
router.get('/:id', UserController.getById);
router.post('/', UserController.create);
router.put('/:id', UserController.update);
router.delete('/:id', UserController.remove);

module.exports = router;
