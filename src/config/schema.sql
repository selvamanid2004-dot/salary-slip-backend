-- ====================================================================
-- Salary Slip & Employee Management Database Schema
-- Database: MySQL 8.0+ / MariaDB 10.3+
-- ====================================================================

-- 1. Company Profile Table (Single-row configuration for company letterhead)
CREATE TABLE IF NOT EXISTS `company_profile` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `company_name` VARCHAR(255) NOT NULL,
  `tagline` VARCHAR(255) DEFAULT '',
  `address_line1` VARCHAR(255) NOT NULL,
  `address_line2` VARCHAR(255) DEFAULT '',
  `city` VARCHAR(100) NOT NULL,
  `state` VARCHAR(100) NOT NULL,
  `postal_code` VARCHAR(20) NOT NULL,
  `country` VARCHAR(100) DEFAULT 'India',
  `email` VARCHAR(150) NOT NULL,
  `phone` VARCHAR(50) NOT NULL,
  `website` VARCHAR(150) DEFAULT '',
  `pan_number` VARCHAR(50) DEFAULT '',
  `gst_number` VARCHAR(50) DEFAULT '',
  `currency_symbol` VARCHAR(10) DEFAULT '₹',
  `currency_code` VARCHAR(10) DEFAULT 'INR',
  `authorized_signatory_name` VARCHAR(150) DEFAULT 'HR Manager',
  `authorized_signatory_title` VARCHAR(150) DEFAULT 'Authorized Signatory',
  `logo_url` LONGTEXT DEFAULT NULL,
  `bank_name` VARCHAR(100) DEFAULT '',
  `bank_account_no` VARCHAR(50) DEFAULT '',
  `bank_ifsc_code` VARCHAR(50) DEFAULT '',
  `bank_branch` VARCHAR(100) DEFAULT '',
  `bank_account_holder` VARCHAR(150) DEFAULT '',
  `bank_upi_id` VARCHAR(100) DEFAULT '',
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Employees Master Table
CREATE TABLE IF NOT EXISTS `employees` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `employee_code` VARCHAR(50) NOT NULL UNIQUE,
  `first_name` VARCHAR(100) NOT NULL,
  `last_name` VARCHAR(100) NOT NULL,
  `email` VARCHAR(150) NOT NULL UNIQUE,
  `phone` VARCHAR(30) DEFAULT '',
  `date_of_birth` DATE DEFAULT NULL,
  `gender` ENUM('Male', 'Female', 'Other') DEFAULT 'Male',
  `designation` VARCHAR(100) NOT NULL,
  `department` VARCHAR(100) NOT NULL,
  `date_of_joining` DATE NOT NULL,
  `employment_type` ENUM('Full-Time', 'Part-Time', 'Contract', 'Intern') DEFAULT 'Full-Time',
  `status` ENUM('Active', 'Inactive', 'On-Leave', 'Terminated') DEFAULT 'Active',
  
  -- Bank & Tax Identifiers
  `pan_number` VARCHAR(30) DEFAULT '',
  `pf_uan` VARCHAR(30) DEFAULT '',
  `bank_name` VARCHAR(100) DEFAULT '',
  `bank_account_no` VARCHAR(50) DEFAULT '',
  `bank_ifsc_code` VARCHAR(30) DEFAULT '',
  
  -- Monthly Salary Package Components (in base currency)
  `basic_salary` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `hra` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `conveyance_allowance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `medical_allowance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `special_allowance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `pf_employee` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `pf_employer` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `professional_tax` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_department` (`department`),
  INDEX `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Payrolls & Salary Slips Table
CREATE TABLE IF NOT EXISTS `payrolls` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `slip_number` VARCHAR(50) NOT NULL UNIQUE,
  `employee_id` INT NOT NULL,
  `month` TINYINT UNSIGNED NOT NULL,
  `year` SMALLINT UNSIGNED NOT NULL,
  `payment_date` DATE NOT NULL,
  
  -- Attendance
  `total_working_days` TINYINT UNSIGNED NOT NULL DEFAULT 30,
  `days_worked` DECIMAL(4, 1) NOT NULL DEFAULT 30.0,
  `paid_leaves` DECIMAL(4, 1) NOT NULL DEFAULT 0.0,
  `unpaid_leaves` DECIMAL(4, 1) NOT NULL DEFAULT 0.0,
  
  -- Calculated Earnings for the Month
  `basic_pay` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `hra_pay` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `conveyance_pay` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `medical_pay` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `special_allowance_pay` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `bonus` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `overtime_pay` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `gross_earnings` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  
  -- Calculated Deductions for the Month
  `pf_deduction` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `professional_tax_deduction` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `tds_tax_deduction` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `esi_deduction` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `other_deductions` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `total_deductions` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  
  -- Net Salary
  `net_salary` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `net_salary_in_words` TEXT NOT NULL,
  
  -- Status & Metadata
  `payment_status` ENUM('Generated', 'Pending', 'Paid') DEFAULT 'Paid',
  `payment_method` ENUM('Bank Transfer', 'Cheque', 'Cash', 'Direct Deposit') DEFAULT 'Bank Transfer',
  `remarks` TEXT DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE CASCADE,
  UNIQUE KEY `idx_emp_month_year` (`employee_id`, `month`, `year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Admin Authentication & Password Management Table
