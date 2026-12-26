import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { StorefrontSalePriceService, suggestedPrice } from './storefront-sale-price.service';
import { CatalogService } from './catalog.service';
import { AurelleWebhookPublisher } from './aurelle-webhook.publisher';
import { Category, CategoryDocument } from '../categories/schemas/category.schema';
import { Color, ColorDocument } from '../master-skus/schemas/color.schema';
import { buildMasterSkuCode } from '../master-skus/master-skus.service';
import { SaveAdminCategoryDto, SaveAdminProductDto } from './dto/storefront-admin.dto';
import {
  StorefrontCategory, StorefrontCategoryDocument, StorefrontInventoryStock, StorefrontInventoryStockDocument,
  StorefrontProduct, StorefrontProductDocument, StorefrontProductVariant, StorefrontProductVariantDocument,
} from './schemas/storefront.schema';

type CatalogProduct = Awaited<ReturnType<CatalogService['shape']>>;

/** Giá nhập và giá gợi ý, chỉ có ở API quản trị. */
export interface VariantSalePrice {
  /** Giá nhập của lô mới nhất; null = chưa nhập lô nào có giá. */
  importCostVnd: number | null;
  importCostEstimated: boolean;
  suggestedPrice: number | null;
}

export type AdminCatalogProduct = Omit<CatalogProduct, 'variants'> & { variants: (CatalogProduct['variants'][number] & VariantSalePrice)[] };

/** 22/10/2026 — lựa chọn để ghép SKU theo quy tắc OptiPack trên form Admin website. */
export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  skuCategoryCode: string | null;
  productCount: number;
}

export interface SkuOptions {
  rule: string;
  categories: { code: string; name: string; parentCode: string | null; sizes: string[] }[];
  colors: { code: string; name: string; hex: string | null }[];
}

/**
 * 08/11/2026 — chuẩn hoá nhãn size biến thể giống Master SKU: bỏ khoảng trắng thừa, bỏ chữ
 * "size" ở đầu, viết hoa ("m" / "Size M" / " size  xl " → "M" / "XL"). Rỗng → null.
 */
