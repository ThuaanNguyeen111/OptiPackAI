import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { ConfigModule } from '@nestjs/config';
import { CatalogService } from './catalog.service';
import { CustomerAuthController } from './customer-auth.controller';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerJwtStrategy } from './customer-jwt.strategy';
import { StorefrontController } from './storefront.controller';
import { StorefrontOrdersService } from './storefront-orders.service';
import { StorefrontReturnsService } from './storefront-returns.service';
import { StorefrontSeedService } from './storefront-seed.service';
import {
  StorefrontCategory, StorefrontCategoryDocument, StorefrontInventoryStock, StorefrontInventoryStockDocument,
  StorefrontProduct, StorefrontProductDocument, StorefrontProductVariant, StorefrontProductVariantDocument,
} from './schemas/storefront.schema';
import { StorefrontExpressService } from './storefront-express.service';
import { CarriersModule } from '../carriers/carriers.module';
import { MailModule } from '../mail/mail.module';
import { StorefrontCustomerMailer } from './storefront-customer-mailer';
import { StorefrontAdminExpressController } from './storefront-admin-express.controller';
import { StorefrontCartService } from './storefront-cart.service';
import { AurelleWebhookPublisher } from './aurelle-webhook.publisher';
import { StorefrontAdminAuthController } from './storefront-admin-auth.controller';
import { StorefrontAdminAuthService } from './storefront-admin-auth.service';
import { StorefrontAdminController } from './storefront-admin.controller';
import { StorefrontAdminCategoriesController } from './storefront-admin-categories.controller';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';
import { StorefrontAdminService } from './storefront-admin.service';
import { StorefrontImagesController } from './storefront-images.controller';
import { Category, CategorySchema } from '../categories/schemas/category.schema';
import { MarketplaceSkuMapping, MarketplaceSkuMappingSchema } from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { StockLot, StockLotSchema } from '../warehouse/schemas/stock-lot.schema';
import { StorefrontAdminSalePriceController } from './storefront-admin-sale-price.controller';
import { StorefrontSalePriceService } from './storefront-sale-price.service';
import { Color, ColorSchema } from '../master-skus/schemas/color.schema';
import { DEFAULT_STORE_CODE } from './store-context';
import { StoreCollectionsInitializer, storeModel, storeProviders } from './store-collections';

@Module({
  imports: [ConfigModule, JwtModule.register({}), CarriersModule /* 01/12/2026 — báo giá hỏa tốc Ahamove */, MailModule /* 16/12/2026 — email khách */, MongooseModule.forFeature([
    // 22/10/2026 — chỉ ĐỌC danh mục cấp 2 + màu của OptiPack để SKU website theo đúng quy tắc
    // OptiPack (bản demo chung DB; tách AURELLE riêng thì đổi thành gọi API danh mục).
    { name: Category.name, schema: CategorySchema },
    { name: Color.name, schema: ColorSchema },
    // Giá nhập của lô mới nhất để gợi ý giá bán ở trang quản trị (chỉ đọc).
    { name: StockLot.name, schema: StockLotSchema },
    { name: MarketplaceSkuMapping.name, schema: MarketplaceSkuMappingSchema },
  ])],
  controllers: [StorefrontController, CustomerAuthController, StorefrontAdminAuthController, StorefrontAdminController, StorefrontAdminCategoriesController, StorefrontImagesController, StorefrontAdminExpressController, StorefrontAdminSalePriceController],
  providers: [CatalogService, CustomerAuthService, CustomerJwtStrategy, StorefrontOrdersService, StorefrontReturnsService, StorefrontCartService, AurelleWebhookPublisher, StorefrontAdminAuthService, StorefrontAdminGuard, StorefrontAdminOriginGuard, StorefrontAdminService, StorefrontSalePriceService, StorefrontExpressService, StorefrontCustomerMailer,
    ...storeProviders, StoreCollectionsInitializer,
    // Dữ liệu mẫu chỉ nạp cho AURELLE lúc khởi động (không có request) → nhận model của AURELLE.
    {
      provide: StorefrontSeedService,
      inject: [getConnectionToken()],
      useFactory: (connection: Connection) => new StorefrontSeedService(
        storeModel<StorefrontCategoryDocument>(connection, DEFAULT_STORE_CODE, StorefrontCategory.name),
        storeModel<StorefrontProductDocument>(connection, DEFAULT_STORE_CODE, StorefrontProduct.name),
        storeModel<StorefrontProductVariantDocument>(connection, DEFAULT_STORE_CODE, StorefrontProductVariant.name),
        storeModel<StorefrontInventoryStockDocument>(connection, DEFAULT_STORE_CODE, StorefrontInventoryStock.name),
      ),
    },
  ],
})
export class StorefrontModule {}
