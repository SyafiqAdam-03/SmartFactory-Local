// Copies records from local MongoDB to Supabase (cloud) and stores photos.
// MongoDB is the source of truth; Supabase is the cloud copy.
const { createClient } = require('@supabase/supabase-js');

const sb = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
  : null;
if (!sb) console.warn('Supabase not configured: running local-only');

const id = d => String(d._id);
const map = {
  deliveries: d => ({ mongo_id: id(d), batch_no: d.batchNo, sku: d.sku, product_name: d.productName,
    product_type: d.productType, supplier: d.supplier, qty: d.qty, bad_sector_count: d.badSectorCount,
    thermal_peak_c: d.thermalPeakC, throttle_events: d.throttleEvents, status: d.status,
    fail_reasons: (d.failReasons || []).join('; '), review_note: d.reviewNote,
    created_at: d.createdAt, updated_at: d.updatedAt }),
  production: d => ({ mongo_id: id(d), machine_id: d.machineId, shift: d.shift, units_produced: d.unitsProduced,
    units_defective: d.unitsDefective, defect_type: d.defectType, created_at: d.createdAt }),
  inventory: d => ({ mongo_id: id(d), item_code: d.itemCode, item_name: d.itemName, location: d.location,
    stock_qty: d.stockQty, reorder_level: d.reorderLevel, updated_at: d.updatedAt }),
  inspections: d => ({ mongo_id: id(d), serial: d.serial, batch_no: d.batchNo, machine_id: d.machineId,
    inspector: d.inspector, result: d.result, defect_category: d.defectCategory, photo_url: d.photoUrl,
    notes: d.notes, created_at: d.createdAt }),
  audit_logs: d => ({ mongo_id: id(d), actor: d.actor, action: d.action, entity: d.entity,
    entity_id: d.entityId, detail: d.detail, created_at: d.createdAt }),
};

// Never throws: if the cloud is unreachable the record stays synced=false and is retried later.
async function sync(table, doc, Model) {
  if (!sb) return false;
  try {
    const { error } = await sb.from(table).upsert(map[table](doc), { onConflict: 'mongo_id' });
    if (error) throw new Error(error.message);
    if (Model) await Model.updateOne({ _id: doc._id }, { synced: true }, { timestamps: false });
    return true;
  } catch (e) {
    console.warn(`[sync:${table}] ${e.message}`);
    return false;
  }
}

// Push everything that is still waiting (used by POST /api/sync/retry)
async function syncPending(models) {
  const result = {};
  for (const [table, Model] of Object.entries(models)) {
    const docs = await Model.find({ synced: false });
    let ok = 0;
    for (const d of docs) if (await sync(table, d, Model)) ok++;
    result[table] = `${ok}/${docs.length}`;
  }
  return result;
}

async function uploadPhoto(file) {
  if (!sb) throw Object.assign(new Error('Supabase not configured'), { status: 503 });
  const bucket = process.env.SUPABASE_BUCKET || 'defect-photos';
  const ext = (file.originalname.split('.').pop() || 'jpg').toLowerCase();
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, file.buffer, { contentType: file.mimetype });
  if (error) throw new Error(error.message);
  return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

module.exports = { sync, syncPending, uploadPhoto, enabled: !!sb };
