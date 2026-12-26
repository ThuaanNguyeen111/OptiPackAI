import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';
import { DEFAULT_MATERIAL_RULES } from '../packaging/engine/material-selector';
import { sampleBoxes, shoebox, sunglasses, tee } from '../packaging/engine/scenarios/order-scenarios';
import type { MailerSpec, MaterialPlanning } from '../packaging/engine/types';
import { ORD_GROUP_ERROR_CODES } from '../order-groups/order-groups.errors';
import { DEFAULT_CHARGE_RULE } from './solver';
import { PackingEstimateService } from './packing-estimate.service';
import { DEFAULT_PACKING_SETTINGS } from './packing-settings.service';

jest.setTimeout(60_000);

const MAILER: MailerSpec = { code: 'MAILER-25X35', name: 'Túi 25×35', width_mm: 250, length_mm: 350, tare_g: 8, max_load_g: 3000, price_vnd: 800 };
const MATERIALS: MaterialPlanning = {
  catalog: [
    { code: 'FOAM', name: 'Góc xốp', type: 'foam_corner', unit: 'cái', weight_g_per_unit: 5, price_vnd_per_unit: 300 },
    { code: 'BUBBLE', name: 'Xốp hơi', type: 'bubble_wrap', unit: 'tấm', weight_g_per_unit: 10, price_vnd_per_unit: 800 },
  ],
  rules: DEFAULT_MATERIAL_RULES,
};
const BAGS = [{ code: 'ZIP-M', name: 'Túi zip M', width_mm: 300, length_mm: 400, price_vnd: 500 }];

/** Hồ sơ product_master tối thiểu từ một món mẫu của bộ giải. */
function product(id: string, item: ReturnType<typeof tee>, ready = true): Record<string, unknown> {
  return {
    _id: { toString: () => id },
    seller_sku: item.sku,
    packaging_profile_status: ready ? 'ready' : 'needs_measurement',
    is_fragile: item.is_fragile,
    dimension: { package_length_cm: item.length_cm, package_width_cm: item.width_cm, package_height_cm: item.height_cm, package_weight_kg: item.weight_kg },
    orientation_rule: item.orientation_rule,
    max_stack_load_kg: item.max_stack_load_kg,
    product_category: item.product_category,
    zip_bag_code: item.zip_bag_code ?? null,
    can_fold_in_half: item.can_fold_in_half,
    outer_requirement: item.outer_requirement ?? null,
  };
}

