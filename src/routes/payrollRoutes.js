/**
 * @file payrollRoutes.js
 * @description API Routes for Payroll calculation, generation, and salary slips.
 */

const express = require('express');
const router = express.Router();
const payrollController = require('../controllers/payrollController');
const { validatePayroll } = require('../middleware/validator');
const { requirePermission, requireAnyViewPermission, requireAnyPermission } = require('../middleware/authMiddleware');

// GET /api/payroll - List salary slips (optional query filters: month, year, employee_id, status)
router.get('/', requireAnyViewPermission(['payroll', 'dashboard']), payrollController.getPayrolls);

// GET /api/payroll/summary/stats - Financial overview of disbursements
router.get('/summary/stats', requireAnyViewPermission(['payroll', 'dashboard']), payrollController.getPayrollSummary);

// GET /api/payroll/export/csv - Export filtered payroll disbursement records to CSV
router.get('/export/csv', requirePermission('payroll', 'view'), payrollController.exportPayrollCsv);

// GET /api/payroll/annual-statement - Get 12-month annual salary statement for an employee
router.get('/annual-statement', requirePermission('payroll', 'view'), payrollController.getAnnualSalaryStatement);

// POST /api/payroll/bulk-generate - Process and persist payslips for all/multiple employees
router.post('/bulk-generate', requirePermission('payroll', 'create'), payrollController.bulkGeneratePayroll);

// GET /api/payroll/:id/html - Render printable HTML view of the salary slip
router.get('/:id/html', requireAnyViewPermission(['payroll', 'dashboard']), payrollController.getPayrollHtml);

// GET /api/payroll/:id - Get salary slip record details
router.get('/:id', requireAnyViewPermission(['payroll', 'dashboard']), payrollController.getPayrollById);

// POST /api/payroll/preview - Preview salary calculation before committing
router.post('/preview', requireAnyPermission([{ module: 'payroll', action: 'view' }, { module: 'payroll', action: 'create' }]), validatePayroll, payrollController.previewPayroll);

// POST /api/payroll/generate - Process and persist monthly salary slip
router.post('/generate', requirePermission('payroll', 'create'), validatePayroll, payrollController.generatePayroll);

// DELETE /api/payroll/:id - Remove salary slip
router.delete('/:id', requirePermission('payroll', 'delete'), payrollController.deletePayroll);

module.exports = router;
