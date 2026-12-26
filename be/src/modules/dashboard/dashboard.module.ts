import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import { OrderGroup, OrderGroupSchema } from '../order-groups/schemas/order-group.schema';
import { Shipment, ShipmentSchema } from '../shipments/schemas/shipment.schema';
import { ReturnRequest, ReturnRequestSchema } from '../shipments/schemas/return-request.schema';
import { PackingPlan, PackingPlanSchema } from '../packing/schemas/packing-plan.schema';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxSchema,
} from '../marketplace-writeback/schemas/status-outbox.schema';
import { SkuBinAssignment, SkuBinAssignmentSchema } from '../warehouse/schemas/sku-bin-assignment.schema';
import { PackagingMaterial, PackagingMaterialSchema } from '../packaging-materials/schemas/packaging-material.schema';
import { ActivityLog, ActivityLogSchema } from '../activity-log/schemas/activity-log.schema';
import { InventoryMovement, InventoryMovementSchema } from '../warehouse/schemas/inventory-movement.schema';
import { PackagingBag, PackagingBagSchema } from '../packaging/schemas/packaging-bag.schema';
import { PackagingMovement, PackagingMovementSchema } from '../packaging-materials/schemas/packaging-movement.schema';
import { StorefrontOrder, StorefrontOrderSchema } from '../storefront/schemas/storefront.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { PackingModule } from '../packing/packing.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { MoneyService } from './money/money.service';
import { OperationsService } from './operations/operations.service';
import { ReportExportService } from './report/report-export.service';
import { ShipmentsModule } from '../shipments/shipments.module';

/**
 * 28/10/2026 — Bảng điều khiển. Chỉ ĐỌC: đăng ký lại schema các module khác (pattern cross-module
 * của dự án), dùng PackingReportService cho chi phí bao bì. Không module nào import ngược lại.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Order.name, schema: OrderSchema },
      { name: OrderGroup.name, schema: OrderGroupSchema },
      { name: Shipment.name, schema: ShipmentSchema },
      { name: ReturnRequest.name, schema: ReturnRequestSchema },
      { name: PackingPlan.name, schema: PackingPlanSchema },
      { name: MarketplaceStatusOutbox.name, schema: MarketplaceStatusOutboxSchema },
      { name: SkuBinAssignment.name, schema: SkuBinAssignmentSchema },
      { name: PackagingMaterial.name, schema: PackagingMaterialSchema },
      // 26/12/2026 — số vận hành của trang Báo cáo (OperationsService)
      { name: PackagingMovement.name, schema: PackagingMovementSchema },
      { name: PackagingBag.name, schema: PackagingBagSchema },
      { name: InventoryMovement.name, schema: InventoryMovementSchema },
      { name: ActivityLog.name, schema: ActivityLogSchema },
      { name: StorefrontOrder.name, schema: StorefrontOrderSchema },
      { name: User.name, schema: UserSchema },
    ]),
    PackingModule,
    ShipmentsModule, // 25/12/2026 — ReturnCostService: tiền lỗ từng phiếu trả
  ],
  controllers: [DashboardController],
  providers: [DashboardService, MoneyService, OperationsService, ReportExportService],
})
export class DashboardModule {}
