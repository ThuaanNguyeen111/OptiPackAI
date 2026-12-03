import { SF_ERROR_CODES, sfError } from './storefront.errors';
import { sellableQuantity } from './storefront-stock.util';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AddCartItemDto, SyncCartDto } from './dto/storefront.dto';
import {
  StorefrontCart,
  StorefrontCartDocument,
  StorefrontCartItem,
  StorefrontCartItemDocument,
  StorefrontInventoryStock,
  StorefrontInventoryStockDocument,
  StorefrontProduct,
  StorefrontProductDocument,
  StorefrontProductVariant,
  StorefrontProductVariantDocument,
} from './schemas/storefront.schema';

@Injectable()
export class StorefrontCartService {
  constructor(
    @InjectModel(StorefrontCart.name)
    private readonly cartModel: Model<StorefrontCartDocument>,
    @InjectModel(StorefrontCartItem.name)
    private readonly itemModel: Model<StorefrontCartItemDocument>,
    @InjectModel(StorefrontProductVariant.name)
    private readonly variantModel: Model<StorefrontProductVariantDocument>,
    @InjectModel(StorefrontProduct.name)
    private readonly productModel: Model<StorefrontProductDocument>,
    @InjectModel(StorefrontInventoryStock.name)
    private readonly stockModel: Model<StorefrontInventoryStockDocument>,
  ) {}

  private objectId(value: string) {
    if (!Types.ObjectId.isValid(value)) {
      throw new BadRequestException(sfError(SF_ERROR_CODES.VARIANT_INVALID, 'Mã biến thể không hợp lệ'));
    }

    return new Types.ObjectId(value);
  }

  private async getOrCreate(customerId: string) {
    const customerObjectId = this.objectId(customerId);

    return this.cartModel.findOneAndUpdate(
      { customer_id: customerObjectId, status: 'active' },
      {
        $setOnInsert: {
          customer_id: customerObjectId,
          status: 'active',
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  private async getAvailableQuantity(store: string, variantId: Types.ObjectId) {
    const [stock, variant] = await Promise.all([
      this.stockModel.findOne({ variant_id: variantId }).lean(),
      // Biến thể của shop khác = coi như không có (bán được 0).
      this.variantModel.findOne({ _id: variantId, store_code: store }).select('stock_source').lean(),
    ]);
    // 22/10/2026 — chỉ bán SKU có tồn do kho OptiPack quản
    return sellableQuantity(variant, stock);
  }

  async get(customerId: string) {
    const cart = await this.getOrCreate(customerId);
    const items = await this.itemModel.find({ cart_id: cart._id }).lean();
    const variantIds = items.map((item) => item.variant_id);
    const variants = await this.variantModel
      .find({ _id: { $in: variantIds }, is_active: true })
      .lean();
    const products = await this.productModel
      .find({
        _id: { $in: variants.map((variant) => variant.product_id) },
        status: 'active',
      })
      .lean();
    const stocks = await this.stockModel.find({ variant_id: { $in: variantIds } }).lean();

    const variantMap = new Map(variants.map((variant) => [variant._id.toString(), variant]));
    const productMap = new Map(products.map((product) => [product._id.toString(), product]));
    const stockMap = new Map(stocks.map((stock) => [stock.variant_id.toString(), stock]));

    return {
      id: cart.id,
      items: items.flatMap((item) => {
        const variant = variantMap.get(item.variant_id.toString());
        const product = variant ? productMap.get(variant.product_id.toString()) : undefined;

        if (!variant || !product) return [];

        const stock = stockMap.get(variant._id.toString());
        const availableQuantity = sellableQuantity(variant, stock);

        return [
          {
            variant: {
              id: variant._id.toString(),
              productId: product._id.toString(),
              sku: variant.sku,
              variantName: variant.variant_name,
              color: variant.color,
              size: variant.size,
              imageUrl: variant.image_url,
              price: variant.price,
              compareAtPrice: variant.compare_at_price,
              availableQuantity,
              isDefault: variant.is_default,
            },
            product: {
              id: product._id.toString(),
              name: product.name,
              slug: product.slug,
              thumbnailUrl: product.thumbnail_url,
            },
            quantity: item.quantity,
          },
        ];
      }),
    };
  }

  async add(store: string, customerId: string, dto: AddCartItemDto) {
    const variantId = this.objectId(dto.variant_id);
    const variant = await this.variantModel.findOne({ _id: variantId, store_code: store, is_active: true });

    if (!variant) throw new NotFoundException(sfError(SF_ERROR_CODES.VARIANT_NOT_FOUND, 'Không tìm thấy biến thể'));

    const availableQuantity = await this.getAvailableQuantity(store, variantId);
    const cart = await this.getOrCreate(customerId);
    const existing = await this.itemModel.findOne({
      cart_id: cart._id,
      variant_id: variantId,
    });
    const quantity = Math.min(
      availableQuantity,
      (existing?.quantity ?? 0) + dto.quantity,
    );

    if (quantity < 1) throw new BadRequestException(sfError(SF_ERROR_CODES.OUT_OF_STOCK, 'Sản phẩm đã hết hàng'));

    await this.itemModel.findOneAndUpdate(
      { cart_id: cart._id, variant_id: variantId },
      {
        $set: {
          product_id: variant.product_id,
          sku: variant.sku,
          quantity,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    return this.get(customerId);
  }

  async update(store: string, customerId: string, variantId: string, quantity: number) {
    if (quantity < 1) {
      throw new BadRequestException(sfError(SF_ERROR_CODES.QUANTITY_INVALID, 'Số lượng phải lớn hơn 0'));
    }

    const variantObjectId = this.objectId(variantId);
    const availableQuantity = await this.getAvailableQuantity(store, variantObjectId);

    if (availableQuantity < quantity) {
      throw new BadRequestException(sfError(SF_ERROR_CODES.OUT_OF_STOCK, 'Số lượng vượt quá tồn kho'));
    }

    const cart = await this.getOrCreate(customerId);
    const item = await this.itemModel.findOneAndUpdate(
      { cart_id: cart._id, variant_id: variantObjectId },
      { $set: { quantity } },
      { returnDocument: 'after' },
    );

    if (!item) throw new NotFoundException(sfError(SF_ERROR_CODES.CART_ITEM_NOT_FOUND, 'Sản phẩm không có trong giỏ'));

    return this.get(customerId);
  }

  async remove(customerId: string, variantId: string) {
    const cart = await this.getOrCreate(customerId);
    await this.itemModel.deleteOne({
      cart_id: cart._id,
      variant_id: this.objectId(variantId),
    });

    return this.get(customerId);
  }

  async clear(customerId: string) {
    const cart = await this.getOrCreate(customerId);
    await this.itemModel.deleteMany({ cart_id: cart._id });

    return this.get(customerId);
  }

  async sync(store: string, customerId: string, dto: SyncCartDto) {
    for (const item of dto.items) {
      // 22/10/2026 — giỏ trong trình duyệt có thể còn biến thể đã xoá / đã hết hàng: bỏ qua dòng đó
      // thay vì làm hỏng cả lần đồng bộ (trước đây 404 → khách mất cả giỏ).
      try {
        await this.add(store, customerId, item);
      } catch (error: unknown) {
        if (error instanceof NotFoundException || error instanceof BadRequestException) continue;
        throw error;
      }
    }

    return this.get(customerId);
  }
}
