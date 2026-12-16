/**
 * @file companyRoutes.js
 * @description API Routes for Company Profile & Letterhead settings.
 */

const express = require('express');
const router = express.Router();
const companyController = require('../controllers/companyController');
const { requirePermission, requireAnyViewPermission } = require('../middleware/authMiddleware');

// GET /api/company/list - Retrieve all saved company profiles
router.get('/list', requireAnyViewPermission(['settings', 'dashboard', 'payroll', 'billing']), companyController.listCompanies);

// GET /api/company - Retrieve current default company profile
router.get('/', requireAnyViewPermission(['settings', 'dashboard', 'payroll', 'billing']), companyController.getCompany);

// GET /api/company/:id - Retrieve specific company profile
router.get('/:id', requireAnyViewPermission(['settings', 'dashboard', 'payroll', 'billing']), companyController.getCompanyById);

// POST /api/company - Create a new company profile
router.post('/', requirePermission('settings', 'create'), companyController.createCompany);

// PUT /api/company - Update default (or body.id) company profile
router.put('/', requirePermission('settings', 'edit'), companyController.updateCompany);

// PUT /api/company/:id - Update specific company profile
router.put('/:id', requirePermission('settings', 'edit'), companyController.updateCompany);

// PATCH /api/company/:id/default - Mark a company profile as default
router.patch('/:id/default', requirePermission('settings', 'edit'), companyController.setDefaultCompany);

// DELETE /api/company/:id - Delete a company profile
router.delete('/:id', requirePermission('settings', 'delete'), companyController.deleteCompany);

module.exports = router;
