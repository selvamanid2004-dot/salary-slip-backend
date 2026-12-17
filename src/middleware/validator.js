/**
 * @file validator.js
 * @description Request validation middleware.
 * Ensures incoming payload bodies contain mandatory fields and correct data types
 * before reaching the controllers.
 */

function isValidYmd(str) {
  if (!str) return false;
  const s = String(str).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function getTodayIstYmd() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Validates Employee payload with strict code, name, date, and salary rules
 */
const validateEmployee = (req, res, next) => {
  const {
    employee_code,
    employee_name,
    first_name,
    date_of_joining,
    date_of_birth,
    wedding_anniversary,
    role,
    designation,
    department,
    location,
    basic_salary,
    hra,
    rent_allowance,
    conveyance_allowance,
    medical_allowance,
    phone,
    email
  } = req.body;

  const errors = [];
  const cleanCode = String(employee_code || '').trim().toUpperCase();
  const cleanName = String(employee_name || first_name || '').replace(/\s+/g, ' ').trim();
  const cleanRole = String(role || designation || '').trim();
  const cleanDept = String(department || '').trim();
  const cleanLoc = String(location || '').trim();
  const today = getTodayIstYmd();

  // 1. Employee Code rule
  if (!cleanCode) {
    errors.push('Employee Code is required');
  } else if (!/^[A-Z0-9_-]{2,30}$/.test(cleanCode)) {
    errors.push('Employee Code must be 2–30 characters using only letters, numbers, hyphens, or underscores (no spaces)');
  }

  // 2. Employee Name rule
  if (!cleanName || cleanName.length < 2) {
    errors.push('Employee Name must be at least 2 characters');
  }

  // 3. Role & Department rules
  if (!cleanRole || cleanRole.length < 2) {
    errors.push('Role / Designation must be at least 2 characters');
  }
  if (cleanDept && cleanDept.length > 100) {
    errors.push('Department must not exceed 100 characters');
  }
  if (cleanLoc && cleanLoc.length > 100) {
    errors.push('Location must not exceed 100 characters');
  }

  // 4. Dates consistency rules
  const doj = date_of_joining ? String(date_of_joining).slice(0, 10) : '';
  if (!doj || !isValidYmd(doj)) {
    errors.push('Valid Date of Joining (YYYY-MM-DD) is required');
  }

  const dob = date_of_birth ? String(date_of_birth).slice(0, 10) : '';
  if (dob) {
    if (!isValidYmd(dob)) {
      errors.push('Date of Birth must be a valid calendar date (YYYY-MM-DD)');
    } else if (dob > today) {
      errors.push('Date of Birth cannot be in the future');
    }
  }

  const anniv = wedding_anniversary ? String(wedding_anniversary).slice(0, 10) : '';
  if (anniv) {
    if (!isValidYmd(anniv)) {
      errors.push('Wedding Anniversary Date must be a valid calendar date (YYYY-MM-DD)');
    } else if (anniv > today) {
      errors.push('Wedding Anniversary Date cannot be in the future');
    } else if (dob && isValidYmd(dob) && anniv <= dob) {
      errors.push('Wedding Anniversary Date must be after Date of Birth');
    }
  }

  // 5. Salary non-negative finite number rules
  if (basic_salary === undefined || basic_salary === null || basic_salary === '' || !Number.isFinite(Number(basic_salary)) || Number(basic_salary) < 0) {
    errors.push('Basic Salary must be 0 or a positive number');
  }
  const resolvedHra = hra !== undefined ? hra : rent_allowance;
  if (resolvedHra !== undefined && resolvedHra !== null && resolvedHra !== '' && (!Number.isFinite(Number(resolvedHra)) || Number(resolvedHra) < 0)) {
    errors.push('HRA must be 0 or a positive number');
  }
  const resolvedConv = conveyance_allowance !== undefined ? conveyance_allowance : medical_allowance;
  if (resolvedConv !== undefined && resolvedConv !== null && resolvedConv !== '' && (!Number.isFinite(Number(resolvedConv)) || Number(resolvedConv) < 0)) {
    errors.push('Conveyance Allowance must be 0 or a positive number');
  }

  // 6. Optional contact format rules
  if (phone && String(phone).trim()) {
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      errors.push('Phone number must contain 7 to 15 digits');
    }
  }
  if (email && String(email).trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    errors.push('Email address format is invalid');
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: errors[0],
      errors
    });
  }

  // Normalize body values cleanly
  req.body.employee_code = cleanCode;
  req.body.employee_name = cleanName;
  req.body.role = cleanRole;
  req.body.location = cleanLoc;

  next();
};

/**
 * Validates Payroll generation payload
 */
const validatePayroll = (req, res, next) => {
  const { employee_id, month } = req.body;
  const errors = [];

  const rawDays = req.body.salary_days !== undefined
    ? req.body.salary_days
    : req.body.working_days !== undefined
    ? req.body.working_days
    : req.body.days_worked;

  if (!employee_id) errors.push('Employee is required');
  if (!month || month < 1 || month > 12) errors.push('Month must be between 1 and 12');
  if (rawDays === undefined || rawDays === null || isNaN(Number(rawDays)) || Number(rawDays) < 0) {
    errors.push('Salary Days must be a positive number');
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Payroll validation failed',
      errors
    });
  }

  // Normalize defaults
  const salaryDays = Number(rawDays);
  const totalDays = Number(req.body.total_days) || Math.max(30, salaryDays || 30);
  req.body.year = Number(req.body.year) || new Date().getFullYear();
  req.body.total_days = totalDays;
  req.body.salary_days = salaryDays;
  req.body.days_worked = Math.min(totalDays, salaryDays);
  req.body.working_days = salaryDays;
  if (!req.body.payment_method) req.body.payment_method = 'Bank Transfer';
  if (!req.body.payment_date) req.body.payment_date = new Date().toISOString().slice(0, 10);

  next();
};

module.exports = {
  validateEmployee,
  validatePayroll
};