describe('PackingEstimateService (AOFP-763)', () => {
  let products: Record<string, unknown>[];
  let allocate: jest.Mock;
  let availability: jest.Mock;

  function make(): PackingEstimateService {
    const lean = { select: () => ({ lean: () => Promise.resolve(products) }) };
    return new PackingEstimateService(
      { resolveChargeRule: () => Promise.resolve(DEFAULT_CHARGE_RULE) } as never,
      { findOrderGroupById: () => Promise.resolve({ platform: 'lazada' }), allocatePickedItemsToOrders: allocate } as never,
      {
        listActiveSpecs: () => Promise.resolve(sampleBoxes()),
        listActiveMailerSpecs: () => Promise.resolve([MAILER]),
        listAvailability: availability,
      } as never,
      { planningData: () => Promise.resolve(MATERIALS) } as never,
      { list: () => Promise.resolve(BAGS) } as never,
      { get: () => Promise.resolve({ ...DEFAULT_PACKING_SETTINGS }) } as never,
      { find: () => lean } as never,
    );
  }

  beforeEach(() => {
    products = [];
    allocate = jest.fn();
    availability = jest.fn(() => Promise.resolve(new Map(sampleBoxes().map((b) => [b.code, { onHand: 5, reserved: 0, available: 5, reorderLevel: 0 }]))));
  });

  it('một áo thun: đi túi niêm phong, có túi zip tính tiền, tổng bằng tổng các khoản', async () => {
    products = [product('a', tee(1))];
    const estimate = await make().estimateProducts([{ productId: 'a', quantity: 1 }]);
    expect(estimate.notReady).toEqual([]);
    expect(estimate.parcelCount).toBe(1);
    const [parcel] = estimate.parcels;
    expect(parcel?.boxKind).toBe('mailer');
    expect(parcel?.lines.map((l) => [l.kind, l.code, l.quantity, l.costVnd])).toEqual([
      ['mailer', 'MAILER-25X35', 1, 800],
      ['zip_bag', 'ZIP-M', 1, 500],
    ]);
    expect(parcel?.reasons).toEqual(['mailer', 'zip_bag']);
    expect(estimate.totalVnd).toBe(1300);
    expect(parcel?.items).toEqual([{ sku: 'TEE', quantity: 1 }]);
  });

  it('món dễ vỡ: bắt buộc thùng, có vật tư chống sốc, không dùng túi', async () => {
    products = [product('g', sunglasses(1))];
    const estimate = await make().estimateProducts([{ productId: 'g', quantity: 1 }]);
    const [parcel] = estimate.parcels;
    expect(parcel?.boxKind).toBe('box');
    expect(parcel?.reasons).toContain('fragile');
    expect(parcel?.lines.some((l) => l.kind === 'material' && l.code === 'BUBBLE')).toBe(true);
    expect(parcel?.costVnd).toBe(parcel?.lines.reduce((sum, l) => sum + l.costVnd, 0));
    expect(parcel?.billableWeightG).toBeGreaterThan(0);
  });

  it('SKU chưa đo: trả notReady, không giải, không ném lỗi', async () => {
    products = [product('a', tee(1)), product('s', shoebox(1), false)];
    const estimate = await make().estimateProducts([
      { productId: 'a', quantity: 1 },
      { productId: 's', quantity: 1 },
    ]);
    expect(estimate).toEqual({ parcelCount: 0, totalVnd: 0, parcels: [], notReady: ['SHOE'], unplaced: [] });
  });

  it('sản phẩm không tồn tại → 404 có mã lỗi riêng', async () => {
    products = [];
    await expect(make().estimateProducts([{ productId: 'x', quantity: 1 }])).rejects.toMatchObject({
      errorCode: 'PACKING_ESTIMATE_PRODUCT_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
    });
  });

  it('nhóm đơn: chia theo số ĐẶT từng đơn, mỗi đơn một bài như kế hoạch thật', async () => {
    allocate.mockResolvedValue([
      { order_id: 'o1', platform_order_id: 'P1', recipient_name: null, recipient_phone: null, consolidation_key: null, items: [tee(1)] },
      { order_id: 'o2', platform_order_id: 'P2', recipient_name: null, recipient_phone: null, consolidation_key: null, items: [shoebox(1)] },
    ]);
    const estimate = await make().estimateGroup('g1');
    expect(allocate).toHaveBeenCalledWith('g1', 'ordered');
    expect(availability).toHaveBeenCalledWith({ groupId: 'g1' });
    expect(estimate.parcelCount).toBe(2);
    expect(estimate.parcels.map((p) => p.items)).toEqual([[{ sku: 'TEE', quantity: 1 }], [{ sku: 'SHOE', quantity: 1 }]]);
    expect(estimate.totalVnd).toBe(estimate.parcels.reduce((sum, p) => sum + p.costVnd, 0));
  });

  it('nhóm có SKU chưa đo: lỗi của order-groups đổi thành notReady', async () => {
    allocate.mockRejectedValue(
      new AppException(ORD_GROUP_ERROR_CODES.PACKAGING_PROFILE_NOT_READY, 'chưa đo', HttpStatus.UNPROCESSABLE_ENTITY, { skus: ['A', 'B'] }),
    );
    expect((await make().estimateGroup('g1')).notReady).toEqual(['A', 'B']);
    allocate.mockRejectedValue(new Error('lỗi khác'));
    await expect(make().estimateGroup('g1')).rejects.toThrow('lỗi khác');
  });
});
