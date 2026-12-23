/**
 * @file initDb.js
 * @description Database initialization & seed script.
 * Executes DDL schema definitions in MySQL and seeds rich initial employee & payroll records.
 * Ensures consistent test data whether running against MySQL or the resilient in-memory store.
 */

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { initDatabasePool, ensureMySQLConnection, query, inMemoryStore, getDbStatus } = require('./database');
const logger = require('../utils/logger');
const { resolveProductHsnCode } = require('../services/billingCalculator');

const seedAdmin = {
  id: 1,
  username: 'admin',
  password_hash: bcrypt.hashSync('admin123', 10),
  name: 'Administrator',
  role: 'super_admin',
  is_active: 1,
  permissions: null
};

const seedCompany = {
  id: 1,
  company_name: 'Apex Global Technologies Ltd.',
  tagline: 'Enterprise Software & Cloud Innovations',
  address_line1: 'Tower 4, Cyber City Phase 2',
  address_line2: 'DLF Cyber Park, Sector 25',
  registered_address: 'Tower 4, Cyber City Phase 2, DLF Cyber Park, Sector 25, Gurugram, Haryana, 122002',
  corporate_address: '',
  city: 'Gurugram',
  state: 'Haryana',
  postal_code: '122002',
  country: 'India',
  email: 'payroll@apexglobal.tech',
  phone: '+91 124 458 9200',
  website: 'https://apexglobal.tech',
  pan_number: 'AAACA1234F',
  gst_number: '07AAAAA0000A1Z5',
  currency_symbol: '₹',
  currency_code: 'INR',
  authorized_signatory_name: 'Vikram Malhotra',
  authorized_signatory_title: 'Head of People & Payroll',
  logo_url: '',
  stamp_url: '',
  signature_url: '',
  bank_name: 'ICICI Bank',
  bank_account_no: '50200084920194',
  bank_ifsc_code: 'ICIC0001234',
  bank_branch: 'Cyber City DLF Phase 2, Gurugram',
  bank_account_holder: 'Apex Global Technologies Ltd.',
  bank_upi_id: 'apexglobal@icici',
  doc_number_prefix: 'AP',
  is_default: 1
};

const seedInvoices = [
  {
    id: 1,
    company_id: 1,
    doc_type: 'invoice',
    doc_number: 'INV-2026-0001',
    bill_type: 'gst',
    issue_date: '2026-10-15',
    due_date: '2026-10-30',
    status: 'paid',
    client_name: 'Rajesh Mehta',
    client_company: 'Nexus FinTech Solutions Pvt Ltd',
    client_email: 'accounts@nexusfintech.io',
    client_phone: '+91 98765 43210',
    client_address: 'Plot 12, Whitefield EPIP Industrial Zone',
    client_city: 'Bengaluru',
    client_state: 'Karnataka',
    client_pincode: '560066',
    client_gstin: '29AABCN8291M1Z8',
    company_name: 'Apex Global Technologies Ltd.',
    company_address: 'Tower 4, Cyber City Phase 2, DLF Cyber Park, Sector 25, Gurugram, Haryana, 122002',
    company_phone: '+91 124 458 9200',
    company_email: 'payroll@apexglobal.tech',
    company_gstin: '07AAAAA0000A1Z5',
    company_pan: 'AAACA1234F',
    company_logo: '',
    bank_name: 'ICICI Bank',
    bank_account_no: '50200084920194',
    bank_ifsc: 'ICIC0001234',
    bank_branch: 'Cyber City DLF Phase 2, Gurugram',
    bank_account_holder: 'Apex Global Technologies Ltd.',
    bank_upi_id: 'apexglobal@icici',
    items: [
      {
        id: 1,
        service_title: 'Website Development',
        description: 'Custom React & Node.js Customer Portal with Payment Gateway and Analytics Dashboard',
        sac_code: '998314',
        qty: 1,
        unit: 'Project',
        rate: 120000.00,
        amount: 120000.00
      },
      {
        id: 2,
        service_title: 'UI/UX Design & Prototyping',
        description: 'Figma interactive prototypes, design system, responsive mobile & desktop wireframes',
        sac_code: '998314',
        qty: 1,
        unit: 'Project',
        rate: 45000.00,
        amount: 45000.00
      }
    ],
    subtotal: 165000.00,
    discount_rate: 0.00,
    discount_amount: 0.00,
    tax_type: 'igst',
    gst_rate: 18.00,
    cgst_amount: 0.00,
    sgst_amount: 0.00,
    igst_amount: 29700.00,
    total_tax: 29700.00,
    grand_total: 194700.00,
    grand_total_in_words: 'One Lakh Ninety-Four Thousand Seven Hundred Rupees Only',
    currency_symbol: '₹',
    notes: 'Thank you for partnering with Apex Global Technologies. Invoice is marked as paid.',
    terms: '1. All payments are non-refundable after milestone acceptance.\n2. Standard SLA support applies for 90 days.',
    converted_from_id: null,
    created_at: '2026-10-15T10:00:00.000Z'
  },
  {
    id: 2,
    company_id: 1,
    doc_type: 'quotation',
    doc_number: 'QT-2026-0001',
    bill_type: 'non_gst',
    issue_date: '2026-11-01',
    due_date: '2026-11-30',
    status: 'sent',
    client_name: 'Anita Sharma',
    client_company: 'Zenith Healthtech Startup',
    client_email: 'anita@zenithhealth.app',
    client_phone: '+91 98123 45678',
    client_address: '7th Floor, Innovation Hub, Outer Ring Road',
    client_city: 'Hyderabad',
    client_state: 'Telangana',
    client_pincode: '500081',
    client_gstin: '',
    company_name: 'Apex Global Technologies Ltd.',
    company_address: 'Tower 4, Cyber City Phase 2, DLF Cyber Park, Sector 25, Gurugram, Haryana, 122002',
    company_phone: '+91 124 458 9200',
    company_email: 'payroll@apexglobal.tech',
    company_gstin: '',
    company_pan: 'AAACA1234F',
    company_logo: '',
    bank_name: 'ICICI Bank',
    bank_account_no: '50200084920194',
    bank_ifsc: 'ICIC0001234',
    bank_branch: 'Cyber City DLF Phase 2, Gurugram',
    bank_account_holder: 'Apex Global Technologies Ltd.',
    bank_upi_id: 'apexglobal@icici',
    items: [
      {
        id: 1,
        service_title: 'Mobile App Development',
        description: 'Cross-platform React Native iOS & Android Patient Booking & Teleconsultation App',
        sac_code: '',
        qty: 1,
        unit: 'Project',
        rate: 180000.00,
        amount: 180000.00
      },
      {
        id: 2,
        service_title: 'Search Engine Optimization (SEO)',
        description: 'Comprehensive technical SEO audit, Core Web Vitals optimization, and keyword targeting',
        sac_code: '',
        qty: 1,
        unit: 'Package',
        rate: 35000.00,
        amount: 35000.00
      }
    ],
    subtotal: 215000.00,
    discount_rate: 0.00,
    discount_amount: 15000.00,
    tax_type: 'none',
    gst_rate: 0.00,
    cgst_amount: 0.00,
    sgst_amount: 0.00,
    igst_amount: 0.00,
    total_tax: 0.00,
    grand_total: 200000.00,
    grand_total_in_words: 'Two Lakh Rupees Only',
    currency_symbol: '₹',
    notes: 'Quotation valid for 30 calendar days from the date of issue. Special inaugural discount applied.',
    terms: '1. 40% advance upon contract signing, 40% upon beta release, 20% on final store deployment.\n2. Includes 3 revision cycles for design and QA.',
    converted_from_id: null,
    created_at: '2026-11-01T11:30:00.000Z'
  },
  {
    id: 3,
    doc_type: 'invoice',
    doc_number: 'INV-2026-0002',
    bill_type: 'non_gst',
    issue_date: '2026-11-05',
    due_date: '2026-11-20',
    status: 'unpaid',
    client_name: 'Dr. Sandeep Patel',
    client_company: 'CarePlus Diagnostic Clinic',
    client_email: 'billing@careplusclinic.com',
    client_phone: '+91 99887 76655',
    client_address: 'Shop 14, Commercial Complex, Sector 15',
    client_city: 'Gurugram',
    client_state: 'Haryana',
    client_pincode: '122001',
    client_gstin: '',
    company_name: 'Apex Global Technologies Ltd.',
    company_address: 'Tower 4, Cyber City Phase 2, DLF Cyber Park, Sector 25, Gurugram, Haryana, 122002',
    company_phone: '+91 124 458 9200',
    company_email: 'payroll@apexglobal.tech',
    company_gstin: '',
    company_pan: 'AAACA1234F',
    company_logo: '',
    bank_name: 'ICICI Bank',
    bank_account_no: '50200084920194',
    bank_ifsc: 'ICIC0001234',
    bank_branch: 'Cyber City DLF Phase 2, Gurugram',
    bank_account_holder: 'Apex Global Technologies Ltd.',
    bank_upi_id: 'apexglobal@icici',
    items: [
      {
        id: 1,
        service_title: 'Custom Software Development',
        description: 'Cloud Clinic Appointment Scheduling and Patient Electronic Medical Records (EMR) system',
        sac_code: '',
        qty: 1,
        unit: 'Project',
        rate: 60000.00,
        amount: 60000.00
      }
    ],
    subtotal: 60000.00,
    discount_rate: 0.00,
    discount_amount: 0.00,
    tax_type: 'none',
    gst_rate: 0.00,
    cgst_amount: 0.00,
    sgst_amount: 0.00,
    igst_amount: 0.00,
    total_tax: 0.00,
    grand_total: 60000.00,
    grand_total_in_words: 'Sixty Thousand Rupees Only',
    currency_symbol: '₹',
    notes: 'Zero Tax Service Invoice.',
    terms: '1. Please transfer directly to the provided bank account or UPI ID.\n2. Quote invoice number in remarks.',
    converted_from_id: null,
    created_at: '2026-11-05T09:00:00.000Z'
  }
];

