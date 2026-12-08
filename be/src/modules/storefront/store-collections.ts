import { Inject, Injectable, Logger, type OnModuleInit, type Provider, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { getConnectionToken, getModelToken, InjectConnection } from '@nestjs/mongoose';
import type { Request } from 'express';
import type { Connection, Model, Schema } from 'mongoose';
import {
  Customer, CustomerAddress, CustomerAddressSchema, CustomerSchema, StorefrontCart, StorefrontCartItem,
  StorefrontCartItemSchema, StorefrontCartSchema, StorefrontCategory, StorefrontCategorySchema, StorefrontCounter,
  StorefrontCounterSchema, StorefrontImage, StorefrontImageSchema, StorefrontInventoryStock, StorefrontInventoryStockSchema,
  StorefrontOrder, StorefrontOrderEvent, StorefrontOrderEventSchema, StorefrontOrderItem, StorefrontOrderItemSchema,
  StorefrontOrderSchema, StorefrontPayment, StorefrontPaymentSchema, StorefrontProduct, StorefrontProductSchema,
  StorefrontProductVariant, StorefrontProductVariantSchema, StorefrontReturnRequest, StorefrontReturnRequestSchema,
  StorefrontSetting, StorefrontSettingSchema, StorefrontShipment, StorefrontShipmentSchema,
} from './schemas/storefront.schema';
import { DEFAULT_STORE_CODE, requireStoreCode, storeCodes } from './store-context';

/**
 * 08/12/2026 (AOFP-392) — mỗi shop một bộ collection trong cùng database, chung một bản logic.
 * AURELLE giữ tên cũ (storefront_products, customers…); shop khác mang tiền tố mã shop
 * (chophien_products, chophien_customers…).
 * Model storefront được cấp THEO REQUEST (header x-store-code) nên service không cần biết mình
 * đang phục vụ shop nào và không thể đọc nhầm dữ liệu shop khác.
 */
export const STORE_CODE = Symbol('STORE_CODE');

const STORE_SCHEMAS = new Map<string, Schema>([
  [Customer.name, CustomerSchema], [CustomerAddress.name, CustomerAddressSchema],
  [StorefrontCart.name, StorefrontCartSchema], [StorefrontCartItem.name, StorefrontCartItemSchema],
  [StorefrontCategory.name, StorefrontCategorySchema], [StorefrontProduct.name, StorefrontProductSchema],
  [StorefrontProductVariant.name, StorefrontProductVariantSchema], [StorefrontInventoryStock.name, StorefrontInventoryStockSchema],
  [StorefrontOrder.name, StorefrontOrderSchema], [StorefrontOrderItem.name, StorefrontOrderItemSchema],
  [StorefrontPayment.name, StorefrontPaymentSchema], [StorefrontShipment.name, StorefrontShipmentSchema],
  [StorefrontCounter.name, StorefrontCounterSchema], [StorefrontOrderEvent.name, StorefrontOrderEventSchema],
  [StorefrontReturnRequest.name, StorefrontReturnRequestSchema], [StorefrontImage.name, StorefrontImageSchema],
  [StorefrontSetting.name, StorefrontSettingSchema],
]);

/** Tên collection của shop, tính từ tên collection AURELLE. */
export function storeCollectionName(store: string, name: string): string {
  return store === DEFAULT_STORE_CODE ? name : `${store}_${name.replace(/^storefront_/, '')}`;
}

export type StoreDb = Pick<Connection, 'collection'>;

/** Cho mock Open API và script đọc thẳng collection: gọi bằng tên AURELLE, nhận collection của shop. */
export function storeDb(connection: Connection, store: string): StoreDb {
  return { collection: (name, options) => connection.collection(storeCollectionName(store, name), options) };
}

export function storeModel<T>(connection: Connection, store: string, name: string): Model<T> {
  const schema = STORE_SCHEMAS.get(name);
  if (!schema) throw new Error(`Model ${name} không thuộc storefront.`);
  // Hai shop chung kết nối nên tên model phải khác nhau, nếu không shop sau nhận nhầm model AURELLE.
  const modelName = store === DEFAULT_STORE_CODE ? name : `${store}:${name}`;
  const model = connection.models[modelName]
    ?? connection.model(modelName, schema, storeCollectionName(store, String(schema.get('collection'))));
  return model as unknown as Model<T>;
}

export const storeProviders: Provider[] = [
  { provide: STORE_CODE, scope: Scope.REQUEST, inject: [REQUEST], useFactory: (request: Request): string => requireStoreCode(request) },
  ...[...STORE_SCHEMAS.keys()].map((name): Provider => ({
    provide: getModelToken(name),
    scope: Scope.REQUEST,
    inject: [getConnectionToken(), STORE_CODE],
    useFactory: (connection: Connection, store: string) => storeModel(connection, store, name),
  })),
];

export const InjectStoreCode = (): ParameterDecorator & PropertyDecorator => Inject(STORE_CODE);

/** Tạo sẵn collection + index của mọi shop lúc khởi động, không đợi request đầu tiên. */
@Injectable()
export class StoreCollectionsInitializer implements OnModuleInit {
  private readonly logger = new Logger(StoreCollectionsInitializer.name);

  constructor(@InjectConnection() private readonly connection: Connection) {}

  async onModuleInit(): Promise<void> {
    for (const store of storeCodes()) {
      const ready = Promise.all([...STORE_SCHEMAS.keys()].map((name) => storeModel(this.connection, store, name).init()));
      // Collection của một shop lỗi (VD index trùng dữ liệu) không được kéo sập cả OptiPack.
      await ready.catch((error: unknown) => {
        this.logger.error(`Không chuẩn bị được collection của shop ${store}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  }
}
