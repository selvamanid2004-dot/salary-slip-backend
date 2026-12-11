/**
 * @file companyController.js
 * @description Controller handling Company Profile and Letterhead configuration endpoints.
 */

const CompanyModel = require('../models/Company');
const logger = require('../utils/logger');

/**
 * GET /api/company/list
 * Retrieves all saved company profiles
 */
const listCompanies = async (req, res, next) => {
  try {
    const companies = await CompanyModel.getAll();
    res.json({
      success: true,
      count: companies.length,
      data: companies
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/company/:id
 * Retrieves a single company profile by ID
 */
const getCompanyById = async (req, res, next) => {
  try {
    const company = await CompanyModel.getById(req.params.id);
    if (!company) {
      return res.status(404).json({ success: false, message: 'Company profile not found' });
    }
    res.json({
      success: true,
      data: company
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/company
 * Retrieves default/active company profile
 */
const getCompany = async (req, res, next) => {
  try {
    const company = await CompanyModel.get(req.query.company_id || null);
    res.json({
      success: true,
      data: company
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/company
 * Creates a new company profile
 */
const createCompany = async (req, res, next) => {
  try {
    const created = await CompanyModel.create(req.body);
    logger.info(`[Company] New profile created: #${created.id} ${created.company_name}`);
    res.status(201).json({
      success: true,
      message: `Company "${created.company_name}" created successfully`,
      data: created
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/company/:id?
 * Updates an existing company profile (by :id or default company)
 */
const updateCompany = async (req, res, next) => {
  try {
    const targetId = req.params.id || req.body?.id || null;
    const updated = await CompanyModel.update(req.body, targetId);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Company profile not found' });
    }
    logger.info(`[Company] Profile updated: #${updated.id} ${updated.company_name}`);
    res.json({
      success: true,
      message: 'Company profile updated successfully',
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/company/:id/default
 * Sets the given company as the default profile
 */
const setDefaultCompany = async (req, res, next) => {
  try {
    const updated = await CompanyModel.setDefault(req.params.id);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Company profile not found' });
    }
    logger.info(`[Company] Default company set to #${updated.id} ${updated.company_name}`);
    res.json({
      success: true,
      message: `"${updated.company_name}" set as default company`,
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/company/:id
 * Deletes a company profile
 */
const deleteCompany = async (req, res, next) => {
  try {
    const result = await CompanyModel.delete(req.params.id);
    if (!result.deleted) {
      return res.status(404).json({ success: false, message: 'Company profile not found' });
    }
    logger.info(`[Company] Profile deleted: #${req.params.id}`);
    res.json({
      success: true,
      message: 'Company profile deleted successfully'
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listCompanies,
  getCompanyById,
  getCompany,
  createCompany,
  updateCompany,
  setDefaultCompany,
  deleteCompany
};
