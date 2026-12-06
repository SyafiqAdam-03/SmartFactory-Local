const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { User, Delivery, Production, Inventory, Inspection, AuditLog } = require('./models');
const { sync, syncPending, uploadPhoto } = require('./supabase');

const r = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const wrap = fn => (req, res) => fn(req, res).catch(e => res.status(e.status || 400).json({ error: e.message }));
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const log = async (actor, action, entity, entityId, detail) => {
  const a = await AuditLog.create({ actor, action, entity, entityId: String(entityId), detail });
  sync('audit_logs', a, null);
};

// ---------- Auth ----------
const auth = (roles = []) => (req, res, next) => {
  try {
    req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET);
    if (roles.length && !roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
    next();
  } catch { res.status(401).json({ error: 'Unauthorized' }); }
};
const nodeRed = (req, res, next) =>
  req.headers['x-api-key'] === process.env.NODERED_API_KEY ? next() : res.status(401).json({ error: 'Bad API key' });

r.post('/auth/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  const first = (await User.countDocuments()) === 0;          // first user = manager
  const allowed = first || req.headers['x-admin-key'] === process.env.ADMIN_KEY;
  const role = first ? 'manager' : allowed ? (req.body.role || 'operator') : 'operator';
  const u = await User.create({ name, email, role, passwordHash: await bcrypt.hash(password, 10) });
  res.status(201).json({ id: u._id, email: u.email, role: u.role });
}));

r.post('/auth/login', wrap(async (req, res) => {
  const u = await User.findOne({ email: req.body.email });
  if (!u || !(await bcrypt.compare(req.body.password || '', u.passwordHash)))
    return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: u._id, name: u.name, role: u.role }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token, role: u.role, name: u.name });
}));

// ---------- Node-RED input ----------
// BEGIN-GATE
// Quality gate limits for storage drives (placeholders: confirm with your lecturer / test spec)
const LIMITS = { maxBadSectors: 0, maxThermalPeakC: 70, maxThrottleEvents: 0 };
const QC_FIELDS = ['badSectorCount', 'thermalPeakC', 'throttleEvents'];
const DELIVERY_FIELDS = ['batchNo', 'sku', 'productName', 'productType', 'supplier', 'qty', ...QC_FIELDS];
const num = v => (v === undefined || v === null || v === '' ? null : Number(v));

// Returns { status, fails }. "pending" means the test results are not in yet.
const evaluate = d => {
  const fails = [];
  if (d.productType === 'HDD') {
    if (d.badSectorCount == null) return { status: 'pending', fails };
    if (d.badSectorCount > LIMITS.maxBadSectors)
      fails.push(`${d.badSectorCount} bad sectors (max ${LIMITS.maxBadSectors})`);
  } else {
    if (d.thermalPeakC == null || d.throttleEvents == null) return { status: 'pending', fails };
    if (d.thermalPeakC > LIMITS.maxThermalPeakC)
      fails.push(`thermal peak ${d.thermalPeakC} C above ${LIMITS.maxThermalPeakC}`);
    if (d.throttleEvents > LIMITS.maxThrottleEvents)
      fails.push(`${d.throttleEvents} thermal throttling events (max ${LIMITS.maxThrottleEvents})`);
  }
  return { status: fails.length ? 'quarantined' : 'passed', fails };
};
// END-GATE

r.post('/deliveries', nodeRed, wrap(async (req, res) => {
  const body = pick(req.body, DELIVERY_FIELDS);
  QC_FIELDS.forEach(k => { if (k in body) body[k] = num(body[k]); });
  const { status, fails } = evaluate(body);
  const d = await Delivery.create({ ...body, status, failReasons: fails });
  const action = status === 'pending' ? 'ARRIVED_PENDING' : status === 'passed' ? 'AUTO_PASS' : 'AUTO_QUARANTINE';
  await log('node-red', action, 'Delivery', d._id, { batchNo: d.batchNo, status, fails });
  sync('deliveries', d, Delivery);
  res.status(201).json(d);
}));

r.post('/production', nodeRed, wrap(async (req, res) => {
  const p = await Production.create(pick(req.body, ['machineId', 'shift', 'unitsProduced', 'unitsDefective', 'defectType']));
  sync('production', p, Production);
  res.status(201).json(p);
}));

r.post('/inventory', nodeRed, wrap(async (req, res) => {
  const data = pick(req.body, ['itemCode', 'itemName', 'location', 'stockQty', 'reorderLevel']);
  const item = await Inventory.findOneAndUpdate({ itemCode: data.itemCode }, { ...data, synced: false },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true });
  sync('inventory', item, Inventory);
  res.status(201).json(item);
}));

// ---------- Read / change data (web + mobile) ----------
r.get('/deliveries', auth(), wrap(async (req, res) =>
  res.json(await Delivery.find(req.query.status ? { status: req.query.status } : {}).sort({ createdAt: -1 }).limit(200))));

