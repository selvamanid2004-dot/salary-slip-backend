/**
 * @file companyRoutes.js
 * @description API Routes for Company Profile & Letterhead settings.
 */

const express = require('express');
const router = express.Router();
const companyController = require('../controllers/companyController');

// GET /api/company/list - Retrieve all saved company profiles
router.get('/list', companyController.listCompanies);

// GET /api/company - Retrieve current default company profile
router.get('/', companyController.getCompany);

// GET /api/company/:id - Retrieve specific company profile
router.get('/:id', companyController.getCompanyById);

// POST /api/company - Create a new company profile
router.post('/', companyController.createCompany);

// PUT /api/company - Update default (or body.id) company profile
router.put('/', companyController.updateCompany);

// PUT /api/company/:id - Update specific company profile
router.put('/:id', companyController.updateCompany);

// PATCH /api/company/:id/default - Mark a company profile as default
router.patch('/:id/default', companyController.setDefaultCompany);

// DELETE /api/company/:id - Delete a company profile
router.delete('/:id', companyController.deleteCompany);

module.exports = router;