const seedEmployees = [
  {
    id: 1,
    employee_code: 'EMP-1001',
    employee_name: 'Aarav Sharma',
    first_name: 'Aarav',
    last_name: 'Sharma',
    email: 'aarav.sharma@apexglobal.tech',
    phone: '+91 98765 01001',
    department: 'Engineering',
    date_of_joining: '2021-03-01',
    role: 'Lead Software Architect',
    designation: 'Lead Software Architect',
    basic_salary: 85000.00,
    hra: 34000.00,
    conveyance_allowance: 5000.00
  },
  {
    id: 2,
    employee_code: 'EMP-1002',
    employee_name: 'Priya Nair',
    first_name: 'Priya',
    last_name: 'Nair',
    email: 'priya.nair@apexglobal.tech',
    phone: '+91 98765 01002',
    department: 'Product Design',
    date_of_joining: '2022-06-15',
    role: 'Senior Product Designer',
    designation: 'Senior Product Designer',
    basic_salary: 65000.00,
    hra: 26000.00,
    conveyance_allowance: 4000.00
  },
  {
    id: 3,
    employee_code: 'EMP-1003',
    employee_name: 'Rohan Verma',
    first_name: 'Rohan',
    last_name: 'Verma',
    email: 'rohan.verma@apexglobal.tech',
    phone: '+91 98765 01003',
    department: 'Human Resources',
    date_of_joining: '2020-01-10',
    role: 'Talent Acquisition Manager',
    designation: 'Talent Acquisition Manager',
    basic_salary: 75000.00,
    hra: 30000.00,
    conveyance_allowance: 4500.00
  },
  {
    id: 4,
    employee_code: 'EMP-1004',
    employee_name: 'Ananya Deshmukh',
    first_name: 'Ananya',
    last_name: 'Deshmukh',
    email: 'ananya.deshmukh@apexglobal.tech',
    phone: '+91 98765 01004',
    department: 'Finance',
    date_of_joining: '2023-04-01',
    role: 'Financial Analyst',
    designation: 'Financial Analyst',
    basic_salary: 50000.00,
    hra: 20000.00,
    conveyance_allowance: 3000.00
  },
  {
    id: 5,
    employee_code: 'EMP-1005',
    employee_name: 'Karthik Subramanian',
    first_name: 'Karthik',
    last_name: 'Subramanian',
    email: 'karthik.subramanian@apexglobal.tech',
    phone: '+91 98765 01005',
    department: 'Sales & Business',
    date_of_joining: '2022-10-01',
    role: 'Enterprise Sales Manager',
    designation: 'Enterprise Sales Manager',
    basic_salary: 70000.00,
    hra: 28000.00,
    conveyance_allowance: 4000.00
  }
];

const seedPayrolls = [
  {
    id: 1,
    slip_number: 'SLIP-202609-001',
    employee_id: 1,
    month: 9,
    year: 2026,
    payment_date: '2026-09-30',
    salary_days: 30,
    total_working_days: 30,
    days_worked: 30.0,
    paid_leaves: 0.0,
    unpaid_leaves: 0.0,
    basic_pay: 85000.00,
    hra_pay: 34000.00,
    conveyance_pay: 5000.00,
    rent_pay: 34000.00,
    medical_pay: 0.00,
    special_allowance_pay: 0.00,
    bonus: 0.00,
    overtime_pay: 0.00,
    gross_earnings: 124000.00,
    pf_deduction: 0.00,
    professional_tax_deduction: 0.00,
    tds_tax_deduction: 0.00,
    esi_deduction: 0.00,
    other_deductions: 0.00,
    total_deductions: 0.00,
    net_salary: 124000.00,
    net_salary_in_words: 'One Lakh Twenty-Four Thousand Rupees Only',
    payment_status: 'Paid',
    payment_method: 'Bank Transfer',
    is_locked: 1,
    remarks: 'September 2026 Regular Payroll'
  },
  {
    id: 2,
    slip_number: 'SLIP-202609-002',
    employee_id: 2,
    month: 9,
    year: 2026,
    payment_date: '2026-09-30',
    salary_days: 30,
    total_working_days: 30,
    days_worked: 30.0,
    paid_leaves: 0.0,
    unpaid_leaves: 0.0,
    basic_pay: 65000.00,
    hra_pay: 26000.00,
    conveyance_pay: 4000.00,
    rent_pay: 26000.00,
    medical_pay: 0.00,
    special_allowance_pay: 0.00,
    bonus: 0.00,
    overtime_pay: 0.00,
    gross_earnings: 95000.00,
    pf_deduction: 0.00,
    professional_tax_deduction: 0.00,
    tds_tax_deduction: 0.00,
    esi_deduction: 0.00,
    other_deductions: 0.00,
    total_deductions: 0.00,
    net_salary: 95000.00,
    net_salary_in_words: 'Ninety-Five Thousand Rupees Only',
    payment_status: 'Paid',
    payment_method: 'Bank Transfer',
    is_locked: 1,
    remarks: 'September 2026 Regular Payroll'
  }
];

let initPromise = null;
let invoicePaymentColsChecked = false;
let invoiceDocNumberIdxChecked = false;
let invoiceTenureColsChecked = false;
let invoiceRoundOffColChecked = false;
let vendorRecordTableChecked = false;
let companyAddressColsChecked = false;
let companyBrandingColsChecked = false;
let invoiceBrandingColsChecked = false;
let invoiceAdditionalChargesColsChecked = false;
let multiCompanyColsChecked = false;
let vehicleTablesChecked = false;
let companyNumberingIpoChecked = false;
let employeeOccasionColsChecked = false;
let userManagementColsChecked = false;
let employeeLocationColChecked = false;