export function normalizeSizeLabel(raw: string | null | undefined): string | null {
  const cleaned = (raw ?? '').trim().replace(/^size\s*/i, '').replace(/\s+/g, ' ').toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Ảnh sản phẩm hợp lệ: ảnh mẫu `/kaira-assets/images/...`, ảnh tải lên `/storefront/images/<id>`, hoặc link http(s).
 * 10/12/2026 — thêm `/storefront/images/<id>`: từ AOFP-374 (01/12) website lưu link ảnh TƯƠNG ĐỐI (và script
 * migrate-storefront-image-urls đổi link cũ sang tương đối) nhưng chỗ kiểm tra này chưa nhận → mọi sản phẩm có ảnh
 * tải lên bấm "Lưu sản phẩm" đều 400 "Ảnh sản phẩm phải là đường dẫn ảnh hợp lệ".
 */
export function isAllowedProductImageUrl(url: string): boolean {
  if (/^\/kaira-assets\/images\/[a-zA-Z0-9_.-]+$/.test(url)) return true;
  if (/^\/storefront\/images\/[a-f0-9]{24}$/.test(url)) return true;
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

@Injectable()
export class StorefrontAdminService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(StorefrontProduct.name) private readonly products: Model<StorefrontProductDocument>,
    @InjectModel(StorefrontProductVariant.name) private readonly variants: Model<StorefrontProductVariantDocument>,
    @InjectModel(StorefrontInventoryStock.name) private readonly stocks: Model<StorefrontInventoryStockDocument>,
    @InjectModel(StorefrontCategory.name) private readonly categories: Model<StorefrontCategoryDocument>,
    private readonly catalog: CatalogService,
    // 22/10/2026 — danh mục cấp 2 + màu của OptiPack (nguồn quy tắc SKU) và webhook báo SKU mới.
    @InjectModel(Category.name) private readonly skuCategories: Model<CategoryDocument>,
    @InjectModel(Color.name) private readonly skuColors: Model<ColorDocument>,
    @Optional() private readonly publisher?: AurelleWebhookPublisher,
    @Optional() private readonly salePrice?: StorefrontSalePriceService,
  ) {}

  /** 22/10/2026 — danh mục cấp 2 đang dùng (kèm thang size) + màu đang dùng của OptiPack. */
  async skuOptions(): Promise<SkuOptions> {
    const [categories, colors] = await Promise.all([
      this.skuCategories.find({ level: 2, is_active: true }).sort({ code: 1 }).lean(),
      this.skuColors.find({ is_active: true }).sort({ code: 1 }).lean(),
    ]);
    return {
      rule: '{DANH MỤC CẤP 2}-{SỐ MẪU 3 SỐ}-{MÀU}-{SIZE}, VD ATHUN-005-DEN-M',
      categories: categories.map((c) => ({ code: c.code, name: c.name, parentCode: c.parent_code, sizes: c.size_scale })),
      colors: colors.map((c) => ({ code: c.code, name: c.name, hex: c.hex })),
    };
  }

  private objectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Mã sản phẩm không hợp lệ');
    return new Types.ObjectId(id);
  }

  async list(): Promise<AdminCatalogProduct[]> {
    const [products, categories] = await Promise.all([
      this.products.find({ deleted_at: null }).sort({ created_at: -1 }),
      this.categories.find().lean(),
    ]);
    const categoryNames = new Map(categories.map((category) => [category._id.toString(), category.name]));
    return this.withSalePrice(await Promise.all(products.map((product) => this.catalog.shape(
      product, categoryNames.get(product.category_id?.toString() ?? ''), true,
    ))));
  }

  /** Gắn giá nhập mới nhất và giá bán gợi ý. Làm ở đây chứ không ở CatalogService để API khách không thể trả nhầm giá nhập. */
  private async withSalePrice(products: CatalogProduct[]): Promise<AdminCatalogProduct[]> {
    const [settings, costs] = await Promise.all([
      this.salePrice?.settings(),
      this.salePrice?.latestCosts(products.flatMap((product) => product.variants.map((variant) => variant.sku))),
    ]);
    return products.map((product) => ({
      ...product,
      variants: product.variants.map((variant) => {
        const cost = costs?.get(variant.sku);
        const importCostVnd = cost?.unitCostVnd ?? null;
        return {
          ...variant, importCostVnd, importCostEstimated: cost?.estimated ?? false,
          suggestedPrice: suggestedPrice(importCostVnd, variant.markupPercent ?? settings?.markupPercent ?? null),
        };
      }),
    }));
  }

  async findOne(id: string): Promise<AdminCatalogProduct> {
    const product = await this.products.findOne({ _id: this.objectId(id), deleted_at: null });
    if (!product) throw new NotFoundException('Không tìm thấy sản phẩm');
    const category = product.category_id ? await this.categories.findById(product.category_id).lean() : null;
    const [shaped] = await this.withSalePrice([await this.catalog.shape(product, category?.name, true)]);
    if (!shaped) throw new NotFoundException('Không tìm thấy sản phẩm');
    return shaped;
  }

  private validate(dto: SaveAdminProductDto): void {
    if (!dto.name.trim()) throw new BadRequestException('Tên sản phẩm không được để trống');
    const images = [dto.thumbnailUrl, ...dto.galleryImages];
    if (images.some((url) => !isAllowedProductImageUrl(url))) throw new BadRequestException('Ảnh sản phẩm phải là đường dẫn ảnh hợp lệ');
    const ids = dto.variants.flatMap((variant) => variant.id ? [variant.id] : []);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Biến thể bị lặp');
  }

  async save(dto: SaveAdminProductDto, id?: string): Promise<AdminCatalogProduct> {
    this.validate(dto);
    if (!id && dto.variants.some((variant) => variant.id)) {
      throw new BadRequestException('Sản phẩm mới không được dùng biến thể đã tồn tại');
    }
    const productId = id ? this.objectId(id) : new Types.ObjectId();
    const createdSkus: string[] = [];
    try {
      await this.connection.transaction(async (session) => {
        const product = id
          ? await this.products.findOne({ _id: productId, deleted_at: null }).session(session)
          : new this.products({
            _id: productId,
            slug: `${dto.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
              .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100) || 'san-pham'}-${productId.toHexString()}`,
          });
        if (!product) throw new NotFoundException('Không tìm thấy sản phẩm');
        if (dto.categoryId) {
          const category = await this.categories.findOne({ _id: dto.categoryId, is_active: true }).session(session).lean();
          if (!category) throw new BadRequestException('Danh mục không tồn tại hoặc đã bị ẩn');
          // 22/10/2026 — danh mục website đã nối danh mục OptiPack → phần đầu SKU phải trùng.
          const linked = category.sku_category_code;
          if (linked && !dto.skuCategoryCode && !product.sku_category_code) dto.skuCategoryCode = linked;
          const effective = dto.skuCategoryCode ?? product.sku_category_code ?? null;
          if (linked && effective && effective !== linked) {
            throw new BadRequestException(`Danh mục "${category.name}" ứng với mã OptiPack ${linked} — mã SKU của sản phẩm đang là ${effective}. Chọn đúng danh mục hoặc đúng mã.`);
          }
        }

        const existing = await this.variants.find({ product_id: productId, is_active: true }).session(session);
        const existingById = new Map(existing.map((variant) => [variant.id, variant]));
        const keptIds = dto.variants.flatMap((variant) => variant.id ? [variant.id] : []);
        if (keptIds.some((variantId) => !existingById.has(variantId))) {
          throw new BadRequestException('Biến thể không thuộc sản phẩm hoặc đã bị xóa');
        }
        const defaultId = existing.find((variant) => variant.is_default && keptIds.includes(variant.id))?.id;
        const rule = await this.resolveSkuRule(dto, product, existing, session);
        product.set({
          sku_category_code: rule.categoryCode,
          sku_model_no: rule.modelNo,
          name: dto.name.trim(), description: dto.description, category_id: dto.categoryId ?? null,
          thumbnail_url: dto.thumbnailUrl,
          gallery_images: [...new Set([dto.thumbnailUrl, ...dto.galleryImages])],
          status: dto.status, is_featured: dto.isFeatured,
        });
        await product.save({ session });

        const seenSkus = new Set<string>();
        for (const [index, input] of dto.variants.entries()) {
          let variant: StorefrontProductVariantDocument | undefined;
          let color: string | null;
          let size: string | null;
          if (input.id) {
            variant = existingById.get(input.id);
            if (!variant) throw new BadRequestException('Biến thể không hợp lệ');
            if (variant.sku_color_code) {
              // 22/10/2026 — SKU theo quy tắc đã cố định: màu/size là một phần của mã, không đổi được.
              const wantSize = normalizeSizeLabel(input.size);
              if ((input.colorCode && input.colorCode !== variant.sku_color_code) || (wantSize && wantSize !== variant.size)) {
                throw new BadRequestException(`Biến thể ${variant.sku}: màu/size nằm trong SKU nên không đổi được — thêm biến thể mới với màu/size khác.`);
              }
              color = variant.color;
              size = variant.size;
            } else {
              color = input.color?.trim() ?? null;
              size = normalizeSizeLabel(input.size);
            }
          } else {
            // 22/10/2026 — biến thể MỚI: SKU bắt buộc theo quy tắc OptiPack.
            const built = this.buildRuleSku(rule, input, index);
            if (seenSkus.has(built.sku)) throw new BadRequestException(`Biến thể ${String(index + 1)} trùng SKU ${built.sku} với dòng khác.`);
            seenSkus.add(built.sku);
            const taken = await this.variants.findOne({ sku: built.sku }).session(session);
            if (taken && !taken.product_id.equals(productId)) {
              // 22/10/2026 — SKU thuộc sản phẩm ĐÃ XOÁ → cho sản phẩm mới dùng lại (chuyển biến thể sang):
              // giữ nguyên tồn và liên kết kho bên OptiPack (cùng mã). Sản phẩm cũ còn bán → vẫn chặn.
              const ownerAlive = await this.products.exists({ _id: taken.product_id, deleted_at: null }).session(session);
              if (ownerAlive || taken.is_active) {
                throw new ConflictException(`SKU ${built.sku} đang dùng cho sản phẩm khác — sửa sản phẩm đó hoặc đổi số mẫu.`);
              }
              taken.set({ product_id: productId });
            }
            if (taken?.is_active) throw new ConflictException(`SKU ${built.sku} đã có trong sản phẩm này.`);
            // Biến thể đã bỏ trước đó cùng mã → dùng lại (giữ liên kết tồn/kệ bên OptiPack).
            variant = taken ?? new this.variants({ product_id: productId, sku: built.sku });
            variant.set({ is_active: true, sku_color_code: built.colorCode });
            color = built.colorName;
            size = built.size;
            createdSkus.push(built.sku);
          }
          variant.set({
            color, size,
            variant_name: [color, size].filter(Boolean).join(' / ') || 'Mặc định',
            price: input.price, is_default: defaultId ? variant.id === defaultId : index === 0,
          });
          // 22/10/2026 — kích thước kiện (undefined = giữ nguyên, null = xoá).
          if (input.markupPercent !== undefined) variant.set('markup_percent', input.markupPercent);
          if (input.weightKg !== undefined) variant.set('weight_kg', input.weightKg);
          if (input.lengthCm !== undefined) variant.set('length_cm', input.lengthCm);
          if (input.widthCm !== undefined) variant.set('width_cm', input.widthCm);
          if (input.heightCm !== undefined) variant.set('height_cm', input.heightCm);
          await variant.save({ session });
          // (21/10/2026, phương án A) Tồn của SKU đã nối kho OptiPack do OptiPack đẩy sang —
          // bỏ qua số Admin nhập, tránh 2 nơi cùng sửa rồi ghi đè lẫn nhau.
          if (variant.stock_source === 'optipack') continue;
          const stock = await this.stocks.findOne({ variant_id: variant._id, warehouse_id: null }).session(session);
          if (input.quantityOnHand < (stock?.reserved_quantity ?? 0)) {
            throw new BadRequestException(`Tồn kho ${variant.sku} không được thấp hơn số lượng đang giữ chỗ`);
          }
          await this.stocks.updateOne(
            { variant_id: variant._id, warehouse_id: null },
            { $set: { quantity_on_hand: input.quantityOnHand }, $setOnInsert: { reserved_quantity: 0, reorder_level: 0 } },
            { upsert: true, session, runValidators: true },
          );
        }
        await this.variants.updateMany(
          { product_id: productId, _id: { $in: existing.filter((variant) => !keptIds.includes(variant.id)).map((variant) => variant._id) } },
          { $set: { is_active: false, is_default: false } }, { session },
        );
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 11000) {
        throw new ConflictException('Slug hoặc SKU đã tồn tại, vui lòng thử lại');
      }
      throw error;
    }
    // 22/10/2026 — báo đối tác (OptiPack) kéo hồ sơ SKU mới ngay → tự nối SKU nội bộ cùng mã.
    // 22/10/2026 (tối) — báo MỌI SKU đang bán của sản phẩm mỗi lần lưu (không chỉ biến thể mới):
    // bấm Lưu lại là cách đồng bộ lại với OptiPack khi lần trước webhook bị lỡ.
    const activeSkus = (await this.variants.find({ product_id: productId, is_active: true }).select('sku').lean()).map((v) => v.sku);
    const toNotify = [...new Set([...createdSkus, ...activeSkus])];
    if (toNotify.length > 0) this.publisher?.notifyProductsChanged(toNotify);
    return this.findOne(productId.toHexString());
  }

  /**
   * 22/10/2026 — Danh mục cấp 2 + số mẫu của sản phẩm (phần đầu SKU). Lấy từ form, không có
   * thì dùng giá trị đã lưu. Đã có biến thể theo quy tắc thì KHOÁ (đổi sẽ làm 2 nhóm mã khác nhau).
   */
  private async resolveSkuRule(
    dto: SaveAdminProductDto,
    product: StorefrontProductDocument,
    existing: StorefrontProductVariantDocument[],
    session: ClientSession,
  ): Promise<{ categoryCode: string | null; modelNo: number | null; sizes: string[]; colors: Map<string, string> }> {
    const categoryCode = dto.skuCategoryCode ?? product.sku_category_code ?? null;
    const modelNo = dto.skuModelNo ?? product.sku_model_no ?? null;
    const hasRuleVariants = existing.some((v) => v.sku_color_code)
      || (await this.variants.exists({ product_id: product._id, sku_color_code: { $ne: null } }).session(session)) !== null;
    if (hasRuleVariants && (categoryCode !== product.sku_category_code || modelNo !== product.sku_model_no)) {
      throw new BadRequestException(
        `Danh mục/số mẫu SKU đã khoá (${String(product.sku_category_code)}-${String(product.sku_model_no ?? '').padStart(3, '0')}) vì sản phẩm đã có biến thể theo mã OptiPack.`,
      );
    }
    const needsRule = dto.variants.some((v) => !v.id);
    if (!needsRule) return { categoryCode, modelNo, sizes: [], colors: new Map() };
    if (!categoryCode || !modelNo) {
      throw new BadRequestException('Chọn danh mục OptiPack và số mẫu trước khi thêm biến thể — SKU phải theo quy tắc OptiPack (VD ATHUN-005-DEN-M).');
    }
    const category = await this.skuCategories.findOne({ code: categoryCode, level: 2, is_active: true }).session(session).lean();
    if (!category) throw new BadRequestException(`Danh mục "${categoryCode}" không phải danh mục cấp 2 đang dùng của OptiPack.`);
    const codes = [...new Set(dto.variants.flatMap((v) => (!v.id && v.colorCode ? [v.colorCode] : [])))];
    const colors = await this.skuColors.find({ code: { $in: codes }, is_active: true }).session(session).lean();
    return { categoryCode, modelNo, sizes: category.size_scale, colors: new Map(colors.map((c) => [c.code, c.name])) };
  }

  /** 22/10/2026 — ghép SKU biến thể mới theo quy tắc OptiPack; màu và size phải có trong danh mục OptiPack. */
  private buildRuleSku(
    rule: { categoryCode: string | null; modelNo: number | null; sizes: string[]; colors: Map<string, string> },
    input: SaveAdminProductDto['variants'][number],
    index: number,
  ): { sku: string; colorCode: string; colorName: string; size: string } {
    if (!rule.categoryCode || !rule.modelNo) throw new BadRequestException('Thiếu danh mục / số mẫu SKU.');
    const colorName = input.colorCode ? rule.colors.get(input.colorCode) : undefined;
    if (!input.colorCode || !colorName) {
      throw new BadRequestException(`Biến thể ${String(index + 1)}: chọn màu trong danh mục màu OptiPack.`);
    }
    const size = normalizeSizeLabel(input.size) ?? '';
    if (!rule.sizes.includes(size)) {
      throw new BadRequestException(`Biến thể ${String(index + 1)}: size phải thuộc thang size của ${rule.categoryCode} (${rule.sizes.join(', ')}).`);
    }
    return {
      sku: buildMasterSkuCode({ category_code: rule.categoryCode, model_no: rule.modelNo, color_code: input.colorCode, size }),
      colorCode: input.colorCode,
      colorName,
      size,
    };
  }

  // ------------------------------------------------ danh mục website (22/10/2026)

  async listCategories(): Promise<AdminCategory[]> {
    const [rows, counts] = await Promise.all([
      this.categories.find().sort({ sort_order: 1, name: 1 }).lean(),
      this.products.aggregate<{ _id: Types.ObjectId | null; n: number }>([
        { $match: { deleted_at: null } },
        { $group: { _id: '$category_id', n: { $sum: 1 } } },
      ]),
    ]);
    const countBy = new Map(counts.map((c) => [String(c._id), c.n]));
    return rows.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      slug: c.slug,
      description: c.description,
      parentId: c.parent_id?.toString() ?? null,
      sortOrder: c.sort_order,
      isActive: c.is_active,
      skuCategoryCode: c.sku_category_code ?? null,
      productCount: countBy.get(c._id.toString()) ?? 0,
    }));
  }

  async saveCategory(dto: SaveAdminCategoryDto, id?: string): Promise<AdminCategory> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Tên danh mục không được để trống');
    const categoryId = id ? this.objectId(id) : new Types.ObjectId();
    const doc = id
      ? await this.categories.findById(categoryId)
      : new this.categories({
        _id: categoryId,
        slug: `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
          .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'danh-muc'}-${categoryId.toHexString().slice(-6)}`,
      });
    if (!doc) throw new NotFoundException('Không tìm thấy danh mục');
    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === categoryId.toHexString()) throw new BadRequestException('Danh mục không thể là cha của chính nó');
      if (!await this.categories.exists({ _id: dto.parentId })) throw new BadRequestException('Danh mục cha không tồn tại');
    }
    if (dto.skuCategoryCode !== undefined && dto.skuCategoryCode !== null) {
      const ok = await this.skuCategories.exists({ code: dto.skuCategoryCode, level: 2, is_active: true });
      if (!ok) throw new BadRequestException(`"${dto.skuCategoryCode}" không phải danh mục cấp 2 đang dùng của OptiPack.`);
      // Đổi liên kết khi đã có sản phẩm mang mã khác → lệch SKU, chặn.
      if (id) {
        const clash = await this.products.exists({
          category_id: categoryId, deleted_at: null,
          sku_category_code: { $nin: [null, dto.skuCategoryCode] },
        });
        if (clash) throw new ConflictException('Danh mục đang có sản phẩm mang mã OptiPack khác — chuyển các sản phẩm đó sang danh mục khác trước.');
      }
    }
    doc.set({
      name,
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.parentId !== undefined && { parent_id: dto.parentId ? new Types.ObjectId(dto.parentId) : null }),
      ...(dto.sortOrder !== undefined && { sort_order: dto.sortOrder }),
      ...(dto.isActive !== undefined && { is_active: dto.isActive }),
      ...(dto.skuCategoryCode !== undefined && { sku_category_code: dto.skuCategoryCode }),
    });
    await doc.save();
    const all = await this.listCategories();
    const saved = all.find((c) => c.id === categoryId.toHexString());
    if (!saved) throw new NotFoundException('Không tìm thấy danh mục');
    return saved;
  }

  /** Ẩn danh mục (không xoá cứng — đơn/sản phẩm cũ vẫn tham chiếu). Còn sản phẩm đang bán thì chặn. */
  async removeCategory(id: string): Promise<{ message: string }> {
    const categoryId = this.objectId(id);
    const used = await this.products.exists({ category_id: categoryId, deleted_at: null, status: 'active' });
    if (used) throw new ConflictException('Danh mục còn sản phẩm đang bán — chuyển hoặc ẩn sản phẩm trước.');
    const updated = await this.categories.updateOne({ _id: categoryId }, { $set: { is_active: false } });
    if (updated.matchedCount === 0) throw new NotFoundException('Không tìm thấy danh mục');
    return { message: 'Đã ẩn danh mục' };
  }

  async remove(id: string): Promise<{ message: string }> {
    const productId = this.objectId(id);
    await this.connection.transaction(async (session) => {
      const product = await this.products.findOneAndUpdate(
        { _id: productId, deleted_at: null },
        { $set: { deleted_at: new Date(), status: 'hidden' } }, { session },
      );
      if (!product) throw new NotFoundException('Không tìm thấy sản phẩm');
      await this.variants.updateMany(
        { product_id: productId }, { $set: { is_active: false, is_default: false } }, { session },
      );
    });
    return { message: 'Đã xóa sản phẩm' };
  }
}
