import { MarketplaceSkuMapping, MarketplaceSkuMappingSchema } from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { MasterSku, MasterSkuSchema } from '../master-skus/schemas/master-sku.schema';
import { InventoryMovement, InventoryMovementSchema } from './schemas/inventory-movement.schema';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Warehouse, WarehouseSchema } from './schemas/warehouse.schema';
import { WarehouseZone, WarehouseZoneSchema } from './schemas/warehouse-zone.schema';
import { BinLocation, BinLocationSchema } from './schemas/bin-location.schema';
import { SkuBinAssignment, SkuBinAssignmentSchema } from './schemas/sku-bin-assignment.schema';
import { ProductMaster, ProductMasterSchema } from '../product-master/schemas/product-master.schema';
import { StockLot, StockLotSchema } from './schemas/stock-lot.schema';
import { StockReceipt, StockReceiptSchema } from './schemas/stock-receipt.schema';
import { ActivityLog, ActivityLogSchema } from '../activity-log/schemas/activity-log.schema';
import { LotCostService } from './lot-cost.service';
import { WarehouseService } from './warehouse.service';
import { WarehouseController } from './warehouse.controller';
import { OrderGroupsModule } from '../order-groups/order-groups.module';
import { CategoriesModule } from '../categories/categories.module';
import { SkuNormalizedBackfillService } from './sku-normalized-backfill.service';
import { ReplenishmentScheduler } from './replenishment.scheduler';
import { ReceiptReviewScheduler } from './receipt-review.scheduler';
import { ReceiptOcrModule } from '../receipt-ocr/receipt-ocr.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: InventoryMovement.name, schema: InventoryMovementSchema }, // K3
      { name: MarketplaceSkuMapping.name, schema: MarketplaceSkuMappingSchema }, // K4b
      { name: MasterSku.name, schema: MasterSkuSchema }, // 22/10/2026 — gán kệ theo mã SKU nội bộ trùng
      { name: Warehouse.name, schema: WarehouseSchema },
      { name: WarehouseZone.name, schema: WarehouseZoneSchema },
      { name: BinLocation.name, schema: BinLocationSchema },
      { name: SkuBinAssignment.name, schema: SkuBinAssignmentSchema },
      { name: ProductMaster.name, schema: ProductMasterSchema },
      { name: StockLot.name, schema: StockLotSchema }, // 15/10/2026 — lô hàng FIFO
      { name: StockReceipt.name, schema: StockReceiptSchema }, // 15/10/2026 — phiếu nhập
      { name: ActivityLog.name, schema: ActivityLogSchema }, // sửa giá nhập ghi vào Lịch sử thao tác
    ]),
    CategoriesModule, // K2 — kiểm tra danh mục/size khi tạo kệ, đăng ký ô
    ReceiptOcrModule, // 11/11/2026 — ảnh phiếu NCC + OCR đối chiếu
    NotificationsModule, // 06/12/2026 — báo xếp vượt sức chứa
    OrderGroupsModule, // export OrderGroupsService — dùng getPackableItemsForGroup() cho picking-list
  ],
  controllers: [WarehouseController],
  // 10/11/2026 (BE-5) — bổ sung seller_sku_normalized lúc khởi động; 06/12/2026 — báo cần bổ sung hàng
  providers: [WarehouseService, LotCostService, SkuNormalizedBackfillService, ReplenishmentScheduler, ReceiptReviewScheduler],
  exports: [WarehouseService],
})
export class WarehouseModule {}
