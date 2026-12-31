import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { Schema } from 'mongoose';
import { OBJECT_ID_FIELDS } from './objectid-fields';

//!=============================================
// 07/10/2026 — Bảo vệ khỏi lỗi "ObjectId bị hiểu là Mixed".
// `@Prop({ type: Types.ObjectId })` với @nestjs/mongoose tạo ra field kiểu Mixed:
// Mongoose không ép chuỗi -> ObjectId nên truy vấn bằng chuỗi id ra 0 dòng.
// Test quét MỌI file *.schema.ts trong src/ và khẳng định:
//  1. Không còn field nào kiểu Mixed.
//  2. Mọi field kiểu ObjectId (trừ _id) đều có trong OBJECT_ID_FIELDS và ngược lại
//     (script chuyển dữ liệu dựa vào danh sách này).
//!=============================================
function schemaFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) schemaFiles(path, out);
    else if (name.endsWith('.schema.ts')) out.push(path);
  }
  return out;
}

interface Found {
  objectId: Set<string>;
  mixed: string[];
}

function scan(): Found {
  const objectId = new Set<string>();
  const mixed: string[] = [];
  for (const file of schemaFiles(join(__dirname, '..', '..'))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const [exportName, value] of Object.entries(mod)) {
      if (!(value instanceof Schema)) continue;
      const schema: Schema = value as Schema;
      const configured: unknown = schema.get('collection');
      const collection =
        typeof configured === 'string' ? configured : `(sub:${exportName})`;
      const visit = (schema: Schema, prefix: string): void => {
        schema.eachPath((path, type) => {
          if (path === '_id') return;
          const full = `${collection}.${prefix}${path}`;
          if (type.instance === 'Mixed') mixed.push(full);
          if (type.instance === 'ObjectId') objectId.add(full);
          const sub = (type as unknown as { schema?: Schema }).schema;
          if (sub) visit(sub, `${prefix}${path}.`);
        });
      };
      visit(schema, '');
    }
  }
  return { objectId, mixed };
}

describe('Schema — field id phải là ObjectId thật, không phải Mixed', () => {
  const found = scan();

  it('không schema nào còn field kiểu Mixed', () => {
    expect(found.mixed).toEqual([]);
  });

  it('danh sách OBJECT_ID_FIELDS khớp đúng các field ObjectId thực tế (đủ 115 field)', () => {
    const expected = new Set<string>();
    for (const entry of OBJECT_ID_FIELDS) {
      for (const f of entry.fields) expected.add(`${entry.collection}.${f}`);
      for (const f of entry.arrayPath?.fields ?? [])
        expected.add(
          `${entry.collection}.${entry.arrayPath?.array ?? ''}.${f}`,
        );
      for (const f of entry.nested ?? [])
        expected.add(`${entry.collection}.${f}`);
    }
    const actualTopLevel = [...found.objectId]
      .filter((p) => !p.startsWith('(sub:'))
      .sort();
    expect(actualTopLevel).toEqual([...expected].sort());
    expect(expected.size).toBe(144); // +1 return_requests.renew_group_id (giao lại, 31/12/2026), +1 packing_procedures.warehouse_id, +2 packing_reconfigure_proposals.decided_by/last_group_id, +1 packing_plans.parcels.order_rule.feedback_id, +1 packing_plans.edited_from_plan_id, +1 packing_procedures.updated_by (AOFP-772, 27/12/2026), +1 stock_lots.origin_lots.lot_id (26/12/2026), +3 orders.resend_root_order_id, shipments.carrier_parcels.losses.order_id/resend_group_id (kiện mất, 23/12/2026), +1 packing_plans.parcels.slip_printed_by (AOFP-474, 09/12/2026), +4 packing_guide_feedback.plan_id/order_group_id/submitted_by/reviewed_by (AOFP-489, 09/12/2026), −1 shipments.shipper_id (bỏ shop tự giao, 01/12/2026), +2 packaging_movements.warehouse_id, packaging_stocks.warehouse_id (AOFP-373, 01/12/2026), +1 packaging_materials.model_id (AOFP-352, 27/11/2026), +3 product_master.model_id, product_models.created_by/updated_by (AOFP-352, 27/11/2026), +2 order_groups.missing_report.reporter_id/warehouse_id (AOFP-329, 19/11/2026), +1 ai_settings.updated_by (13/11/2026), +1 role_permissions.updated_by (12/11/2026), +2 stock_receipts.ocr_scan_id, packaging_movements.ocr_scan_id (11/11/2026), +1 device_tokens.user_id (10/11/2026), +5 packing_plans.parcels.guide.rating.by, packing_guide_logs.plan_id/order_group_id, packing_guide_examples.plan_id/rated_by (05/11/2026), +1 packing_plans.parcels.placements.order_id (AOFP-224, 31/10/2026; mảng order_ids kiểu [ObjectId] không nằm trong lần quét này), +1 shipments.shipper_id (29/10/2026), +2 order_groups.split_from_group_id/merged_into_group_id (23/10/2026), +2 activity_logs.order_group_id/entity_id (23/10/2026), +1 marketplace_status_outbox.order_id (22/10/2026 tối), +1 marketplace_shops.disconnected_by (22/10/2026), +3 stock_reservations.warehouse_id, stock_reservation_totals.warehouse_id, order_groups.warehouse_id (21/10/2026 tối), +1 packing_plans.parcels.box_source_override.by (21/10/2026), +1 return_requests.source_order_id, +1 marketplace_status_outbox.return_request_id, +2 storefront_return_requests.customer_id/order_id, +1 storefront_order_events.order_id, +2 marketplace_status_outbox.order_group_id/shipment_id (20/10/2026)
    // 91 trước đó: // +10 lô hàng/phiếu nhập, +1 order_sync_settings.updated_by (15/10/2026); // +1 order_groups.manual_link_id (13/10/2026); +2 shipments.carrier_parcels.order_id, carrier_webhook_events.shipment_id (14/10/2026)
  });
});
