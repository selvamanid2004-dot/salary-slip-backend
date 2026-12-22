/**
 * @file Vehicle.js
 * @description Data access layer for Vehicle Management, images, registration details,
 * service schedules, insurance tracking, and automatic expiry/service reminders.
 */

const { query, inMemoryStore, getDbStatus } = require('../config/database');
const { waitForDatabaseReady, ensureVehicleTables } = require('../config/initDb');

const VALID_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml'
]);

const VALID_STATUSES = new Set(['Available', 'In Use', 'Under Service', 'Inactive']);

function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function cleanDateStr(val) {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  const str = String(val).trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return '';
}

function daysBetweenDates(fromYmd, toYmd) {
  if (!fromYmd || !toYmd) return null;
  const a = new Date(`${fromYmd}T00:00:00Z`);
  const b = new Date(`${toYmd}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/**
 * Evaluates a target due/expiry date against today and the reminder window.
 */
function evaluateDateReminder(dueDateStr, kind, windowDays = 30, refToday = todayIST()) {
  if (!dueDateStr) {
    return {
      status: 'not_set',
      days_remaining: null,
      severity: 'none',
      message: kind === 'service' ? 'No next service date set' : kind === 'insurance' ? 'No expiry date set' : 'Not set'
    };
  }

  const diff = daysBetweenDates(refToday, dueDateStr);
  if (diff === null) {
    return { status: 'not_set', days_remaining: null, severity: 'none', message: 'Invalid date' };
  }

  const absDays = Math.abs(diff);
  if (diff < 0) {
    return {
      status: kind === 'service' ? 'overdue' : 'expired',
      days_remaining: diff,
      severity: 'danger',
      message:
        kind === 'service'
          ? `Service overdue by ${absDays} day${absDays === 1 ? '' : 's'}`
          : kind === 'insurance'
            ? `Insurance expired ${absDays} day${absDays === 1 ? '' : 's'} ago`
            : `Registration expired ${absDays} day${absDays === 1 ? '' : 's'} ago`
    };
  }

  if (diff === 0) {
    return {
      status: 'due_today',
      days_remaining: 0,
      severity: 'danger',
      message:
        kind === 'service'
          ? 'Service due today'
          : kind === 'insurance'
            ? 'Insurance expires today'
            : 'Registration expires today'
    };
  }

  if (diff <= windowDays) {
    return {
      status: kind === 'service' ? 'due_soon' : 'expiring_soon',
      days_remaining: diff,
      severity: diff <= 7 ? 'danger' : 'warning',
      message:
        kind === 'service'
          ? `Service due in ${diff} day${diff === 1 ? '' : 's'}`
          : kind === 'insurance'
            ? `Insurance expires in ${diff} day${diff === 1 ? '' : 's'}`
            : `Registration expires in ${diff} day${diff === 1 ? '' : 's'}`
    };
  }

  return {
    status: 'ok',
    days_remaining: diff,
    severity: 'ok',
    message:
      kind === 'service'
        ? `Service scheduled in ${diff} days`
        : kind === 'insurance'
          ? `Valid for ${diff} days`
          : `Valid for ${diff} days`
  };
}

/**
 * Computes full reminder metadata for a vehicle record.
 */
function computeVehicleReminders(vehicle, refToday = todayIST()) {
  const windowDays = Math.max(1, Math.min(365, parseInt(vehicle.reminder_days_before, 10) || 30));
  const service = evaluateDateReminder(cleanDateStr(vehicle.next_service_due_date), 'service', windowDays, refToday);
  const insurance = evaluateDateReminder(cleanDateStr(vehicle.insurance_expiry_date), 'insurance', windowDays, refToday);
  const rc = evaluateDateReminder(cleanDateStr(vehicle.registration_valid_upto), 'rc', windowDays, refToday);

  const alerts = [];
  if (service.severity === 'danger' || service.severity === 'warning') {
    alerts.push({
      type: 'service',
      label: 'Service Due',
      due_date: cleanDateStr(vehicle.next_service_due_date),
      ...service
    });
  }
  if (insurance.severity === 'danger' || insurance.severity === 'warning') {
    alerts.push({
      type: 'insurance',
      label: 'Insurance Expiry',
      due_date: cleanDateStr(vehicle.insurance_expiry_date),
      ...insurance
    });
  }
  if (rc.severity === 'danger' || rc.severity === 'warning') {
    alerts.push({
      type: 'rc',
      label: 'RC Validity',
      due_date: cleanDateStr(vehicle.registration_valid_upto),
      ...rc
    });
  }

  return {
    window_days: windowDays,
    service_status: service.status,
    service_severity: service.severity,
    service_message: service.message,
    days_until_service: service.days_remaining,
    insurance_status: insurance.status,
    insurance_severity: insurance.severity,
    insurance_message: insurance.message,
    days_until_insurance_expiry: insurance.days_remaining,
    rc_status: rc.status,
    rc_severity: rc.severity,
    rc_message: rc.message,
    days_until_rc_expiry: rc.days_remaining,
    has_alert: alerts.length > 0,
    alerts
  };
}

function normalizeImagePayload(img, idx = 0) {
  if (!img || !img.image_data) return null;
  const raw = String(img.image_data).trim();
  const match = raw.match(/^data:([^;]+);base64,/i);
  const mime = String(img.mime_type || (match ? match[1] : 'image/jpeg')).toLowerCase();
  if (!VALID_IMAGE_MIMES.has(mime)) {
    const err = new Error('Unsupported vehicle image format. Please upload PNG, JPG, JPEG, WebP, or SVG images.');
    err.statusCode = 400;
    throw err;
  }
  const base64Part = match ? raw.slice(match[0].length) : raw;
  const sizeBytes = Number(img.file_size) || Math.floor((base64Part.length * 3) / 4);
  if (sizeBytes > 5 * 1024 * 1024) {
    const err = new Error(`Image "${img.file_name || idx + 1}" exceeds the 5 MB limit.`);
    err.statusCode = 400;
    throw err;
  }
  return {
    file_name: String(img.file_name || `vehicle-photo-${idx + 1}.jpg`).slice(0, 255),
    mime_type: mime,
    file_size: sizeBytes,
    is_primary: img.is_primary === true || Number(img.is_primary) === 1 ? 1 : 0,
    image_data: match ? raw : `data:${mime};base64,${raw}`
  };
}

function enrichVehicle(row, images = []) {
  if (!row) return null;
  const sortedImages = [...images].sort((a, b) => (Number(b.is_primary) - Number(a.is_primary)) || (Number(a.id) - Number(b.id)));
  const primaryImg = sortedImages.find(i => Number(i.is_primary) === 1) || sortedImages[0] || null;
  const cleanRow = {
    ...row,
    id: Number(row.id),
    manufacture_year: row.manufacture_year ? Number(row.manufacture_year) : '',
    insurance_premium: Number(row.insurance_premium) || 0,
    reminder_days_before: Math.max(1, parseInt(row.reminder_days_before, 10) || 30),
    company_id: row.company_id ? Number(row.company_id) : null,
    registration_date: cleanDateStr(row.registration_date),
    registration_valid_upto: cleanDateStr(row.registration_valid_upto),
    last_service_date: cleanDateStr(row.last_service_date),
    next_service_due_date: cleanDateStr(row.next_service_due_date),
    insurance_start_date: cleanDateStr(row.insurance_start_date),
    insurance_expiry_date: cleanDateStr(row.insurance_expiry_date),
    images: sortedImages.map(im => ({
      id: Number(im.id),
      vehicle_id: Number(im.vehicle_id),
      file_name: im.file_name,
      mime_type: im.mime_type,
      file_size: Number(im.file_size) || 0,
      is_primary: Number(im.is_primary) === 1 ? 1 : 0,
      image_data: im.image_data,
      created_at: im.created_at
    })),
    primary_image: primaryImg ? primaryImg.image_data : ''
  };
  cleanRow.reminders = computeVehicleReminders(cleanRow);
  return cleanRow;
}

class VehicleModel {
  static async ensureReady() {
    await waitForDatabaseReady();
    if (getDbStatus().isMySQL) {
      await ensureVehicleTables();
    }
  }

  /**
   * Lists all vehicles with attached images and computed service/insurance reminders.
   */
  static async getAll({ search = '', status = '', fuel_type = '', reminder_filter = '', company_id = '' } = {}) {
    await this.ensureReady();
    const isMock = !getDbStatus().isMySQL;

    let vehicles = [];
    let allImages = [];

    if (isMock) {
      vehicles = [...(inMemoryStore.vehicles || [])];
      allImages = [...(inMemoryStore.vehicle_images || [])];
    } else {
      vehicles = await query('SELECT * FROM `vehicles` ORDER BY id DESC');
      allImages = await query('SELECT * FROM `vehicle_images` ORDER BY is_primary DESC, id ASC');
    }

    const imgByVehicle = new Map();
    for (const img of allImages || []) {
      const vid = Number(img.vehicle_id);
      if (!imgByVehicle.has(vid)) imgByVehicle.set(vid, []);
      imgByVehicle.get(vid).push(img);
    }

    let enriched = (vehicles || []).map(v => enrichVehicle(v, imgByVehicle.get(Number(v.id)) || []));

    if (status && status !== 'All') {
      enriched = enriched.filter(v => v.status === status);
    }
    if (fuel_type && fuel_type !== 'All') {
      enriched = enriched.filter(v => String(v.fuel_type || '').toLowerCase() === String(fuel_type).toLowerCase());
    }
    if (company_id && company_id !== 'all') {
      enriched = enriched.filter(v => Number(v.company_id) === Number(company_id));
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      enriched = enriched.filter(v =>
        (v.vehicle_number && v.vehicle_number.toLowerCase().includes(q)) ||
        (v.vehicle_name && v.vehicle_name.toLowerCase().includes(q)) ||
        (v.brand && v.brand.toLowerCase().includes(q)) ||
        (v.model && v.model.toLowerCase().includes(q)) ||
        (v.registration_number && v.registration_number.toLowerCase().includes(q)) ||
        (v.owner_name && v.owner_name.toLowerCase().includes(q)) ||
        (v.assigned_driver && v.assigned_driver.toLowerCase().includes(q)) ||
        (v.insurance_policy_number && v.insurance_policy_number.toLowerCase().includes(q)) ||
        (v.insurance_provider && v.insurance_provider.toLowerCase().includes(q))
      );
    }

    if (reminder_filter === 'service_due') {
      enriched = enriched.filter(v => ['overdue', 'due_today', 'due_soon'].includes(v.reminders.service_status));
    } else if (reminder_filter === 'insurance_expiring') {
      enriched = enriched.filter(v => ['expired', 'due_today', 'expiring_soon'].includes(v.reminders.insurance_status));
    } else if (reminder_filter === 'any_alert') {
      enriched = enriched.filter(v => v.reminders.has_alert);
    }

    return enriched;
  }

  /**
   * Retrieves a single vehicle by ID with images and reminder calculations.
   */
  static async getById(id) {
    await this.ensureReady();
    const numId = Number(id);
    if (!numId || Number.isNaN(numId)) return null;

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const v = (inMemoryStore.vehicles || []).find(item => Number(item.id) === numId);
      if (!v) return null;
      const imgs = (inMemoryStore.vehicle_images || []).filter(i => Number(i.vehicle_id) === numId);
      return enrichVehicle(v, imgs);
    }

    const rows = await query('SELECT * FROM `vehicles` WHERE id = ? LIMIT 1', [numId]);
    if (!rows || rows.length === 0) return null;
    const imgs = await query('SELECT * FROM `vehicle_images` WHERE vehicle_id = ? ORDER BY is_primary DESC, id ASC', [numId]);
    return enrichVehicle(rows[0], imgs || []);
  }

  /**
   * Computes fleet counts and prioritized automatic service & insurance expiry reminders.
   */
  static async getSummary({ company_id = '' } = {}) {
    await this.ensureReady();
    const isMock = !getDbStatus().isMySQL;
    let rawVehicles = [];
    if (isMock) {
      rawVehicles = [...(inMemoryStore.vehicles || [])];
    } else {
      rawVehicles = await query('SELECT * FROM `vehicles` ORDER BY id DESC');
    }
    if (company_id && company_id !== 'all') {
      rawVehicles = rawVehicles.filter(v => Number(v.company_id) === Number(company_id));
    }
    const vehicles = rawVehicles.map(v => enrichVehicle(v, []));
    let availableCount = 0;
    let inUseCount = 0;
    let underServiceCount = 0;
    let inactiveCount = 0;
    let serviceDueCount = 0;
    let serviceOverdueCount = 0;
    let insuranceExpiringCount = 0;
    let insuranceExpiredCount = 0;
    const upcomingReminders = [];

    for (const v of vehicles) {
      if (v.status === 'Available') availableCount++;
      else if (v.status === 'In Use') inUseCount++;
      else if (v.status === 'Under Service') underServiceCount++;
      else if (v.status === 'Inactive') inactiveCount++;

      const r = v.reminders;
      if (['overdue', 'due_today', 'due_soon'].includes(r.service_status)) {
        serviceDueCount++;
        if (r.service_status === 'overdue' || r.service_status === 'due_today') serviceOverdueCount++;
      }
      if (['expired', 'due_today', 'expiring_soon'].includes(r.insurance_status)) {
        insuranceExpiringCount++;
        if (r.insurance_status === 'expired' || r.insurance_status === 'due_today') insuranceExpiredCount++;
      }

      for (const alert of r.alerts) {
        upcomingReminders.push({
          vehicle_id: v.id,
          vehicle_number: v.vehicle_number,
          vehicle_name: v.vehicle_name,
          vehicle_status: v.status,
          type: alert.type,
          label: alert.label,
          due_date: alert.due_date,
          days_remaining: alert.days_remaining,
          severity: alert.severity,
          status: alert.status,
          message: alert.message
        });
      }
    }

    upcomingReminders.sort((a, b) => (a.days_remaining ?? 9999) - (b.days_remaining ?? 9999));

    return {
      totalVehicles: vehicles.length,
      availableCount,
      inUseCount,
      underServiceCount,
      inactiveCount,
      serviceDueCount,
      serviceOverdueCount,
      insuranceExpiringCount,
      insuranceExpiredCount,
      totalAlerts: upcomingReminders.length,
      upcomingReminders
    };
  }

  static buildPayloadRecord(data, existing = null) {
    const vehicleNumber = String(
      data.vehicle_number !== undefined ? data.vehicle_number : (existing?.vehicle_number || '')
    ).trim().toUpperCase();
    const vehicleName = String(
      data.vehicle_name !== undefined ? data.vehicle_name : (existing?.vehicle_name || '')
    ).trim();

    if (!vehicleNumber || !vehicleName) {
      const err = new Error('Vehicle Number and Vehicle Name are required.');
      err.statusCode = 400;
      throw err;
    }

    const rawStatus = data.status !== undefined ? data.status : (existing?.status || 'Available');
    const status = VALID_STATUSES.has(rawStatus) ? rawStatus : 'Available';
    const rawYear = data.manufacture_year !== undefined ? data.manufacture_year : existing?.manufacture_year;
    const parsedYear = rawYear !== '' && rawYear !== null && rawYear !== undefined ? parseInt(rawYear, 10) : null;

    return {
      vehicle_number: vehicleNumber,
      vehicle_name: vehicleName,
      vehicle_type: String(data.vehicle_type !== undefined ? data.vehicle_type : (existing?.vehicle_type || 'Car')).trim(),
      brand: String(data.brand !== undefined ? data.brand : (existing?.brand || '')).trim(),
      model: String(data.model !== undefined ? data.model : (existing?.model || '')).trim(),
      manufacture_year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : null,
      color: String(data.color !== undefined ? data.color : (existing?.color || '')).trim(),
      fuel_type: String(data.fuel_type !== undefined ? data.fuel_type : (existing?.fuel_type || 'Diesel')).trim(),
      status,
      company_id: data.company_id !== undefined
        ? (data.company_id ? Number(data.company_id) : null)
        : (existing?.company_id || null),
      registration_number: String(
        data.registration_number !== undefined ? data.registration_number : (existing?.registration_number || vehicleNumber)
      ).trim().toUpperCase(),
      registration_date: cleanDateStr(data.registration_date !== undefined ? data.registration_date : existing?.registration_date),
      registration_valid_upto: cleanDateStr(data.registration_valid_upto !== undefined ? data.registration_valid_upto : existing?.registration_valid_upto),
      owner_name: String(data.owner_name !== undefined ? data.owner_name : (existing?.owner_name || '')).trim(),
      rto_location: String(data.rto_location !== undefined ? data.rto_location : (existing?.rto_location || '')).trim(),
      chassis_number: String(data.chassis_number !== undefined ? data.chassis_number : (existing?.chassis_number || '')).trim().toUpperCase(),
      engine_number: String(data.engine_number !== undefined ? data.engine_number : (existing?.engine_number || '')).trim().toUpperCase(),
      seating_capacity: String(data.seating_capacity !== undefined ? data.seating_capacity : (existing?.seating_capacity || '')).trim(),
      assigned_driver: String(data.assigned_driver !== undefined ? data.assigned_driver : (existing?.assigned_driver || '')).trim(),
      driver_phone: String(data.driver_phone !== undefined ? data.driver_phone : (existing?.driver_phone || '')).trim(),
      last_service_date: cleanDateStr(data.last_service_date !== undefined ? data.last_service_date : existing?.last_service_date),
      next_service_due_date: cleanDateStr(data.next_service_due_date !== undefined ? data.next_service_due_date : existing?.next_service_due_date),
      current_odometer: String(data.current_odometer !== undefined ? data.current_odometer : (existing?.current_odometer || '')).trim(),
      next_service_odometer: String(data.next_service_odometer !== undefined ? data.next_service_odometer : (existing?.next_service_odometer || '')).trim(),
      service_center: String(data.service_center !== undefined ? data.service_center : (existing?.service_center || '')).trim(),
      service_notes: String(data.service_notes !== undefined ? data.service_notes : (existing?.service_notes || '')).trim(),
      insurance_provider: String(data.insurance_provider !== undefined ? data.insurance_provider : (existing?.insurance_provider || '')).trim(),
      insurance_policy_number: String(data.insurance_policy_number !== undefined ? data.insurance_policy_number : (existing?.insurance_policy_number || '')).trim(),
      insurance_type: String(data.insurance_type !== undefined ? data.insurance_type : (existing?.insurance_type || 'Comprehensive')).trim(),
      insurance_start_date: cleanDateStr(data.insurance_start_date !== undefined ? data.insurance_start_date : existing?.insurance_start_date),
      insurance_expiry_date: cleanDateStr(data.insurance_expiry_date !== undefined ? data.insurance_expiry_date : existing?.insurance_expiry_date),
      insurance_premium: Math.round((Math.max(0, Number(data.insurance_premium !== undefined ? data.insurance_premium : existing?.insurance_premium) || 0)) * 100) / 100,
      insurance_notes: String(data.insurance_notes !== undefined ? data.insurance_notes : (existing?.insurance_notes || '')).trim(),
      reminder_days_before: Math.max(1, Math.min(365, parseInt(data.reminder_days_before !== undefined ? data.reminder_days_before : existing?.reminder_days_before, 10) || 30)),
      notes: String(data.notes !== undefined ? data.notes : (existing?.notes || '')).trim()
    };
  }

  /**
   * Creates a new vehicle profile and saves optional initial images.
   */
  static async create(data) {
    await this.ensureReady();
    const record = this.buildPayloadRecord(data);
    const normalizedImages = (Array.isArray(data.images) ? data.images : [])
      .map((img, i) => normalizeImagePayload(img, i))
      .filter(Boolean);

    if (normalizedImages.length > 0 && !normalizedImages.some(im => im.is_primary === 1)) {
      normalizedImages[0].is_primary = 1;
    }

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      if (!inMemoryStore.vehicles) inMemoryStore.vehicles = [];
      if (!inMemoryStore.vehicle_images) inMemoryStore.vehicle_images = [];

      const dup = inMemoryStore.vehicles.find(v => String(v.vehicle_number || '').toUpperCase() === record.vehicle_number);
      if (dup) {
        const err = new Error(`Vehicle number "${record.vehicle_number}" already exists.`);
        err.statusCode = 400;
        throw err;
      }

      const newId = inMemoryStore.vehicles.length > 0
        ? Math.max(...inMemoryStore.vehicles.map(v => Number(v.id) || 0)) + 1
        : 1;
      const now = new Date().toISOString();
      inMemoryStore.vehicles.push({ id: newId, ...record, created_at: now, updated_at: now });

      for (const im of normalizedImages) {
        const imgId = inMemoryStore.vehicle_images.length > 0
          ? Math.max(...inMemoryStore.vehicle_images.map(x => Number(x.id) || 0)) + 1
          : 1;
        inMemoryStore.vehicle_images.push({ id: imgId, vehicle_id: newId, ...im, created_at: now });
      }
      return this.getById(newId);
    }

    const dupRows = await query('SELECT id FROM `vehicles` WHERE UPPER(vehicle_number) = UPPER(?) LIMIT 1', [record.vehicle_number]);
    if (dupRows && dupRows.length > 0) {
      const err = new Error(`Vehicle number "${record.vehicle_number}" already exists.`);
      err.statusCode = 400;
      throw err;
    }

    const cols = Object.keys(record);
    const placeholders = cols.map(() => '?').join(', ');
    const colList = cols.map(c => `\`${c}\``).join(', ');
    const res = await query(`INSERT INTO \`vehicles\` (${colList}) VALUES (${placeholders})`, cols.map(c => record[c]));
    const vehicleId = res.insertId;

    if (normalizedImages.length > 0) {
      await this.addImages(vehicleId, normalizedImages);
    }
    return this.getById(vehicleId);
  }

  /**
   * Updates an existing vehicle and optionally adds/deletes images while preserving existing photos.
   */
  static async update(id, data) {
    const existing = await this.getById(id);
    if (!existing) return null;

    const record = this.buildPayloadRecord(data, existing);
    const isMock = !getDbStatus().isMySQL;

    if (isMock) {
      const dup = (inMemoryStore.vehicles || []).find(
        v => Number(v.id) !== Number(id) && String(v.vehicle_number || '').toUpperCase() === record.vehicle_number
      );
      if (dup) {
        const err = new Error(`Vehicle number "${record.vehicle_number}" already exists.`);
        err.statusCode = 400;
        throw err;
      }

      const idx = inMemoryStore.vehicles.findIndex(v => Number(v.id) === Number(id));
      inMemoryStore.vehicles[idx] = {
        ...inMemoryStore.vehicles[idx],
        ...record,
        updated_at: new Date().toISOString()
      };
    } else {
      const dupRows = await query(
        'SELECT id FROM `vehicles` WHERE id != ? AND UPPER(vehicle_number) = UPPER(?) LIMIT 1',
        [Number(id), record.vehicle_number]
      );
      if (dupRows && dupRows.length > 0) {
        const err = new Error(`Vehicle number "${record.vehicle_number}" already exists.`);
        err.statusCode = 400;
        throw err;
      }

      const cols = Object.keys(record);
      const assignments = cols.map(c => `\`${c}\` = ?`).join(', ');
      await query(`UPDATE \`vehicles\` SET ${assignments} WHERE id = ?`, [...cols.map(c => record[c]), Number(id)]);
    }

    if (Array.isArray(data.deleted_image_ids) && data.deleted_image_ids.length > 0) {
      for (const imgId of data.deleted_image_ids) {
        await this.deleteImage(id, imgId);
      }
    }
    if (Array.isArray(data.new_images) && data.new_images.length > 0) {
      await this.addImages(id, data.new_images);
    }
    if (data.primary_image_id) {
      await this.setPrimaryImage(id, data.primary_image_id);
    }

    return this.getById(id);
  }

  /**
   * Adds one or more uploaded images to a vehicle.
   */
  static async addImages(vehicleId, rawImages = []) {
    await this.ensureReady();
    const vId = Number(vehicleId);
    const items = (Array.isArray(rawImages) ? rawImages : [rawImages])
      .map((img, i) => normalizeImagePayload(img, i))
      .filter(Boolean);
    if (items.length === 0) return [];

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      if (!inMemoryStore.vehicle_images) inMemoryStore.vehicle_images = [];
      const existing = inMemoryStore.vehicle_images.filter(i => Number(i.vehicle_id) === vId);
      const hasPrimary = existing.some(i => Number(i.is_primary) === 1);
      if (!hasPrimary && !items.some(i => i.is_primary === 1)) {
        items[0].is_primary = 1;
      } else if (items.some(i => i.is_primary === 1)) {
        inMemoryStore.vehicle_images.forEach(i => {
          if (Number(i.vehicle_id) === vId) i.is_primary = 0;
        });
      }
      const now = new Date().toISOString();
      for (const im of items) {
        const nextId = inMemoryStore.vehicle_images.length > 0
          ? Math.max(...inMemoryStore.vehicle_images.map(x => Number(x.id) || 0)) + 1
          : 1;
        inMemoryStore.vehicle_images.push({ id: nextId, vehicle_id: vId, ...im, created_at: now });
      }
      return inMemoryStore.vehicle_images.filter(i => Number(i.vehicle_id) === vId);
    }

    const existingRows = await query('SELECT id, is_primary FROM `vehicle_images` WHERE vehicle_id = ?', [vId]);
    const hasPrimary = (existingRows || []).some(i => Number(i.is_primary) === 1);
    if (!hasPrimary && !items.some(i => i.is_primary === 1)) {
      items[0].is_primary = 1;
    } else if (items.some(i => i.is_primary === 1)) {
      await query('UPDATE `vehicle_images` SET is_primary = 0 WHERE vehicle_id = ?', [vId]);
    }

    for (const im of items) {
      await query(
        'INSERT INTO `vehicle_images` (vehicle_id, file_name, mime_type, file_size, is_primary, image_data) VALUES (?, ?, ?, ?, ?, ?)',
        [vId, im.file_name, im.mime_type, im.file_size, im.is_primary, im.image_data]
      );
    }
    return query('SELECT * FROM `vehicle_images` WHERE vehicle_id = ? ORDER BY is_primary DESC, id ASC', [vId]);
  }

  /**
   * Marks an uploaded vehicle image as primary.
   */
  static async setPrimaryImage(vehicleId, imageId) {
    await this.ensureReady();
    const vId = Number(vehicleId);
    const imgId = Number(imageId);

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      (inMemoryStore.vehicle_images || []).forEach(im => {
        if (Number(im.vehicle_id) === vId) {
          im.is_primary = Number(im.id) === imgId ? 1 : 0;
        }
      });
      return true;
    }

    await query('UPDATE `vehicle_images` SET is_primary = 0 WHERE vehicle_id = ?', [vId]);
    await query('UPDATE `vehicle_images` SET is_primary = 1 WHERE vehicle_id = ? AND id = ?', [vId, imgId]);
    return true;
  }

  /**
   * Deletes an uploaded image and promotes the oldest remaining image to primary if needed.
   */
  static async deleteImage(vehicleId, imageId) {
    await this.ensureReady();
    const vId = Number(vehicleId);
    const imgId = Number(imageId);

    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      inMemoryStore.vehicle_images = (inMemoryStore.vehicle_images || []).filter(
        im => !(Number(im.vehicle_id) === vId && Number(im.id) === imgId)
      );
      const remaining = inMemoryStore.vehicle_images.filter(im => Number(im.vehicle_id) === vId);
      if (remaining.length > 0 && !remaining.some(im => Number(im.is_primary) === 1)) {
        remaining[0].is_primary = 1;
      }
      return true;
    }

    await query('DELETE FROM `vehicle_images` WHERE vehicle_id = ? AND id = ?', [vId, imgId]);
    const remaining = await query('SELECT id, is_primary FROM `vehicle_images` WHERE vehicle_id = ? ORDER BY id ASC', [vId]);
    if (remaining && remaining.length > 0 && !remaining.some(im => Number(im.is_primary) === 1)) {
      await query('UPDATE `vehicle_images` SET is_primary = 1 WHERE id = ?', [remaining[0].id]);
    }
    return true;
  }

  /**
   * Deletes a vehicle and all of its stored images.
   */
  static async remove(id) {
    await this.ensureReady();
    const numId = Number(id);
    const isMock = !getDbStatus().isMySQL;
    if (isMock) {
      const before = (inMemoryStore.vehicles || []).length;
      inMemoryStore.vehicles = (inMemoryStore.vehicles || []).filter(v => Number(v.id) !== numId);
      inMemoryStore.vehicle_images = (inMemoryStore.vehicle_images || []).filter(im => Number(im.vehicle_id) !== numId);
      return (inMemoryStore.vehicles || []).length < before;
    }

    await query('DELETE FROM `vehicle_images` WHERE vehicle_id = ?', [numId]);
    const res = await query('DELETE FROM `vehicles` WHERE id = ?', [numId]);
    return (res.affectedRows || 0) > 0;
  }
}

module.exports = VehicleModel;
