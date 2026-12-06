const mongoose = require('mongoose');
const { Schema } = mongoose;
const synced = { type: Boolean, default: false }; // has this record been copied to Supabase?

const User = mongoose.model('User', new Schema({
  name: String,
  email: { type: String, unique: true, required: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['operator', 'inspector', 'manager'], default: 'operator' },
}, { timestamps: true }));

// 1. Inbound delivery of storage drives (Quality Gatekeeper)
const Delivery = mongoose.model('Delivery', new Schema({
  batchNo: { type: String, unique: true, required: true },   // delivery number, e.g. DLV-8001
  sku: { type: String, required: true },
  productName: String,
  productType: { type: String, enum: ['HDD', 'SSD'], required: true },
  supplier: { type: String, required: true },                // plant or contract assembler
  qty: { type: Number, required: true },
  badSectorCount: Number,   // HDD sector-read test (empty until tested)
  thermalPeakC: Number,     // SSD stress test (empty until tested)
  throttleEvents: Number,   // SSD stress test (empty until tested)
  status: { type: String, enum: ['pending', 'passed', 'quarantined', 'released'], default: 'pending' },
  failReasons: { type: [String], default: [] },
  reviewNote: String,
  synced,
}, { timestamps: true }));

// 2. Production output per machine/shift
const Production = mongoose.model('Production', new Schema({
  machineId: { type: String, required: true },
  shift: { type: String, enum: ['A', 'B', 'C'], required: true },
  unitsProduced: { type: Number, required: true, min: 1 },
  unitsDefective: { type: Number, default: 0, min: 0 },
  defectType: String,
  synced,
}, { timestamps: true }));

// 3. Inventory stock (one document per item, updated in place)
const Inventory = mongoose.model('Inventory', new Schema({
  itemCode: { type: String, unique: true, required: true },
  itemName: String,
  location: String,
  stockQty: { type: Number, required: true },
  reorderLevel: { type: Number, required: true },
  synced,
}, { timestamps: true }));

// Production audit entered by inspectors in the mobile app
const Inspection = mongoose.model('Inspection', new Schema({
  serial: { type: String, required: true, index: true },
  batchNo: { type: String, index: true },
  machineId: String,
  inspector: String,
  result: { type: String, enum: ['pass', 'fail'], required: true },
  defectCategory: String,
  photoUrl: String,
  notes: String,
  synced,
}, { timestamps: true }));

// Append-only audit trail (digital sign-offs)
const auditSchema = new Schema({
  actor: String, action: String, entity: String, entityId: String, detail: Schema.Types.Mixed,
}, { timestamps: { createdAt: true, updatedAt: false } });
['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']
  .forEach(op => auditSchema.pre(op, () => { throw new Error('AuditLog is immutable'); }));
const AuditLog = mongoose.model('AuditLog', auditSchema);

module.exports = { User, Delivery, Production, Inventory, Inspection, AuditLog };