function derivePrefixForMigration(name = '') {
  const clean = String(name || '').trim();
  if (/^applepro/i.test(clean)) return 'AP';
  if (/^easy\s*meet/i.test(clean)) return 'EM';
  if (/^the\s+sanjay\s+mart/i.test(clean) || /sanjay\s+mart/i.test(clean)) return 'TSM';
  if (/^ipo(\b|$)/i.test(clean)) return 'IPO';
  const words = clean.toUpperCase().replace(/[^A-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 1 && words[0].length <= 6) return words[0];
  const filtered = words.filter(w => !['THE', 'PVT', 'LTD', 'PRIVATE', 'LIMITED', 'LLP', 'INC', 'CO', 'COMPANY'].includes(w));
  const target = filtered.length > 0 ? filtered : words;
  if (target.length === 1) return target[0].slice(0, 3) || 'DOC';
  return target.map(w => w[0]).join('').slice(0, 4) || 'DOC';
}

/**
 * Ensures per-company document prefixes exist, ensures the IPO company profile exists,
 * and migrates invoices unique key to (company_id, doc_type, doc_number).
 */
async function ensureCompanyPrefixesAndIpo() {
  if (companyNumberingIpoChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const addedPrefix = await ensureTableColumns('company_profile', [
      ['doc_number_prefix', "VARCHAR(20) DEFAULT ''"]
    ]);
    if (addedPrefix > 0) {
      logger.info('[MySQL] Added doc_number_prefix column to company_profile.');
    }

    const existingCompanies = await query('SELECT id, company_name, doc_number_prefix, is_default FROM `company_profile` ORDER BY id ASC');
    for (const c of existingCompanies || []) {
      const currentPrefix = String(c.doc_number_prefix || '').trim();
      if (!currentPrefix) {
        const derived = Number(c.id) === 1 ? 'AP' : derivePrefixForMigration(c.company_name);
        await query('UPDATE `company_profile` SET `doc_number_prefix` = ? WHERE `id` = ?', [derived, c.id]);
      }
    }

    // Create the IPO company profile separately if it does not yet exist
    const ipoExisting = await query(
      "SELECT id FROM `company_profile` WHERE LOWER(TRIM(company_name)) = 'ipo' OR LOWER(TRIM(doc_number_prefix)) = 'ipo' LIMIT 1"
    );
    if (!ipoExisting || ipoExisting.length === 0) {
      await query(
        `INSERT INTO \`company_profile\` (
          company_name, tagline, address_line1, address_line2, registered_address, corporate_address,
          city, state, postal_code, country, email, phone, website, pan_number, gst_number,
          currency_symbol, currency_code, authorized_signatory_name, authorized_signatory_title,
          bank_account_holder, doc_number_prefix, is_default
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'IPO', '', '', '', '', '', '', '', '', 'India', '', '', '', '', '',
          '₹', 'INR', 'Authorized Signatory', 'Authorized Signatory',
          'IPO', 'IPO', 0
        ]
      );
      logger.info('[MySQL] Created separate "IPO" company profile with unique prefix "IPO".');
    }

    // Switch unique index on invoices from global (doc_type, doc_number) to per-company (company_id, doc_type, doc_number)
    const indexes = await query('SHOW INDEX FROM `invoices`');
    const indexNames = new Set((indexes || []).map(i => i.Key_name));
    if (indexNames.has('uniq_doc_type_number')) {
      try {
        await query('ALTER TABLE `invoices` DROP INDEX `uniq_doc_type_number`');
        logger.info('[MySQL] Dropped legacy global uniq_doc_type_number index on invoices.');
      } catch (dropErr) {
        logger.warn(`[MySQL] Note dropping uniq_doc_type_number: ${dropErr.message}`);
      }
    }
    const refreshedIndexes = await query('SHOW INDEX FROM `invoices`');
    const refreshedNames = new Set((refreshedIndexes || []).map(i => i.Key_name));
    if (!refreshedNames.has('uniq_company_doc_type_number')) {
      try {
        await query('ALTER TABLE `invoices` ADD UNIQUE KEY `uniq_company_doc_type_number` (`company_id`, `doc_type`, `doc_number`)');
        logger.info('[MySQL] Added per-company unique index uniq_company_doc_type_number (company_id, doc_type, doc_number).');
      } catch (idxErr) {
        logger.warn(`[MySQL] Note adding uniq_company_doc_type_number: ${idxErr.message}`);
      }
    }

    const prefixCol = await query('SHOW COLUMNS FROM `company_profile` LIKE "doc_number_prefix"');
    if (!prefixCol?.length) {
      throw new Error('doc_number_prefix verification failed.');
    }

    companyNumberingIpoChecked = true;
    logger.info('[MySQL] Verified per-company numbering prefixes and IPO company setup.');
  } catch (err) {
    companyNumberingIpoChecked = false;
    logger.warn(`[MySQL] ensureCompanyPrefixesAndIpo check failed: ${err.message}`);
  }
}

/**
 * Ensures vehicles and vehicle_images tables exist cleanly.
 */
async function ensureVehicleTables() {
  if (vehicleTablesChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    await query(`CREATE TABLE IF NOT EXISTS \`vehicles\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`vehicle_number\` VARCHAR(60) NOT NULL UNIQUE,
      \`vehicle_name\` VARCHAR(150) NOT NULL,
      \`vehicle_type\` VARCHAR(60) DEFAULT 'Car',
      \`brand\` VARCHAR(100) DEFAULT '',
      \`model\` VARCHAR(100) DEFAULT '',
      \`manufacture_year\` SMALLINT DEFAULT NULL,
      \`color\` VARCHAR(50) DEFAULT '',
      \`fuel_type\` VARCHAR(40) DEFAULT 'Diesel',
      \`status\` ENUM('Available', 'In Use', 'Under Service', 'Inactive') DEFAULT 'Available',
      \`company_id\` INT DEFAULT NULL,
      \`registration_number\` VARCHAR(60) DEFAULT '',
      \`registration_date\` VARCHAR(20) DEFAULT '',
      \`registration_valid_upto\` VARCHAR(20) DEFAULT '',
      \`owner_name\` VARCHAR(150) DEFAULT '',
      \`rto_location\` VARCHAR(150) DEFAULT '',
      \`chassis_number\` VARCHAR(100) DEFAULT '',
      \`engine_number\` VARCHAR(100) DEFAULT '',
      \`seating_capacity\` VARCHAR(20) DEFAULT '',
      \`assigned_driver\` VARCHAR(150) DEFAULT '',
      \`driver_phone\` VARCHAR(40) DEFAULT '',
      \`last_service_date\` VARCHAR(20) DEFAULT '',
      \`next_service_due_date\` VARCHAR(20) DEFAULT '',
      \`current_odometer\` VARCHAR(40) DEFAULT '',
      \`next_service_odometer\` VARCHAR(40) DEFAULT '',
      \`service_center\` VARCHAR(150) DEFAULT '',
      \`service_notes\` TEXT DEFAULT NULL,
      \`insurance_provider\` VARCHAR(150) DEFAULT '',
      \`insurance_policy_number\` VARCHAR(100) DEFAULT '',
      \`insurance_type\` VARCHAR(60) DEFAULT 'Comprehensive',
      \`insurance_start_date\` VARCHAR(20) DEFAULT '',
      \`insurance_expiry_date\` VARCHAR(20) DEFAULT '',
      \`insurance_premium\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
      \`insurance_notes\` TEXT DEFAULT NULL,
      \`reminder_days_before\` INT NOT NULL DEFAULT 30,
      \`notes\` TEXT DEFAULT NULL,
      \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_vehicle_status\` (\`status\`),
      INDEX \`idx_vehicle_service_due\` (\`next_service_due_date\`),
      INDEX \`idx_vehicle_ins_expiry\` (\`insurance_expiry_date\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    await query(`CREATE TABLE IF NOT EXISTS \`vehicle_images\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`vehicle_id\` INT NOT NULL,
      \`file_name\` VARCHAR(255) NOT NULL,
      \`mime_type\` VARCHAR(100) NOT NULL,
      \`file_size\` INT NOT NULL DEFAULT 0,
      \`is_primary\` TINYINT(1) NOT NULL DEFAULT 0,
      \`image_data\` LONGTEXT NOT NULL,
      \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_vi_vehicle_id\` (\`vehicle_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    const [vCheck, viCheck] = await Promise.all([
      query('SHOW TABLES LIKE "vehicles"'),
      query('SHOW TABLES LIKE "vehicle_images"')
    ]);
    if (!vCheck?.length || !viCheck?.length) {
      throw new Error('Vehicle tables verification failed.');
    }

    vehicleTablesChecked = true;
    logger.info('[MySQL] Verified vehicles and vehicle_images tables.');
  } catch (err) {
    vehicleTablesChecked = false;
    logger.warn(`[MySQL] ensureVehicleTables check failed: ${err.message}`);
  }
}

/**
 * Helper to ensure a list of [columnName, columnDef] pairs exist on a MySQL/TiDB table.
 * Adds each missing column sequentially without fragile cross-column AFTER clauses.
 */
async function ensureTableColumns(tableName, columnDefs) {
  const cols = await query(`SHOW COLUMNS FROM \`${tableName}\``);
  const existingNames = new Set((cols || []).map(c => c.Field));
  let addedCount = 0;

  for (const [colName, colDef] of columnDefs) {
    if (!existingNames.has(colName)) {
      await query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${colName}\` ${colDef}`);
      existingNames.add(colName);
      addedCount++;
    }
  }

  return addedCount;
}

/**
 * Ensures date_of_birth and wedding_anniversary columns exist on the employees table.
 */
async function ensureEmployeeOccasionColumns() {
  if (employeeOccasionColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    await ensureTableColumns('employees', [
      ['date_of_birth', 'DATE DEFAULT NULL'],
      ['wedding_anniversary', 'DATE DEFAULT NULL']
    ]);

    const [dobCol, annivCol] = await Promise.all([
      query('SHOW COLUMNS FROM `employees` LIKE "date_of_birth"'),
      query('SHOW COLUMNS FROM `employees` LIKE "wedding_anniversary"')
    ]);
    if (!dobCol?.length || !annivCol?.length) {
      throw new Error('Employee occasion columns verification failed.');
    }

    employeeOccasionColsChecked = true;
    logger.info('[MySQL] Verified date_of_birth and wedding_anniversary columns on employees table.');
  } catch (err) {
    employeeOccasionColsChecked = false;
    logger.warn(`[MySQL] ensureEmployeeOccasionColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures location column exists on the employees table.
 */
async function ensureEmployeeLocationColumn() {
  if (employeeLocationColChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    await ensureTableColumns('employees', [
      ['location', "VARCHAR(100) DEFAULT ''"]
    ]);

    const locCol = await query('SHOW COLUMNS FROM `employees` LIKE "location"');
    if (!locCol?.length) {
      throw new Error('Employee location column verification failed.');
    }

    employeeLocationColChecked = true;
    logger.info('[MySQL] Verified location column on employees table.');
  } catch (err) {
    employeeLocationColChecked = false;
    logger.warn(`[MySQL] ensureEmployeeLocationColumn check failed: ${err.message}`);
  }
}

/**
 * Ensures role, is_active, permissions, and created_at columns exist on admin_auth
 * and ensures a default Super Admin exists.
 */
async function ensureUserManagementColumns() {
  if (userManagementColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    await ensureTableColumns('admin_auth', [
      ['role', "VARCHAR(30) NOT NULL DEFAULT 'user'"],
      ['is_active', 'TINYINT(1) NOT NULL DEFAULT 1'],
      ['permissions', 'LONGTEXT DEFAULT NULL'],
      ['created_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP']
    ]);

    const [roleCol, activeCol, permsCol] = await Promise.all([
      query('SHOW COLUMNS FROM `admin_auth` LIKE "role"'),
      query('SHOW COLUMNS FROM `admin_auth` LIKE "is_active"'),
      query('SHOW COLUMNS FROM `admin_auth` LIKE "permissions"')
    ]);
    if (!roleCol?.length || !activeCol?.length || !permsCol?.length) {
      throw new Error('User management columns verification failed.');
    }

    // Ensure at least one Super Admin exists (promote existing 'admin' or first row)
    const supers = await query("SELECT id FROM `admin_auth` WHERE role = 'super_admin' LIMIT 1");
    if (!supers || supers.length === 0) {
      const adminRow = await query("SELECT id FROM `admin_auth` WHERE username = 'admin' LIMIT 1");
      if (adminRow && adminRow.length > 0) {
        await query("UPDATE `admin_auth` SET role = 'super_admin', is_active = 1 WHERE id = ?", [adminRow[0].id]);
      } else {
        const firstRow = await query('SELECT id FROM `admin_auth` ORDER BY id ASC LIMIT 1');
        if (firstRow && firstRow.length > 0) {
          await query("UPDATE `admin_auth` SET role = 'super_admin', is_active = 1 WHERE id = ?", [firstRow[0].id]);
        }
      }
    }

    userManagementColsChecked = true;
    logger.info('[MySQL] Verified user management columns and Super Admin setup on admin_auth.');
  } catch (err) {
    userManagementColsChecked = false;
    logger.warn(`[MySQL] ensureUserManagementColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures multi-company support columns exist across company_profile, invoices, and payrolls.
 */
async function ensureMultiCompanyColumns() {
  if (multiCompanyColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    // 1. company_profile.is_default
    const compAdded = await ensureTableColumns('company_profile', [
      ['is_default', 'TINYINT(1) NOT NULL DEFAULT 0']
    ]);
    if (compAdded > 0) {
      logger.info(`[MySQL] Added ${compAdded} multi-company column(s) to company_profile.`);
    }

    const existingCompanies = await query('SELECT id, company_name, is_default FROM `company_profile` ORDER BY id ASC');
    if (existingCompanies && existingCompanies.length > 0) {
      const hasDefault = existingCompanies.some(c => Number(c.is_default) === 1);
      if (!hasDefault) {
        await query('UPDATE `company_profile` SET `is_default` = 1 WHERE `id` = ?', [existingCompanies[0].id]);
      }
    }

    // 2. invoices multi-company linking & full address snapshots
    const invAdded = await ensureTableColumns('invoices', [
      ['company_id', 'INT DEFAULT NULL'],
      ['company_tagline', "VARCHAR(255) DEFAULT ''"],
      ['company_registered_address', 'TEXT DEFAULT NULL'],
      ['company_corporate_address', 'TEXT DEFAULT NULL']
    ]);
    if (invAdded > 0) {
      logger.info(`[MySQL] Added ${invAdded} multi-company column(s) to invoices.`);
    }

    const invIndexes = await query('SHOW INDEX FROM `invoices`');
    const invIndexNames = new Set((invIndexes || []).map(i => i.Key_name));
    if (!invIndexNames.has('idx_invoices_company_id')) {
      try {
        await query('ALTER TABLE `invoices` ADD INDEX `idx_invoices_company_id` (`company_id`)');
      } catch (idxErr) {
        logger.debug(`[MySQL] Note adding idx_invoices_company_id: ${idxErr.message}`);
      }
    }

    // 3. payrolls multi-company linking & company snapshot columns
    const payAdded = await ensureTableColumns('payrolls', [
      ['company_id', 'INT DEFAULT NULL'],
      ['company_name', "VARCHAR(255) DEFAULT ''"],
      ['company_address', 'TEXT DEFAULT NULL'],
      ['company_registered_address', 'TEXT DEFAULT NULL'],
      ['company_corporate_address', 'TEXT DEFAULT NULL'],
      ['company_phone', "VARCHAR(50) DEFAULT ''"],
      ['company_email', "VARCHAR(150) DEFAULT ''"],
      ['company_gstin', "VARCHAR(50) DEFAULT ''"],
      ['company_pan', "VARCHAR(50) DEFAULT ''"],
      ['company_logo', 'LONGTEXT DEFAULT NULL'],
      ['company_stamp', 'LONGTEXT DEFAULT NULL'],
      ['company_signature', 'LONGTEXT DEFAULT NULL'],
      ['currency_symbol', "VARCHAR(10) DEFAULT '₹'"]
    ]);
    if (payAdded > 0) {
      logger.info(`[MySQL] Added ${payAdded} multi-company column(s) to payrolls.`);
    }

    const payIndexes = await query('SHOW INDEX FROM `payrolls`');
    const payIndexNames = new Set((payIndexes || []).map(i => i.Key_name));
    if (!payIndexNames.has('idx_payrolls_company_id')) {
      try {
        await query('ALTER TABLE `payrolls` ADD INDEX `idx_payrolls_company_id` (`company_id`)');
      } catch (idxErr) {
        logger.debug(`[MySQL] Note adding idx_payrolls_company_id: ${idxErr.message}`);
      }
    }

    // 4. Backfill NULL company_id on pre-existing invoices and payrolls safely to default company
    if (existingCompanies && existingCompanies.length > 0) {
      const defComp = existingCompanies.find(c => Number(c.is_default) === 1) || existingCompanies[0];
      await query('UPDATE `invoices` SET `company_id` = ? WHERE `company_id` IS NULL', [defComp.id]);
      await query(
        `UPDATE \`invoices\` SET \`company_registered_address\` = \`company_address\`
         WHERE (\`company_registered_address\` IS NULL OR \`company_registered_address\` = '') AND \`company_address\` IS NOT NULL`
      );
      await query('UPDATE `payrolls` SET `company_id` = ? WHERE `company_id` IS NULL', [defComp.id]);
    }

    // 5. Verify critical columns actually exist before marking migration complete
    const [invVerify, payVerify, compVerify] = await Promise.all([
      query('SHOW COLUMNS FROM `invoices` LIKE "company_id"'),
      query('SHOW COLUMNS FROM `payrolls` LIKE "company_id"'),
      query('SHOW COLUMNS FROM `company_profile` LIKE "is_default"')
    ]);
    if (!invVerify?.length || !payVerify?.length || !compVerify?.length) {
      throw new Error('Post-migration column verification failed for multi-company columns.');
    }

    multiCompanyColsChecked = true;
    logger.info('[MySQL] Verified Multi-Company columns across company_profile, invoices, and payrolls.');
  } catch (err) {
    multiCompanyColsChecked = false;
    logger.warn(`[MySQL] ensureMultiCompanyColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures additional_charges and additional_charges_details columns exist on invoices table.
 */
async function ensureInvoiceAdditionalChargesColumns() {
  if (invoiceAdditionalChargesColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `invoices`');
    const colNames = new Set((cols || []).map(c => c.Field));
    const alterParts = [];
    if (!colNames.has('additional_charges')) {
      alterParts.push('ADD COLUMN `additional_charges` DECIMAL(12, 2) NOT NULL DEFAULT 0.00');
    }
    if (!colNames.has('additional_charges_details')) {
      alterParts.push('ADD COLUMN `additional_charges_details` LONGTEXT DEFAULT NULL');
    }
    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`invoices\` ${alterParts.join(', ')}`);
      logger.info(`[MySQL] Added additional_charges columns to invoices table (${alterParts.length} column(s)).`);
    }
    invoiceAdditionalChargesColsChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureInvoiceAdditionalChargesColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures stamp_url and signature_url columns exist on company_profile table.
 */
async function ensureCompanyBrandingColumns() {
  if (companyBrandingColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `company_profile`');
    const colNames = new Set((cols || []).map(c => c.Field));
    const alterParts = [];
    if (!colNames.has('stamp_url')) {
      alterParts.push('ADD COLUMN `stamp_url` LONGTEXT DEFAULT NULL');
    }
    if (!colNames.has('signature_url')) {
      alterParts.push('ADD COLUMN `signature_url` LONGTEXT DEFAULT NULL');
    }
    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`company_profile\` ${alterParts.join(', ')}`);
      logger.info(`[MySQL] Added stamp & signature columns to company_profile (${alterParts.length} column(s)).`);
    }
    companyBrandingColsChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureCompanyBrandingColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures company_stamp and company_signature columns exist on invoices table.
 */
async function ensureInvoiceBrandingColumns() {
  if (invoiceBrandingColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `invoices`');
    const colNames = new Set((cols || []).map(c => c.Field));
    const alterParts = [];
    if (!colNames.has('company_stamp')) {
      alterParts.push('ADD COLUMN `company_stamp` LONGTEXT DEFAULT NULL');
    }
    if (!colNames.has('company_signature')) {
      alterParts.push('ADD COLUMN `company_signature` LONGTEXT DEFAULT NULL');
    }
    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`invoices\` ${alterParts.join(', ')}`);
      logger.info(`[MySQL] Added stamp & signature columns to invoices (${alterParts.length} column(s)).`);
    }
    invoiceBrandingColsChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureInvoiceBrandingColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures registered_address and corporate_address columns exist on company_profile table.
 */
async function ensureCompanyAddressColumns() {
  if (companyAddressColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `company_profile`');
    const colNames = new Set((cols || []).map(c => c.Field));
    const alterParts = [];
    if (!colNames.has('registered_address')) {
      alterParts.push('ADD COLUMN `registered_address` TEXT DEFAULT NULL');
    }
    if (!colNames.has('corporate_address')) {
      alterParts.push('ADD COLUMN `corporate_address` TEXT DEFAULT NULL');
    }
    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`company_profile\` ${alterParts.join(', ')}`);
      // Backfill registered_address from existing address_line1 for existing row if blank
      await query(`UPDATE \`company_profile\` SET \`registered_address\` = TRIM(CONCAT_WS(', ', NULLIF(address_line1, ''), NULLIF(address_line2, ''), NULLIF(city, ''), NULLIF(state, ''), NULLIF(postal_code, ''))) WHERE \`registered_address\` IS NULL OR \`registered_address\` = ''`);
      logger.info(`[MySQL] Added dual address columns to company_profile (${alterParts.length} column(s)).`);
    }
    companyAddressColsChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureCompanyAddressColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures vendor_payment_records table exists (for databases where schema_initialized is already set).
 */
async function ensureVendorTables() {
  if (vendorRecordTableChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    await query(`CREATE TABLE IF NOT EXISTS \`vendor_payment_records\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`vendor_name\` VARCHAR(150) NOT NULL,
      \`vendor_company\` VARCHAR(150) DEFAULT '',
      \`mobile_number\` VARCHAR(50) NOT NULL,
      \`email\` VARCHAR(150) DEFAULT '',
      \`gst_number\` VARCHAR(50) DEFAULT '',
      \`address\` TEXT NOT NULL,
      \`bill_reference\` VARCHAR(100) DEFAULT '',
      \`product_name\` VARCHAR(255) NOT NULL,
      \`quantity\` DECIMAL(10, 2) NOT NULL DEFAULT 1.00,
      \`unit\` VARCHAR(40) DEFAULT 'Unit',
      \`unit_price\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
      \`product_price\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
      \`advance_paid_amount\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
      \`outstanding_balance\` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
      \`transaction_date\` VARCHAR(20) DEFAULT '',
      \`payment_date\` VARCHAR(20) DEFAULT '',
      \`due_date\` VARCHAR(20) DEFAULT '',
      \`payment_mode\` VARCHAR(50) DEFAULT 'Bank Transfer',
      \`payment_reference\` VARCHAR(120) DEFAULT '',
      \`payment_status\` VARCHAR(30) DEFAULT 'Pending',
      \`payment_history\` LONGTEXT DEFAULT NULL,
      \`notes\` TEXT DEFAULT NULL,
      \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_vpr_vendor\` (\`vendor_name\`),
      INDEX \`idx_vpr_tx_date\` (\`transaction_date\`),
      INDEX \`idx_vpr_status\` (\`payment_status\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Ensure enhanced columns exist on pre-existing vendor_payment_records tables
    const cols = await query('SHOW COLUMNS FROM `vendor_payment_records`');
    const colNames = new Set((cols || []).map(c => c.Field));

    const requiredColumns = [
      ['vendor_company', "VARCHAR(150) DEFAULT ''"],
      ['email', "VARCHAR(150) DEFAULT ''"],
      ['gst_number', "VARCHAR(50) DEFAULT ''"],
      ['bill_reference', "VARCHAR(100) DEFAULT ''"],
      ['quantity', 'DECIMAL(10, 2) NOT NULL DEFAULT 1.00'],
      ['unit', "VARCHAR(40) DEFAULT 'Unit'"],
      ['unit_price', 'DECIMAL(12, 2) NOT NULL DEFAULT 0.00'],
      ['gst_enabled', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['gst_percentage', 'DECIMAL(6, 2) NOT NULL DEFAULT 0.00'],
      ['gst_amount', 'DECIMAL(12, 2) NOT NULL DEFAULT 0.00'],
      ['final_total', 'DECIMAL(12, 2) NOT NULL DEFAULT 0.00'],
      ['transaction_date', "VARCHAR(20) DEFAULT ''"],
      ['payment_date', "VARCHAR(20) DEFAULT ''"],
      ['due_date', "VARCHAR(20) DEFAULT ''"],
      ['payment_mode', "VARCHAR(50) DEFAULT 'Bank Transfer'"],
      ['payment_reference', "VARCHAR(120) DEFAULT ''"],
      ['payment_status', "VARCHAR(30) DEFAULT 'Pending'"],
      ['payment_history', 'LONGTEXT DEFAULT NULL'],
      ['notes', 'TEXT DEFAULT NULL']
    ];

    const alterParts = [];
    for (const [col, def] of requiredColumns) {
      if (!colNames.has(col)) {
        alterParts.push(`ADD COLUMN \`${col}\` ${def}`);
      }
    }

    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`vendor_payment_records\` ${alterParts.join(', ')}`);
      logger.info(`[MySQL] Added ${alterParts.length} enhanced column(s) to vendor_payment_records table.`);
    }

    // Ensure helpful indexes exist on pre-existing tables
    const indexes = await query('SHOW INDEX FROM `vendor_payment_records`');
    const indexNames = new Set((indexes || []).map(i => i.Key_name));
    if (!indexNames.has('idx_vpr_tx_date')) {
      try {
        await query('ALTER TABLE `vendor_payment_records` ADD INDEX `idx_vpr_tx_date` (`transaction_date`)');
      } catch (idxErr) {
        logger.debug(`[MySQL] Note adding idx_vpr_tx_date: ${idxErr.message}`);
      }
    }
    if (!indexNames.has('idx_vpr_status')) {
      try {
        await query('ALTER TABLE `vendor_payment_records` ADD INDEX `idx_vpr_status` (`payment_status`)');
      } catch (idxErr) {
        logger.debug(`[MySQL] Note adding idx_vpr_status: ${idxErr.message}`);
      }
    }

    vendorRecordTableChecked = true;
    logger.info('[MySQL] Verified enhanced vendor_payment_records table.');

    // 9. Persistent Vendor Uploaded Bills Table
    await query(`CREATE TABLE IF NOT EXISTS \`vendor_bills\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`vendor_record_id\` INT NOT NULL,
      \`file_name\` VARCHAR(255) NOT NULL,
      \`mime_type\` VARCHAR(100) NOT NULL,
      \`file_size\` INT NOT NULL DEFAULT 0,
      \`bill_date\` VARCHAR(20) NOT NULL DEFAULT '',
      \`bill_reference\` VARCHAR(120) NOT NULL DEFAULT '',
      \`notes\` TEXT DEFAULT NULL,
      \`file_data\` LONGBLOB NOT NULL,
      \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_vb_vendor_record\` (\`vendor_record_id\`),
      INDEX \`idx_vb_bill_date\` (\`bill_date\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    logger.info('[MySQL] Verified vendor_bills table.');
  } catch (err) {
    logger.warn(`[MySQL] ensureVendorTables check failed: ${err.message}`);
  }
}

/**
 * Ensures Razorpay payment tracking columns exist on the invoices table.
 * Prevents crashes when schema_initialized was set before payment columns were added.
 */
async function ensureInvoicePaymentColumns() {
  if (invoicePaymentColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `invoices`');
    const colNames = new Set((cols || []).map(c => c.Field));

    const alterParts = [];
    if (!colNames.has('payment_id')) {
      alterParts.push('ADD COLUMN `payment_id` VARCHAR(100) DEFAULT NULL');
    }
    if (!colNames.has('order_id')) {
      alterParts.push('ADD COLUMN `order_id` VARCHAR(100) DEFAULT NULL');
    }
    if (!colNames.has('payment_link_id')) {
      alterParts.push('ADD COLUMN `payment_link_id` VARCHAR(100) DEFAULT NULL');
    }
    if (!colNames.has('payment_method')) {
      alterParts.push('ADD COLUMN `payment_method` VARCHAR(100) DEFAULT NULL');
    }

    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`invoices\` ${alterParts.join(', ')}`);
      logger.info(`[MySQL] Added payment tracking columns to invoices table: ${alterParts.length} column(s).`);
    }

    // Ensure non-empty duplicate protection and lookup indexes
    const indexes = await query('SHOW INDEX FROM `invoices`');
    const indexNames = new Set((indexes || []).map(i => i.Key_name));

    if (!indexNames.has('uniq_payment_id')) {
      try {
        await query('UPDATE `invoices` SET `payment_id` = NULL WHERE `payment_id` = ""');
        await query('ALTER TABLE `invoices` ADD UNIQUE KEY `uniq_payment_id` (`payment_id`)');
        logger.info('[MySQL] Added unique index uniq_payment_id on invoices table.');
      } catch (idxErr) {
        logger.warn(`[MySQL] Note adding uniq_payment_id index: ${idxErr.message}`);
      }
    }

    if (!indexNames.has('idx_order_id')) {
      try {
        await query('ALTER TABLE `invoices` ADD INDEX `idx_order_id` (`order_id`)');
      } catch (idxErr) {
        logger.debug(`[MySQL] Note adding idx_order_id index: ${idxErr.message}`);
      }
    }

    if (!indexNames.has('uniq_payment_link_id')) {
      try {
        await query('UPDATE `invoices` SET `payment_link_id` = NULL WHERE `payment_link_id` = ""');
        await query('ALTER TABLE `invoices` ADD UNIQUE KEY `uniq_payment_link_id` (`payment_link_id`)');
        logger.info('[MySQL] Added unique index uniq_payment_link_id on invoices table.');
      } catch (idxErr) {
        logger.warn(`[MySQL] Note adding uniq_payment_link_id index: ${idxErr.message}`);
      }
    }

    invoicePaymentColsChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureInvoicePaymentColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures invoices table uses composite unique index (doc_type, doc_number)
 * so Invoices and Quotations maintain independent AP/YYYY-YYYY/001 sequences.
 */
async function ensureInvoiceDocNumberIndex() {
  if (invoiceDocNumberIdxChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const indexes = await query('SHOW INDEX FROM `invoices`');
    const indexesByKey = new Map();
    for (const row of indexes || []) {
      if (!indexesByKey.has(row.Key_name)) indexesByKey.set(row.Key_name, []);
      indexesByKey.get(row.Key_name).push(row);
    }
    for (const [keyName, rows] of indexesByKey.entries()) {
      if (
        keyName !== 'PRIMARY' &&
        Number(rows[0].Non_unique) === 0 &&
        rows.length === 1 &&
        rows[0].Column_name === 'doc_number'
      ) {
        try {
          await query(`ALTER TABLE \`invoices\` DROP INDEX \`${keyName}\``);
          logger.info(`[MySQL] Dropped standalone unique index ${keyName} on invoices.doc_number.`);
        } catch (dropErr) {
          logger.warn(`[MySQL] Note dropping index ${keyName}: ${dropErr.message}`);
        }
      }
    }
    if (!indexesByKey.has('uniq_doc_type_number')) {
      try {
        await query('ALTER TABLE `invoices` ADD UNIQUE KEY `uniq_doc_type_number` (`doc_type`, `doc_number`)');
        logger.info('[MySQL] Added composite unique index uniq_doc_type_number (doc_type, doc_number).');
      } catch (uniqErr) {
        logger.warn(`[MySQL] Note adding uniq_doc_type_number index: ${uniqErr.message}`);
      }
    }

    invoiceDocNumberIdxChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureInvoiceDocNumberIndex check failed: ${err.message}`);
  }
}

/**
 * Ensures tenure_type and tenure_details columns exist on the invoices table.
 */
async function ensureInvoiceTenureColumns() {
  if (invoiceTenureColsChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `invoices`');
    const colNames = new Set((cols || []).map(c => c.Field));
    const alterParts = [];
    if (!colNames.has('tenure_type')) {
      alterParts.push("ADD COLUMN `tenure_type` VARCHAR(20) DEFAULT ''");
    }
    if (!colNames.has('tenure_details')) {
      alterParts.push('ADD COLUMN `tenure_details` LONGTEXT DEFAULT NULL');
    }
    if (alterParts.length > 0) {
      await query(`ALTER TABLE \`invoices\` ${alterParts.join(', ')}`);
      logger.info(`[MySQL] Added tenure columns to invoices table (${alterParts.length} column(s)).`);
    }
    invoiceTenureColsChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureInvoiceTenureColumns check failed: ${err.message}`);
  }
}

/**
 * Ensures round_off column exists on the invoices table.
 */
async function ensureInvoiceRoundOffColumn() {
  if (invoiceRoundOffColChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const cols = await query('SHOW COLUMNS FROM `invoices`');
    const colNames = new Set((cols || []).map(c => c.Field));
    if (!colNames.has('round_off')) {
      await query('ALTER TABLE `invoices` ADD COLUMN `round_off` DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER `total_tax`');
      logger.info('[MySQL] Added round_off column to invoices table.');
    }
    invoiceRoundOffColChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureInvoiceRoundOffColumn check failed: ${err.message}`);
  }
}

