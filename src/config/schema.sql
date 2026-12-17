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
  `registered_address` TEXT DEFAULT NULL,
  `corporate_address` TEXT DEFAULT NULL,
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
  `stamp_url` LONGTEXT DEFAULT NULL,
  `signature_url` LONGTEXT DEFAULT NULL,
  `bank_name` VARCHAR(100) DEFAULT '',
  `bank_account_no` VARCHAR(50) DEFAULT '',
  `bank_ifsc_code` VARCHAR(50) DEFAULT '',
  `bank_branch` VARCHAR(100) DEFAULT '',
  `bank_account_holder` VARCHAR(150) DEFAULT '',
  `bank_upi_id` VARCHAR(100) DEFAULT '',
  `doc_number_prefix` VARCHAR(20) DEFAULT '',
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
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
  `wedding_anniversary` DATE DEFAULT NULL,
  `gender` ENUM('Male', 'Female', 'Other') DEFAULT 'Male',
  `designation` VARCHAR(100) NOT NULL,
  `department` VARCHAR(100) NOT NULL,
  `location` VARCHAR(100) DEFAULT '',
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
  `company_id` INT DEFAULT NULL,
  `company_name` VARCHAR(255) DEFAULT '',
  `company_address` TEXT DEFAULT NULL,
  `company_registered_address` TEXT DEFAULT NULL,
  `company_corporate_address` TEXT DEFAULT NULL,
  `company_phone` VARCHAR(50) DEFAULT '',
  `company_email` VARCHAR(150) DEFAULT '',
  `company_gstin` VARCHAR(50) DEFAULT '',
  `company_pan` VARCHAR(50) DEFAULT '',
  `company_logo` LONGTEXT DEFAULT NULL,
  `company_stamp` LONGTEXT DEFAULT NULL,
  `company_signature` LONGTEXT DEFAULT NULL,
  `currency_symbol` VARCHAR(10) DEFAULT '₹',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE CASCADE,
  INDEX `idx_payrolls_company_id` (`company_id`),
  UNIQUE KEY `idx_emp_month_year` (`employee_id`, `month`, `year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Admin Authentication & User Role Permissions Table
CREATE TABLE IF NOT EXISTS `admin_auth` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(100) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `name` VARCHAR(150) DEFAULT 'Administrator',
  `role` VARCHAR(30) NOT NULL DEFAULT 'user',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `permissions` LONGTEXT DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_admin_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. IT Services Quotations & Invoices Table
CREATE TABLE IF NOT EXISTS `invoices` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `doc_type` ENUM('quotation', 'invoice') NOT NULL DEFAULT 'invoice',
  `doc_number` VARCHAR(50) NOT NULL,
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
  `company_id` INT DEFAULT NULL,
  `company_name` VARCHAR(255) DEFAULT '',
  `company_tagline` VARCHAR(255) DEFAULT '',
  `company_address` TEXT DEFAULT NULL,
  `company_registered_address` TEXT DEFAULT NULL,
  `company_corporate_address` TEXT DEFAULT NULL,
  `company_phone` VARCHAR(50) DEFAULT '',
  `company_email` VARCHAR(150) DEFAULT '',
  `company_gstin` VARCHAR(50) DEFAULT '',
  `company_pan` VARCHAR(50) DEFAULT '',
  `company_logo` LONGTEXT DEFAULT NULL,
  `company_stamp` LONGTEXT DEFAULT NULL,
  `company_signature` LONGTEXT DEFAULT NULL,
  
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
  `additional_charges` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `additional_charges_details` LONGTEXT DEFAULT NULL,
  `round_off` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  `grand_total` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `grand_total_in_words` TEXT DEFAULT NULL,
  
  -- Metadata & Notes
  `currency_symbol` VARCHAR(10) DEFAULT '₹',
  `notes` TEXT DEFAULT NULL,
  `terms` TEXT DEFAULT NULL,
  `tenure_type` VARCHAR(20) DEFAULT '',
  `tenure_details` LONGTEXT DEFAULT NULL,
  `converted_from_id` INT DEFAULT NULL,
  `payment_id` VARCHAR(100) DEFAULT NULL,
  `order_id` VARCHAR(100) DEFAULT NULL,
  `payment_link_id` VARCHAR(100) DEFAULT NULL,
  `payment_method` VARCHAR(100) DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uniq_company_doc_type_number` (`company_id`, `doc_type`, `doc_number`),
  UNIQUE KEY `uniq_payment_id` (`payment_id`),
  UNIQUE KEY `uniq_payment_link_id` (`payment_link_id`),
  INDEX `idx_order_id` (`order_id`),
  INDEX `idx_doc_type` (`doc_type`),
  INDEX `idx_bill_type` (`bill_type`),
  INDEX `idx_status` (`status`),
  INDEX `idx_client_name` (`client_name`),
  INDEX `idx_invoices_company_id` (`company_id`)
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

-- 8. Enhanced Vendor Payment Records Table
CREATE TABLE IF NOT EXISTS `vendor_payment_records` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `vendor_name` VARCHAR(150) NOT NULL,
  `vendor_company` VARCHAR(150) DEFAULT '',
  `mobile_number` VARCHAR(50) NOT NULL,
  `email` VARCHAR(150) DEFAULT '',
  `gst_number` VARCHAR(50) DEFAULT '',
  `address` TEXT NOT NULL,
  `bill_reference` VARCHAR(100) DEFAULT '',
  `product_name` VARCHAR(255) NOT NULL,
  `quantity` DECIMAL(10, 2) NOT NULL DEFAULT 1.00,
  `unit` VARCHAR(40) DEFAULT 'Unit',
  `unit_price` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `product_price` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `gst_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `gst_percentage` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  `gst_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `final_total` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `advance_paid_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `outstanding_balance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `transaction_date` VARCHAR(20) DEFAULT '',
  `payment_date` VARCHAR(20) DEFAULT '',
  `due_date` VARCHAR(20) DEFAULT '',
  `payment_mode` VARCHAR(50) DEFAULT 'Bank Transfer',
  `payment_reference` VARCHAR(120) DEFAULT '',
  `payment_status` VARCHAR(30) DEFAULT 'Pending',
  `payment_history` LONGTEXT DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_vpr_vendor` (`vendor_name`),
  INDEX `idx_vpr_tx_date` (`transaction_date`),
  INDEX `idx_vpr_status` (`payment_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Vendor Uploaded Bills & Invoices Table (Persistent Binary Storage)
CREATE TABLE IF NOT EXISTS `vendor_bills` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `vendor_record_id` INT NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `file_size` INT NOT NULL DEFAULT 0,
  `bill_date` VARCHAR(20) NOT NULL DEFAULT '',
  `bill_reference` VARCHAR(120) NOT NULL DEFAULT '',
  `notes` TEXT DEFAULT NULL,
  `file_data` LONGBLOB NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_vb_vendor_record` (`vendor_record_id`),
  INDEX `idx_vb_bill_date` (`bill_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Vehicle Fleet Management Table
CREATE TABLE IF NOT EXISTS `vehicles` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `vehicle_number` VARCHAR(60) NOT NULL UNIQUE,
  `vehicle_name` VARCHAR(150) NOT NULL,
  `vehicle_type` VARCHAR(60) DEFAULT 'Car',
  `brand` VARCHAR(100) DEFAULT '',
  `model` VARCHAR(100) DEFAULT '',
  `manufacture_year` SMALLINT DEFAULT NULL,
  `color` VARCHAR(50) DEFAULT '',
  `fuel_type` VARCHAR(40) DEFAULT 'Diesel',
  `status` ENUM('Available', 'In Use', 'Under Service', 'Inactive') DEFAULT 'Available',
  `company_id` INT DEFAULT NULL,
  `registration_number` VARCHAR(60) DEFAULT '',
  `registration_date` VARCHAR(20) DEFAULT '',
  `registration_valid_upto` VARCHAR(20) DEFAULT '',
  `owner_name` VARCHAR(150) DEFAULT '',
  `rto_location` VARCHAR(150) DEFAULT '',
  `chassis_number` VARCHAR(100) DEFAULT '',
  `engine_number` VARCHAR(100) DEFAULT '',
  `seating_capacity` VARCHAR(20) DEFAULT '',
  `assigned_driver` VARCHAR(150) DEFAULT '',
  `driver_phone` VARCHAR(40) DEFAULT '',
  `last_service_date` VARCHAR(20) DEFAULT '',
  `next_service_due_date` VARCHAR(20) DEFAULT '',
  `current_odometer` VARCHAR(40) DEFAULT '',
  `next_service_odometer` VARCHAR(40) DEFAULT '',
  `service_center` VARCHAR(150) DEFAULT '',
  `service_notes` TEXT DEFAULT NULL,
  `insurance_provider` VARCHAR(150) DEFAULT '',
  `insurance_policy_number` VARCHAR(100) DEFAULT '',
  `insurance_type` VARCHAR(60) DEFAULT 'Comprehensive',
  `insurance_start_date` VARCHAR(20) DEFAULT '',
  `insurance_expiry_date` VARCHAR(20) DEFAULT '',
  `insurance_premium` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `insurance_notes` TEXT DEFAULT NULL,
  `reminder_days_before` INT NOT NULL DEFAULT 30,
  `notes` TEXT DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_vehicle_status` (`status`),
  INDEX `idx_vehicle_service_due` (`next_service_due_date`),
  INDEX `idx_vehicle_ins_expiry` (`insurance_expiry_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Vehicle Uploaded Images Table (Persistent Gallery Storage)
CREATE TABLE IF NOT EXISTS `vehicle_images` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `vehicle_id` INT NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `file_size` INT NOT NULL DEFAULT 0,
  `is_primary` TINYINT(1) NOT NULL DEFAULT 0,
  `image_data` LONGTEXT NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_vi_vehicle_id` (`vehicle_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
