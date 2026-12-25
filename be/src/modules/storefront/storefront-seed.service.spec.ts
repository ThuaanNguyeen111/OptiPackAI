import { Types } from 'mongoose';
import type { Model } from 'mongoose';
import { toOpenApiProducts } from './aurelle-open-api.mapper';
import type {
  StorefrontCategoryDocument, StorefrontInventoryStockDocument, StorefrontProductDocument, StorefrontProductVariantDocument,
} from './schemas/storefront.schema';
import { StorefrontSeedService } from './storefront-seed.service';

interface Upsert { $setOnInsert: Record<string, unknown> }

/** Model giả chỉ ghi nhận dữ liệu được tạo mới. */
function fakeModel(): { created: Record<string, unknown>[]; model: object } {
  const created: Record<string, unknown>[] = [];
  const add = (_filter: unknown, update: Upsert): Promise<Record<string, unknown>> => {
    const doc = { _id: new Types.ObjectId(), ...update.$setOnInsert };
    created.push(doc);
    return Promise.resolve(doc);
  };
  return { created, model: { findOneAndUpdate: add, updateOne: add, exists: () => Promise.resolve(null) } };
}

describe('StorefrontSeedService', () => {
  it('gives every demo variant package dimensions so products/get returns package_* (TC-IT21)', async () => {
    const products = fakeModel();
    const variants = fakeModel();
    await new StorefrontSeedService(
      fakeModel().model as Model<StorefrontCategoryDocument>,
      products.model as Model<StorefrontProductDocument>,
      variants.model as Model<StorefrontProductVariantDocument>,
      fakeModel().model as Model<StorefrontInventoryStockDocument>,
    ).onModuleInit();

    const skus = toOpenApiProducts(
      products.created as unknown as Parameters<typeof toOpenApiProducts>[0],
      variants.created as unknown as Parameters<typeof toOpenApiProducts>[1],
      new Map(), new Map(),
    ).flatMap((product) => product.skus);

    expect(skus).toHaveLength(9);
    for (const sku of skus) {
      for (const value of [sku.package_length, sku.package_width, sku.package_height]) {
        expect(typeof value).toBe('string');
        expect(Number(value)).toBeGreaterThan(0);
      }
    }
    expect(skus.find((sku) => sku.SellerSku === 'ELB-TAN-ONE')).toMatchObject({ package_length: '28', package_width: '22', package_height: '10' });
  });
});