let productHsnBackfillChecked = false;

/**
 * Ensures all existing product items in invoices and quotations have standard HSN codes
 * (4820 for Diaries, 4910 for Calendars, 4820, 4910 for combined items) without modifying totals.
 */
async function ensureProductHsnBackfill() {
  if (productHsnBackfillChecked) return;
  const dbStatus = require('./database').getDbStatus();
  if (!dbStatus.isMySQL) return;

  try {
    const rows = await query('SELECT id, items FROM `invoices`');
    let updatedCount = 0;

    for (const row of rows || []) {
      let items = [];
      try {
        items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []);
      } catch {
        continue;
      }
      if (!Array.isArray(items) || items.length === 0) continue;

      let changed = false;
      const nextItems = items.map((it) => {
        if (String(it?.item_type || '').trim().toLowerCase() !== 'product') {
          return it;
        }
        const resolvedHsn = resolveProductHsnCode(it);
        const existingSac = it?.sac_code !== undefined && it?.sac_code !== null ? String(it.sac_code).trim() : '';
        if (resolvedHsn !== existingSac) {
          changed = true;
          return { ...it, sac_code: resolvedHsn };
        }
        return it;
      });

      if (changed) {
        await query('UPDATE `invoices` SET `items` = ? WHERE `id` = ?', [JSON.stringify(nextItems), row.id]);
        updatedCount++;
      }
    }

    if (updatedCount > 0) {
      logger.info(`[MySQL] Backfilled product HSN codes across ${updatedCount} document(s).`);
    }
    productHsnBackfillChecked = true;
  } catch (err) {
    logger.warn(`[MySQL] ensureProductHsnBackfill check failed: ${err.message}`);
  }
}