CREATE TABLE IF NOT EXISTS `admin_auth` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(100) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `name` VARCHAR(150) DEFAULT 'Administrator',
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_admin_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. IT Services Quotations & Invoices Table
CREATE TABLE IF NOT EXISTS `invoices` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `doc_type` ENUM('quotation', 'invoice') NOT NULL DEFAULT 'invoice',
  `doc_number` VARCHAR(50) NOT NULL UNIQUE,
  `bill_type` ENUM('gst', 'non_gst') NOT NULL DEFAULT 'gst',
  `issue_date` DATE NOT NULL,
  `due_date` DATE DEFAULT NULL,
  `status` ENUM('draft', 'sent', 'accepted', 'declined', 'paid', 'unpaid', 'cancelled') NOT NULL DEFAULT 'draft',
  
  -- Customer Details
  `client_name` VARCHAR(150) NOT NULL,
  `client_company` VARCHAR(255) DEFAULT '',
  `client_email` VARCHAR(150) DEFAULT '',
  `client_phone` VARCHAR(50) NOT NULL,
  `client_address` TEXT DEFAULT NULL,
  `client_city` VARCHAR(100) DEFAULT '',
  `client_state` VARCHAR(100) DEFAULT '',
  `client_pincode` VARCHAR(20) DEFAULT '',
  `client_gstin` VARCHAR(50) DEFAULT '',

  -- Company Details Snapshot
  `company_name` VARCHAR(255) DEFAULT '',
  `company_address` TEXT DEFAULT NULL,
  `company_phone` VARCHAR(50) DEFAULT '',
  `company_email` VARCHAR(150) DEFAULT '',
  `company_gstin` VARCHAR(50) DEFAULT '',
  `company_pan` VARCHAR(50) DEFAULT '',
  `company_logo` LONGTEXT DEFAULT NULL,
  
  -- Company Bank Details Snapshot
  `bank_name` VARCHAR(100) DEFAULT '',
  `bank_account_no` VARCHAR(50) DEFAULT '',
  `bank_ifsc` VARCHAR(50) DEFAULT '',
  `bank_branch` VARCHAR(100) DEFAULT '',
  `bank_account_holder` VARCHAR(150) DEFAULT '',
  `bank_upi_id` VARCHAR(100) DEFAULT '',

  -- IT Service Line Items (JSON encoded)
  `items` LONGTEXT NOT NULL,
  
  -- Financials & Taxes
  `subtotal` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `discount_rate` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `tax_type` ENUM('none', 'cgst_sgst', 'igst') NOT NULL DEFAULT 'cgst_sgst',
  `gst_rate` DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
  `cgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `sgst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `igst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `total_tax` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `grand_total` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `grand_total_in_words` TEXT DEFAULT NULL,
  
  -- Metadata & Notes
  `currency_symbol` VARCHAR(10) DEFAULT '₹',
  `notes` TEXT DEFAULT NULL,
  `terms` TEXT DEFAULT NULL,
  `converted_from_id` INT DEFAULT NULL,
  `payment_id` VARCHAR(100) DEFAULT NULL,
  `order_id` VARCHAR(100) DEFAULT NULL,
  `payment_method` VARCHAR(100) DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uniq_payment_id` (`payment_id`),
  INDEX `idx_order_id` (`order_id`),
  INDEX `idx_doc_type` (`doc_type`),
  INDEX `idx_bill_type` (`bill_type`),
  INDEX `idx_status` (`status`),
  INDEX `idx_client_name` (`client_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. System Metadata Table (Tracks installation, initial seeding flags, and migrations)
CREATE TABLE IF NOT EXISTS `system_meta` (
  `meta_key` VARCHAR(100) NOT NULL PRIMARY KEY,
  `meta_value` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Active User Sessions Table (Single-device session management and device tracking)
CREATE TABLE IF NOT EXISTS `active_sessions` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT DEFAULT 1,
  `username` VARCHAR(100) NOT NULL,
  `device_id` VARCHAR(120) NOT NULL,
  `device_name` VARCHAR(255) DEFAULT '',
  `ip_address` VARCHAR(64) DEFAULT '',
  `token_id` VARCHAR(120) NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `last_active` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_active` TINYINT(1) DEFAULT 1,
  INDEX `idx_username_active` (`username`, `is_active`),
  INDEX `idx_token` (`token_id`),
  INDEX `idx_device` (`device_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Vendors Master Table (Vendor details and total payable ledger)
CREATE TABLE IF NOT EXISTS `vendors` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `vendor_code` VARCHAR(50) NOT NULL UNIQUE,
  `vendor_name` VARCHAR(150) NOT NULL,
  `company_name` VARCHAR(255) DEFAULT '',
  `category` VARCHAR(100) DEFAULT 'General',
  `phone` VARCHAR(50) NOT NULL DEFAULT '',
  `alternate_phone` VARCHAR(50) DEFAULT '',
  `email` VARCHAR(150) DEFAULT '',
  `address` TEXT DEFAULT NULL,
  `city` VARCHAR(100) DEFAULT '',
  `state` VARCHAR(100) DEFAULT '',
  `pincode` VARCHAR(20) DEFAULT '',
  `gstin` VARCHAR(50) DEFAULT '',
  `pan_number` VARCHAR(30) DEFAULT '',
  `bank_name` VARCHAR(100) DEFAULT '',
  `bank_account_no` VARCHAR(50) DEFAULT '',
  `bank_ifsc` VARCHAR(30) DEFAULT '',
  `upi_id` VARCHAR(100) DEFAULT '',
  `total_payable` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `notes` TEXT DEFAULT NULL,
  `status` ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_vendor_name` (`vendor_name`),
  INDEX `idx_vendor_company` (`company_name`),
  INDEX `idx_vendor_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Vendor Payments History Table (Tracks every individual payment made to each vendor)
CREATE TABLE IF NOT EXISTS `vendor_payments` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `receipt_number` VARCHAR(50) NOT NULL UNIQUE,
  `vendor_id` INT NOT NULL,
  `payment_date` DATE NOT NULL,
  `bill_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `amount_paid` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `payment_method` VARCHAR(60) NOT NULL DEFAULT 'Bank Transfer',
  `transaction_ref` VARCHAR(120) DEFAULT '',
  `invoice_ref` VARCHAR(100) DEFAULT '',
  `description` VARCHAR(255) DEFAULT '',
  `notes` TEXT DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE,
  INDEX `idx_vp_vendor` (`vendor_id`),
  INDEX `idx_vp_date` (`payment_date`),
  INDEX `idx_vp_method` (`payment_method`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
