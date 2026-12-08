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
 * 08/12/2026 (AOFP-392) — mỗi shop một database, chung một bản logic. AURELLE ở database chính như
 * cũ; shop khác ở `<database chính>_<mã shop>` (VD optipackai_chophien) trên cùng cụm MongoDB.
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

/** Dùng chung cho BE, mock Open API và script nạp dữ liệu. */
export function storeConnection(connection: Connection, store: string): Connection {
  return store === DEFAULT_STORE_CODE ? connection : connection.useDb(`${connection.name}_${store}`, { useCache: true });
}

export function storeModel<T>(connection: Connection, store: string, name: string): Model<T> {
  const db = storeConnection(connection, store);
  return (db.models[name] ?? db.model(name, STORE_SCHEMAS.get(name))) as unknown as Model<T>;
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
export class StoreDatabaseInitializer implements OnModuleInit {
  private readonly logger = new Logger(StoreDatabaseInitializer.name);

  constructor(@InjectConnection() private readonly connection: Connection) {}

  async onModuleInit(): Promise<void> {
    for (const store of storeCodes()) {
      const ready = Promise.all([...STORE_SCHEMAS.keys()].map((name) => storeModel(this.connection, store, name).init()));
      // Database của một shop lỗi (VD tài khoản Mongo thiếu quyền) không được kéo sập cả OptiPack.
      await ready.catch((error: unknown) => {
        this.logger.error(`Không chuẩn bị được database shop ${store}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  }
}
