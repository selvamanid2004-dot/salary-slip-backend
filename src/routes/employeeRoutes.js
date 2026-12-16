/**
 * @file employeeRoutes.js
 * @description API Routes for Employee Directory & Profile management.
 */

const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const { validateEmployee } = require('../middleware/validator');
const { requirePermission, requireAnyViewPermission, requireAnyPermission } = require('../middleware/authMiddleware');

// GET /api/employees - List all employees with search & filters
router.get('/', requireAnyViewPermission(['employees', 'occasions', 'payroll']), employeeController.getEmployees);

// GET /api/employees/stats/summary - Workforce statistics
router.get('/stats/summary', requireAnyViewPermission(['employees', 'dashboard']), employeeController.getEmployeeStats);

// GET /api/employees/:id - Retrieve single employee
router.get('/:id', requireAnyViewPermission(['employees', 'occasions', 'payroll']), employeeController.getEmployeeById);

// POST /api/employees - Create employee
router.post('/', requireAnyPermission([{ module: 'employees', action: 'create' }, { module: 'occasions', action: 'create' }]), validateEmployee, employeeController.createEmployee);

// PUT /api/employees/:id - Update employee
router.put('/:id', requireAnyPermission([{ module: 'employees', action: 'edit' }, { module: 'occasions', action: 'edit' }]), validateEmployee, employeeController.updateEmployee);

// DELETE /api/employees/:id - Remove employee
router.delete('/:id', requirePermission('employees', 'delete'), employeeController.deleteEmployee);

module.exports = router;
