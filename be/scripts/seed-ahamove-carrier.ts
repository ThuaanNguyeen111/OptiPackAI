import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppModule } from '../src/app.module';
import {
  ShippingCarrier,
  ShippingCarrierDocument,
} from '../src/modules/shipping/schemas/shipping-carrier.schema';
import { AHAMOVE_CARRIER_CODE } from '../src/modules/carriers/carrier-registry';

/**
 * ===================================================================
 * 01/12/2026 — thêm hãng AHAMOVE kiểu 'live' vào danh mục hãng (giao hỏa tốc)
 * ===================================================================
 * Nhóm đơn hỏa tốc (khách AURELLE chọn, hẹn 3 giờ) chỉ giao qua Ahamove; nhóm thường đi GHN.
 * Cước + tạo đơn lấy từ API Ahamove STAGING (hoặc mock khi chưa có token — AHAMOVE_MODE).
 *
 *   cd be
 *   npx ts-node -r dotenv/config scripts/seed-ahamove-carrier.ts
 *
 * Chạy lại an toàn: có rồi thì cập nhật tên/dịch vụ/kind, không tạo trùng.
 * ===================================================================
 */
const AHAMOVE_CARRIER = {
  code: AHAMOVE_CARRIER_CODE,
  name: 'Ahamove (giao hỏa tốc)',
  kind: 'live' as const,
  // Chỉ để HIỂN THỊ cân quy đổi trên báo giá — phí thật do Ahamove tính theo quãng đường.
  volumetric_divisor: 6000,
  weight_step_g: 1000,
  is_sample: false,
  is_active: true,
  services: [
    {
      code: 'BIKE',
      name: 'Ahamove — Siêu tốc (xe máy, nội thành)',
      eta_min_days: 0,
      eta_max_days: 0,
      bands: [],
      extra_price_vnd_per_500g: 0,
      carrier_service_type_id: null,
    },
  ],
};

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const model = app.get<Model<ShippingCarrierDocument>>(getModelToken(ShippingCarrier.name));
  const existing = await model.findOne({ code: AHAMOVE_CARRIER.code });
  if (existing) {
    await model.updateOne(
      { _id: existing._id },
      { $set: { name: AHAMOVE_CARRIER.name, kind: AHAMOVE_CARRIER.kind, services: AHAMOVE_CARRIER.services, is_sample: false, is_active: true, weight_step_g: AHAMOVE_CARRIER.weight_step_g } },
    );
    console.log(`= ${AHAMOVE_CARRIER.code} đã có — cập nhật dịch vụ BIKE, kind=live`);
  } else {
    await model.create(AHAMOVE_CARRIER);
    console.log(`+ Đã tạo hãng ${AHAMOVE_CARRIER.code} (kind=live, dịch vụ BIKE)`);
  }
  await app.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