let inMemorySeeded = false;
let mysqlInitialized = false;

async function waitForDatabaseReady() {
  if (initPromise) {
    await initPromise;
  } else {
    await initializeDatabase();
  }

  if (!getDbStatus().isMySQL) {
    const reconnected = await ensureMySQLConnection();
    if (reconnected && !mysqlInitialized) {
      initPromise = _runInitializeDatabase();
      await initPromise;
    }
  }
}

function initializeDatabase() {
  if (initPromise) return initPromise;
  initPromise = _runInitializeDatabase().then((res) => {
    if (!getDbStatus().isMySQL) {
      initPromise = null;
    }
    return res;
  });
  return initPromise;
}

async function _runInitializeDatabase() {
  const isConnected = await initDatabasePool();

  // Populate In-Memory Store once for fallback availability
  if (!inMemorySeeded) {
    inMemoryStore.company_profile = [seedCompany];
    inMemoryStore.employees = JSON.parse(JSON.stringify(seedEmployees));
    inMemoryStore.payrolls = JSON.parse(JSON.stringify(seedPayrolls));
    inMemoryStore.admin_auth = [JSON.parse(JSON.stringify(seedAdmin))];
    inMemoryStore.invoices = [];
    inMemoryStore.vendor_payment_records = [];
    inMemoryStore.vendor_bills = [];
    inMemoryStore.vehicles = [];
    inMemoryStore.vehicle_images = [];
    inMemorySeeded = true;
  }

  if (!isConnected) {
    logger.warn('[Init] Live MySQL unavailable right now; using In-Memory Fallback Store until MySQL reconnects.');
    return false;
  }

  // If MySQL is connected, execute DDL schema file or perform fast verification
  try {
    const sessionService = require('../services/sessionService');

    // Ensure system_meta table exists
    await query(`CREATE TABLE IF NOT EXISTS \`system_meta\` (
      \`meta_key\` VARCHAR(100) NOT NULL PRIMARY KEY,
      \`meta_value\` VARCHAR(255) NOT NULL,
      \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);

    // Load all metadata flags in ONE query instead of 16 sequential round-trips
    const metaKeySet = new Set();
    try {
      const metaRows = await query('SELECT meta_key FROM `system_meta`');
      for (const r of metaRows || []) {
        if (r?.meta_key) metaKeySet.add(r.meta_key);
      }
    } catch {
      // Fallback safely to empty set
    }

    const isMetaSet = async (key) => metaKeySet.has(key);

    const setMeta = async (key, val = 'true') => {
      try {
        await query('INSERT INTO `system_meta` (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = ?', [key, val, val]);
        metaKeySet.add(key);
      } catch (e) {
        logger.debug(`[Init] setMeta error: ${e.message}`);
      }
    };

    // Fast Startup Optimization:
    // If schema was already initialized on a previous boot, skip slow DDL queries!
    const isSchemaReady = await isMetaSet('schema_initialized');
    if (isSchemaReady) {
      await sessionService.ensureSessionTable();
      if (!(await isMetaSet('invoice_payment_cols_v1'))) {
        await ensureInvoicePaymentColumns();
        if (invoicePaymentColsChecked) {
          await setMeta('invoice_payment_cols_v1', 'true');
        }
      } else {
        invoicePaymentColsChecked = true;
      }
      if (!(await isMetaSet('invoice_doc_type_number_idx_v1'))) {
        await ensureInvoiceDocNumberIndex();
        if (invoiceDocNumberIdxChecked) {
          await setMeta('invoice_doc_type_number_idx_v1', 'true');
        }
      } else {
        invoiceDocNumberIdxChecked = true;
      }
      if (!(await isMetaSet('invoice_tenure_cols_v1'))) {
        await ensureInvoiceTenureColumns();
        if (invoiceTenureColsChecked) {
          await setMeta('invoice_tenure_cols_v1', 'true');
        }
      } else {
        invoiceTenureColsChecked = true;
      }
      if (!(await isMetaSet('invoice_round_off_col_v1'))) {
        await ensureInvoiceRoundOffColumn();
        if (invoiceRoundOffColChecked) {
          await setMeta('invoice_round_off_col_v1', 'true');
        }
      } else {
        invoiceRoundOffColChecked = true;
      }
      if (!(await isMetaSet('vendor_record_table_v1')) || !(await isMetaSet('vendor_record_enhanced_v1')) || !(await isMetaSet('vendor_bills_table_v1')) || !(await isMetaSet('vendor_gst_cols_v1'))) {
        vendorRecordTableChecked = false;
        await ensureVendorTables();
        if (vendorRecordTableChecked) {
          await setMeta('vendor_record_table_v1', 'true');
          await setMeta('vendor_record_enhanced_v1', 'true');
          await setMeta('vendor_bills_table_v1', 'true');
          await setMeta('vendor_gst_cols_v1', 'true');
        }
      } else {
        vendorRecordTableChecked = true;
      }
      if (!(await isMetaSet('company_address_cols_v1'))) {
        await ensureCompanyAddressColumns();
        if (companyAddressColsChecked) {
          await setMeta('company_address_cols_v1', 'true');
        }
      } else {
        companyAddressColsChecked = true;
      }
      if (!(await isMetaSet('company_branding_cols_v1'))) {
        await ensureCompanyBrandingColumns();
        if (companyBrandingColsChecked) {
          await setMeta('company_branding_cols_v1', 'true');
        }
      } else {
        companyBrandingColsChecked = true;
      }
      if (!(await isMetaSet('invoice_branding_cols_v1'))) {
        await ensureInvoiceBrandingColumns();
        if (invoiceBrandingColsChecked) {
          await setMeta('invoice_branding_cols_v1', 'true');
        }
      } else {
        invoiceBrandingColsChecked = true;
      }
      if (!(await isMetaSet('invoice_payment_link_col_v1'))) {
        invoicePaymentColsChecked = false;
        await ensureInvoicePaymentColumns();
        if (invoicePaymentColsChecked) {
          await setMeta('invoice_payment_link_col_v1', 'true');
        }
      }
      if (!(await isMetaSet('invoice_additional_charges_cols_v1'))) {
        await ensureInvoiceAdditionalChargesColumns();
        if (invoiceAdditionalChargesColsChecked) {
          await setMeta('invoice_additional_charges_cols_v1', 'true');
        }
      } else {
        invoiceAdditionalChargesColsChecked = true;
      }
      if (!(await isMetaSet('multi_company_module_v1'))) {
        await ensureMultiCompanyColumns();
        if (multiCompanyColsChecked) {
          await setMeta('multi_company_module_v1', 'true');
        }
      } else {
        multiCompanyColsChecked = true;
      }
      if (!(await isMetaSet('vehicle_module_v1'))) {
        await ensureVehicleTables();
        if (vehicleTablesChecked) {
          await setMeta('vehicle_module_v1', 'true');
        }
      } else {
        vehicleTablesChecked = true;
      }
      if (!(await isMetaSet('company_numbering_ipo_v1'))) {
        await ensureCompanyPrefixesAndIpo();
        if (companyNumberingIpoChecked) {
          await setMeta('company_numbering_ipo_v1', 'true');
        }
      } else {
        companyNumberingIpoChecked = true;
      }
      if (!(await isMetaSet('employee_occasion_cols_v1'))) {
        await ensureEmployeeOccasionColumns();
        if (employeeOccasionColsChecked) {
          await setMeta('employee_occasion_cols_v1', 'true');
        }
      } else {
        employeeOccasionColsChecked = true;
      }
      if (!(await isMetaSet('user_management_v1'))) {
        await ensureUserManagementColumns();
        if (userManagementColsChecked) {
          await setMeta('user_management_v1', 'true');
        }
      } else {
        userManagementColsChecked = true;
      }
      if (!(await isMetaSet('employee_location_col_v1'))) {
        await ensureEmployeeLocationColumn();
        if (employeeLocationColChecked) {
          await setMeta('employee_location_col_v1', 'true');
        }
      } else {
        employeeLocationColChecked = true;
      }
      if (!(await isMetaSet('product_hsn_backfill_v1'))) {
        await ensureProductHsnBackfill();
        if (productHsnBackfillChecked) {
          await setMeta('product_hsn_backfill_v1', 'true');
        }
      } else {
        productHsnBackfillChecked = true;
      }
      logger.info('[MySQL] Schema already initialized. Instant startup completed.');
      mysqlInitialized = true;
      return true;
    }

    const schemaSqlPath = path.join(__dirname, 'schema.sql');
    const sqlContent = fs.readFileSync(schemaSqlPath, 'utf8');

    // Split SQL queries on semicolons outside of quotes
    const statements = sqlContent
      .split(/;\s*$/m)
      .map(s => s.trim())
      .filter(s => s.length > 0);

    for (const statement of statements) {
      await query(statement);
    }
    logger.info('[MySQL] Schema verification and tables creation completed.');
    await sessionService.ensureSessionTable();
    await setMeta('schema_initialized', 'true');

    // Check if company_profile has records
    const companies = await query('SELECT id FROM `company_profile` LIMIT 1');
    if (!companies || companies.length === 0) {
      await query(
        `INSERT INTO \`company_profile\` (
          id, company_name, tagline, address_line1, address_line2, city, state, postal_code,
          country, email, phone, website, pan_number, gst_number, currency_symbol, currency_code,
          authorized_signatory_name, authorized_signatory_title
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          seedCompany.id, seedCompany.company_name, seedCompany.tagline, seedCompany.address_line1,
          seedCompany.address_line2, seedCompany.city, seedCompany.state, seedCompany.postal_code,
          seedCompany.country, seedCompany.email, seedCompany.phone, seedCompany.website,
          seedCompany.pan_number, seedCompany.gst_number, seedCompany.currency_symbol, seedCompany.currency_code,
          seedCompany.authorized_signatory_name, seedCompany.authorized_signatory_title
        ]
      );
      logger.info('[MySQL] Seeded default Company Profile.');
    }

    // Check if employees table has records and has not been seeded before
    const employeesSeeded = await isMetaSet('demo_employees_seeded');
    if (!employeesSeeded) {
      const employees = await query('SELECT id FROM `employees` LIMIT 1');
      if (!employees || employees.length === 0) {
        for (const emp of seedEmployees) {
          await query(
            `INSERT INTO \`employees\` (
              id, employee_code, first_name, last_name, email, phone, date_of_birth, gender,
              designation, department, date_of_joining, employment_type, status, pan_number,
              pf_uan, bank_name, bank_account_no, bank_ifsc_code, basic_salary, hra,
              conveyance_allowance, medical_allowance, special_allowance, pf_employee, pf_employer, professional_tax
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              emp.id, emp.employee_code, emp.first_name, emp.last_name, emp.email, emp.phone || '',
              emp.date_of_birth || null, emp.gender || 'Male', emp.designation, emp.department, emp.date_of_joining,
              emp.employment_type || 'Full-Time', emp.status || 'Active', emp.pan_number || '', emp.pf_uan || '', emp.bank_name || '',
              emp.bank_account_no || '', emp.bank_ifsc_code || '', emp.basic_salary || 0, emp.hra || 0, emp.conveyance_allowance || 0,
              emp.medical_allowance || 0, emp.special_allowance || 0, emp.pf_employee || 0, emp.pf_employer || 0, emp.professional_tax || 0
            ]
          );
        }
        logger.info(`[MySQL] Seeded ${seedEmployees.length} initial Employee records.`);
      }
      await setMeta('demo_employees_seeded', 'true');
    }

    // Check if payrolls table has records and has not been seeded before
    const payrollsSeeded = await isMetaSet('demo_payrolls_seeded');
    if (!payrollsSeeded) {
      const payrolls = await query('SELECT id FROM `payrolls` LIMIT 1');
      if (!payrolls || payrolls.length === 0) {
        const p = seedPayrolls[0];
        await query(
          `INSERT INTO \`payrolls\` (
            id, slip_number, employee_id, month, year, payment_date, total_working_days, days_worked,
            paid_leaves, unpaid_leaves, basic_pay, hra_pay, conveyance_pay, medical_pay,
            special_allowance_pay, bonus, overtime_pay, gross_earnings, pf_deduction,
            professional_tax_deduction, tds_tax_deduction, esi_deduction, other_deductions,
            total_deductions, net_salary, net_salary_in_words, payment_status, payment_method, remarks
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id, p.slip_number, p.employee_id, p.month, p.year, p.payment_date, p.total_working_days,
            p.days_worked, p.paid_leaves, p.unpaid_leaves, p.basic_pay, p.hra_pay, p.conveyance_pay,
            p.medical_pay, p.special_allowance_pay, p.bonus, p.overtime_pay, p.gross_earnings,
            p.pf_deduction, p.professional_tax_deduction, p.tds_tax_deduction, p.esi_deduction,
            p.other_deductions, p.total_deductions, p.net_salary, p.net_salary_in_words,
            p.payment_status, p.payment_method, p.remarks
          ]
        );
        logger.info('[MySQL] Seeded sample Payroll slip.');
      }
      await setMeta('demo_payrolls_seeded', 'true');
    }

    // Check if admin_auth table has records
    const admins = await query('SELECT id FROM `admin_auth` LIMIT 1');
    if (!admins || admins.length === 0) {
      await query(
        `INSERT INTO \`admin_auth\` (id, username, password_hash, name, role, is_active) VALUES (?, ?, ?, ?, 'super_admin', 1)`,
        [seedAdmin.id, seedAdmin.username, seedAdmin.password_hash, seedAdmin.name]
      );
      logger.info('[MySQL] Seeded default Super Admin user (admin / admin123).');
    }

    // Ensure bank columns exist on company_profile
    try {
      const cols = await query('SHOW COLUMNS FROM `company_profile` LIKE "bank_name"');
      if (!cols || cols.length === 0) {
        await query(`ALTER TABLE \`company_profile\`
          ADD COLUMN \`bank_name\` VARCHAR(100) DEFAULT '',
          ADD COLUMN \`bank_account_no\` VARCHAR(50) DEFAULT '',
          ADD COLUMN \`bank_ifsc_code\` VARCHAR(50) DEFAULT '',
          ADD COLUMN \`bank_branch\` VARCHAR(100) DEFAULT '',
          ADD COLUMN \`bank_account_holder\` VARCHAR(150) DEFAULT '',
          ADD COLUMN \`bank_upi_id\` VARCHAR(100) DEFAULT ''
        `);
        logger.info('[MySQL] Added bank account columns to company_profile table.');
        
        // Update company profile with default seed bank details
        await query(`UPDATE \`company_profile\` SET
          bank_name = ?, bank_account_no = ?, bank_ifsc_code = ?, bank_branch = ?,
          bank_account_holder = ?, bank_upi_id = ?
          WHERE id = 1`,
          [seedCompany.bank_name, seedCompany.bank_account_no, seedCompany.bank_ifsc_code,
           seedCompany.bank_branch, seedCompany.bank_account_holder, seedCompany.bank_upi_id]
        );
      }
    } catch (colErr) {
      logger.warn(`[MySQL] Note on company_profile columns check: ${colErr.message}`);
    }

    // Check if invoices table has already been seeded before
    const invoicesSeeded = await isMetaSet('demo_invoices_seeded');
    if (!invoicesSeeded) {
      const invoices = await query('SELECT id FROM `invoices` LIMIT 1');
      if (!invoices || invoices.length === 0) {
        for (const inv of seedInvoices) {
          await query(
            `INSERT INTO \`invoices\` (
              id, doc_type, doc_number, bill_type, issue_date, due_date, status,
              client_name, client_company, client_email, client_phone, client_address, client_city, client_state, client_pincode, client_gstin,
              company_name, company_address, company_phone, company_email, company_gstin, company_pan, company_logo,
              bank_name, bank_account_no, bank_ifsc, bank_branch, bank_account_holder, bank_upi_id,
              items, subtotal, discount_rate, discount_amount, tax_type, gst_rate,
              cgst_amount, sgst_amount, igst_amount, total_tax, grand_total, grand_total_in_words,
              currency_symbol, notes, terms, converted_from_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              inv.id, inv.doc_type, inv.doc_number, inv.bill_type, inv.issue_date, inv.due_date, inv.status,
              inv.client_name, inv.client_company, inv.client_email, inv.client_phone, inv.client_address, inv.client_city, inv.client_state, inv.client_pincode, inv.client_gstin,
              inv.company_name, inv.company_address, inv.company_phone, inv.company_email, inv.company_gstin, inv.company_pan, inv.company_logo,
              inv.bank_name, inv.bank_account_no, inv.bank_ifsc, inv.bank_branch, inv.bank_account_holder, inv.bank_upi_id,
              JSON.stringify(inv.items), inv.subtotal, inv.discount_rate, inv.discount_amount, inv.tax_type, inv.gst_rate,
              inv.cgst_amount, inv.sgst_amount, inv.igst_amount, inv.total_tax, inv.grand_total, inv.grand_total_in_words,
              inv.currency_symbol, inv.notes, inv.terms, inv.converted_from_id
            ]
          );
        }
        logger.info(`[MySQL] Seeded ${seedInvoices.length} sample IT Invoices and Quotations.`);
      }
      await setMeta('demo_invoices_seeded', 'true');
    }

    await setMeta('schema_initialized', 'true');
    await ensureInvoicePaymentColumns();
    if (invoicePaymentColsChecked) {
      await setMeta('invoice_payment_cols_v1', 'true');
    }
    await ensureVendorTables();
    if (vendorRecordTableChecked) {
      await setMeta('vendor_record_table_v1', 'true');
    }
    await ensureCompanyAddressColumns();
    if (companyAddressColsChecked) {
      await setMeta('company_address_cols_v1', 'true');
    }
    await ensureCompanyBrandingColumns();
    if (companyBrandingColsChecked) {
      await setMeta('company_branding_cols_v1', 'true');
    }
    await ensureInvoiceBrandingColumns();
    if (invoiceBrandingColsChecked) {
      await setMeta('invoice_branding_cols_v1', 'true');
    }
    await ensureInvoiceAdditionalChargesColumns();
    if (invoiceAdditionalChargesColsChecked) {
      await setMeta('invoice_additional_charges_cols_v1', 'true');
    }
    await ensureMultiCompanyColumns();
    if (multiCompanyColsChecked) {
      await setMeta('multi_company_module_v1', 'true');
    }
    await ensureVehicleTables();
    if (vehicleTablesChecked) {
      await setMeta('vehicle_module_v1', 'true');
    }
    await ensureCompanyPrefixesAndIpo();
    if (companyNumberingIpoChecked) {
      await setMeta('company_numbering_ipo_v1', 'true');
    }
    await ensureEmployeeOccasionColumns();
    if (employeeOccasionColsChecked) {
      await setMeta('employee_occasion_cols_v1', 'true');
    }
    await ensureUserManagementColumns();
    if (userManagementColsChecked) {
      await setMeta('user_management_v1', 'true');
    }
    await ensureEmployeeLocationColumn();
    if (employeeLocationColChecked) {
      await setMeta('employee_location_col_v1', 'true');
    }
    await ensureProductHsnBackfill();
    if (productHsnBackfillChecked) {
      await setMeta('product_hsn_backfill_v1', 'true');
    }
    mysqlInitialized = true;
    return true;

  } catch (err) {
    logger.error(`[MySQL] Initialization error: ${err.message}`, { stack: err.stack });
    return false;
  }
}

if (require.main === module) {
  initializeDatabase().then(() => {
    logger.info('[Init] Database initialization process finished.');
    process.exit(0);
  });
}

module.exports = {
  initializeDatabase,
  waitForDatabaseReady,
  ensureInvoicePaymentColumns,
  ensureVendorTables,
  ensureCompanyAddressColumns,
  ensureMultiCompanyColumns,
  ensureVehicleTables,
  ensureCompanyPrefixesAndIpo,
  ensureEmployeeOccasionColumns,
  ensureUserManagementColumns,
  ensureEmployeeLocationColumn,
  ensureProductHsnBackfill,
  seedCompany,
  seedEmployees,
  seedPayrolls,
  seedAdmin,
  seedInvoices
};