r.patch('/deliveries/:id', auth(['inspector', 'manager']), wrap(async (req, res) => {
  const { status, reviewNote } = req.body;
  if (!['passed', 'quarantined', 'released'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const d = await Delivery.findByIdAndUpdate(req.params.id, { status, reviewNote, synced: false }, { new: true });
  if (!d) return res.status(404).json({ error: 'Not found' });
  await log(req.user.name, 'REVIEW', 'Delivery', d._id, { batchNo: d.batchNo, status, reviewNote });
  sync('deliveries', d, Delivery);
  res.json(d);
}));

// An inspector enters the test results of a pending delivery; the API decides passed / quarantined
r.patch('/deliveries/:id/qc', auth(['inspector', 'manager']), wrap(async (req, res) => {
  const d = await Delivery.findById(req.params.id);
  if (!d) return res.status(404).json({ error: 'Not found' });
  const results = pick(req.body, QC_FIELDS);
  QC_FIELDS.forEach(k => { if (k in results) results[k] = num(results[k]); });
  const merged = { productType: d.productType, badSectorCount: d.badSectorCount,
    thermalPeakC: d.thermalPeakC, throttleEvents: d.throttleEvents, ...results };
  const { status, fails } = evaluate(merged);
  if (status === 'pending') return res.status(400).json({ error: 'Test results incomplete for this product type' });
  Object.assign(d, results, { status, failReasons: fails, synced: false });
  await d.save();
  await log(req.user.name, 'QC_RESULT', 'Delivery', d._id, { batchNo: d.batchNo, status, fails, ...results });
  sync('deliveries', d, Delivery);
  res.json(d);
}));

r.get('/production', auth(), wrap(async (req, res) => {
  const q = req.query.machineId ? { machineId: req.query.machineId } : {};
  res.json(await Production.find(q).sort({ createdAt: -1 }).limit(200));
}));

r.get('/inventory', auth(), wrap(async (req, res) => {
  const items = await Inventory.find().sort({ itemCode: 1 });
  res.json(items.map(i => ({ ...i.toObject(), lowStock: i.stockQty <= i.reorderLevel })));
}));

// ---------- Inspections + photos (mobile) ----------
r.post('/upload', auth(['inspector', 'manager']), upload.single('photo'), wrap(async (req, res) => {
  if (!req.file || !req.file.mimetype.startsWith('image/')) return res.status(400).json({ error: 'Send an image in field "photo"' });
  res.status(201).json({ photoUrl: await uploadPhoto(req.file) });
}));

r.post('/inspections', auth(['inspector', 'manager']), wrap(async (req, res) => {
  const i = await Inspection.create({
    ...pick(req.body, ['serial', 'batchNo', 'machineId', 'result', 'defectCategory', 'photoUrl', 'notes']),
    inspector: req.user.name,
  });
  await log(req.user.name, 'SIGN_OFF', 'Inspection', i._id, { serial: i.serial, result: i.result });
  sync('inspections', i, Inspection);
  res.status(201).json(i);
}));

r.get('/inspections', auth(), wrap(async (req, res) =>
  res.json(await Inspection.find(req.query.serial ? { serial: req.query.serial } : {}).sort({ createdAt: -1 }).limit(200))));

// Traceability: search by batch number or serial number
r.get('/trace/:id', auth(), wrap(async (req, res) => {
  const { id } = req.params;
  const inspections = await Inspection.find({ $or: [{ serial: id }, { batchNo: id }] }).sort({ createdAt: 1 });
  const batchNos = [...new Set([id, ...inspections.map(i => i.batchNo).filter(Boolean)])];
  const deliveries = await Delivery.find({ batchNo: { $in: batchNos } });
  const audit = await AuditLog.find({ entityId: { $in: [...deliveries, ...inspections].map(x => String(x._id)) } }).sort({ createdAt: 1 });
  res.json({ id, deliveries, inspections, audit });
}));

// ---------- Dashboard ----------
r.get('/dashboard/summary', auth(), wrap(async (req, res) => {
  const [byStatus, prod, items, audits] = await Promise.all([
    Delivery.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Production.aggregate([{ $group: { _id: null, produced: { $sum: '$unitsProduced' }, defective: { $sum: '$unitsDefective' } } }]),
    Inventory.countDocuments({ $expr: { $lte: ['$stockQty', '$reorderLevel'] } }),
    AuditLog.countDocuments(),
  ]);
  const p = prod[0];
  res.json({
    deliveries: Object.fromEntries(byStatus.map(s => [s._id, s.count])),
    yieldPercent: p ? +(((p.produced - p.defective) / p.produced) * 100).toFixed(1) : null,
    unitsProduced: p?.produced || 0,
    lowStockItems: items,
    auditEntries: audits,
  });
}));

r.get('/dashboard/yield', auth(), wrap(async (req, res) => {
  const rows = await Production.aggregate([
    { $group: { _id: '$machineId', produced: { $sum: '$unitsProduced' }, defective: { $sum: '$unitsDefective' } } },
    { $sort: { _id: 1 } },
  ]);
  res.json(rows.map(x => ({ machineId: x._id, produced: x.produced, defective: x.defective,
    yieldPercent: +(((x.produced - x.defective) / x.produced) * 100).toFixed(1) })));
}));

r.get('/dashboard/vendors', auth(), wrap(async (req, res) => {
  const rows = await Delivery.aggregate([
    { $match: { status: { $ne: 'pending' } } },
    { $group: { _id: '$supplier', total: { $sum: 1 },
      failed: { $sum: { $cond: [{ $gt: [{ $size: '$failReasons' }, 0] }, 1, 0] } } } },
    { $sort: { failed: -1 } },
  ]);
  res.json(rows.map(x => ({ supplier: x._id, deliveries: x.total, failed: x.failed,
    failRatePercent: +((x.failed / x.total) * 100).toFixed(1) })));
}));

// ---------- Admin ----------
r.get('/audit', auth(['manager']), wrap(async (req, res) =>
  res.json(await AuditLog.find().sort({ createdAt: -1 }).limit(200))));

r.post('/sync/retry', auth(['manager']), wrap(async (req, res) =>
  res.json(await syncPending({ deliveries: Delivery, production: Production, inventory: Inventory, inspections: Inspection }))));

module.exports = r;
