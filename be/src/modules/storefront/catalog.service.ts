import { SF_ERROR_CODES, sfError } from './storefront.errors';
import { sellableQuantity } from './storefront-stock.util';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  StorefrontCategory,
  StorefrontCategoryDocument,
  StorefrontInventoryStock,
  StorefrontInventoryStockDocument,
  StorefrontProduct,
  StorefrontProductDocument,
  StorefrontProductVariant,
  StorefrontProductVariantDocument,
} from './schemas/storefront.schema';

@Injectable()
export class CatalogService {
  constructor(
    @InjectModel(StorefrontCategory.name)
    private readonly categoryModel: Model<StorefrontCategoryDocument>,
    @InjectModel(StorefrontProduct.name)
    private readonly productModel: Model<StorefrontProductDocument>,
    @InjectModel(StorefrontProductVariant.name)
    private readonly variantModel: Model<StorefrontProductVariantDocument>,
    @InjectModel(StorefrontInventoryStock.name)
    private readonly stockModel: Model<StorefrontInventoryStockDocument>,
  ) {}

  async shape(product: StorefrontProductDocument, categoryName?: string, admin = false) {
    const variants = await this.variantModel
      .find({ product_id: product._id, is_active: true })
      .lean();
    const stocks = await this.stockModel
      .find({ variant_id: { $in: variants.map((variant) => variant._id) } })
      .lean();
    const stockMap = new Map(stocks.map((stock) => [stock.variant_id.toString(), stock]));

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      categoryId: product.category_id?.toString() ?? null,
      categoryName: categoryName ?? null,
      thumbnailUrl: product.thumbnail_url,
      galleryImages: product.gallery_images,
      sizeChart: product.size_chart,
      sizeChartType: product.size_chart_type,
      sizeGuideNote: product.size_guide_note,
      status: product.status,
      isFeatured: product.is_featured,
      // 22/10/2026 — phần SKU theo quy tắc OptiPack (chỉ trang quản trị).
      ...(admin ? { skuCategoryCode: product.sku_category_code ?? null, skuModelNo: product.sku_model_no ?? null } : {}),
      variants: variants.map((variant) => ({
        id: variant._id.toString(),
        productId: product.id,
        sku: variant.sku,
        variantName: variant.variant_name,
        color: variant.color,
        size: variant.size,
        imageUrl: variant.image_url,
        price: variant.price,
        compareAtPrice: variant.compare_at_price,
        // 22/10/2026 — 0 khi SKU chưa do kho OptiPack quản (STOREFRONT_REQUIRE_OPTIPACK_STOCK)
        availableQuantity: sellableQuantity(variant, stockMap.get(variant._id.toString())),
        isDefault: variant.is_default,
        ...(admin ? {
          quantityOnHand: stockMap.get(variant._id.toString())?.quantity_on_hand ?? 0,
          reservedQuantity: stockMap.get(variant._id.toString())?.reserved_quantity ?? 0,
          // (21/10/2026) 'optipack' = tồn do kho OptiPack quản lý, Admin chỉ xem.
          stockSource: variant.stock_source ?? 'storefront',
          colorCode: variant.sku_color_code ?? null, // 22/10/2026 — null = biến thể cũ
          // 22/10/2026 — kích thước kiện (null = chưa nhập)
          weightKg: variant.weight_kg ?? null,
          lengthCm: variant.length_cm ?? null,
          widthCm: variant.width_cm ?? null,
          heightCm: variant.height_cm ?? null,
          stockSyncedAt: variant.stock_synced_at ?? null,
        } : {}),
      })),
    };
  }

  async list(store: string) {
    const [products, categories] = await Promise.all([
      this.productModel
        .find({ store_code: store, status: 'active', deleted_at: null })
        .sort({ is_featured: -1, created_at: -1 })
        .limit(100),
      this.categoryModel.find({ store_code: store, is_active: true }).lean(),
    ]);
    const categoryMap = new Map(categories.map((category) => [category._id.toString(), category.name]));

    return Promise.all(products.map((product) => this.shape(
      product,
      product.category_id ? categoryMap.get(product.category_id.toString()) : undefined,
    )));
  }

  async findBySlug(store: string, slug: string) {
    const product = await this.productModel.findOne({
      store_code: store,
      slug: slug.toLowerCase(),
      status: 'active',
      deleted_at: null,
    });

    if (!product) throw new NotFoundException(sfError(SF_ERROR_CODES.PRODUCT_NOT_FOUND, 'Không tìm thấy sản phẩm'));

    await this.productModel.updateOne(
      { _id: product._id },
      { $inc: { view_count: 1 } },
    );

    const category = product.category_id
      ? await this.categoryModel.findOne({ _id: product.category_id }).lean()
      : null;

    return this.shape(product, category?.name);
  }

  /** (09/10/2026) camelCase như sản phẩm — trước đây trả document thô (`_id`, `__v`, snake_case). */
  async categories(store: string): Promise<
    { id: string; name: string; slug: string; parentId: string | null; description: string; imageUrl: string; sortOrder: number }[]
  > {
    const rows = await this.categoryModel.find({ store_code: store, is_active: true }).sort({ sort_order: 1, name: 1 }).lean();
    return rows.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      slug: c.slug,
      parentId: c.parent_id ? c.parent_id.toString() : null,
      description: c.description,
      imageUrl: c.image_url,
      sortOrder: c.sort_order,
    }));
  }
}
