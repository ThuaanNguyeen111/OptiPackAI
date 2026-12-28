import { Warehouse, WarehouseSchema } from '../warehouse/schemas/warehouse.schema';
import { ReconfigureInstructionAiService } from './reconfigure-instruction-ai.service';
import { Module } from '@nestjs/common';
import { ProductModelsModule } from '../product-models/product-models.module';
import { MongooseModule } from '@nestjs/mongoose';
import { OrderGroup, OrderGroupSchema } from '../order-groups/schemas/order-group.schema';
import { OrderGroupsModule } from '../order-groups/order-groups.module';
import { PackagingModule } from '../packaging/packaging.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PackingPlan, PackingPlanSchema } from './schemas/packing-plan.schema';
import { PackingPlanService } from './packing-plan.service';
import { PackingJobService } from './packing-job.service';
import { PackingQueueService } from './packing-queue.service';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import {
  PackingPlanController,
  PackingPlansController,
  PackingSettingsController,
} from './packing-plan.controller';
import { PackingSessionService } from './packing-session.service';
import { PackingSettingsService } from './packing-settings.service';
import { PackingReportService } from './packing-report.service';
import { PackingEstimateService } from './packing-estimate.service';
import { PackingProcedureService } from './packing-procedure.service';
import { PackingProcedureController } from './packing-procedure.controller';
import { PackingProcedure, PackingProcedureSchema } from './schemas/packing-procedure.schema';
import { ReconfigureLearningService } from './reconfigure-learning.service';
import { PackingLearningController } from './packing-learning.controller';
import { ReconfigureProposal, ReconfigureProposalSchema } from './schemas/reconfigure-proposal.schema';
import { ProductMasterModule } from '../product-master/product-master.module';
import { PackingFeedbackService } from './packing-feedback.service';
import { PackerAssignmentService } from './packer-assignment.service';
import { PackingSettings, PackingSettingsSchema } from './schemas/packing-settings.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { ProductMaster, ProductMasterSchema } from '../product-master/schemas/product-master.schema';
import { ShippingCarrier, ShippingCarrierSchema } from '../shipping/schemas/shipping-carrier.schema';
import { ShippingSettings, ShippingSettingsSchema } from '../shipping/schemas/shipping-settings.schema';
import {
  MarketplaceSkuMapping,
  MarketplaceSkuMappingSchema,
} from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { PackagingMaterialsModule } from '../packaging-materials/packaging-materials.module';
import { PackingGuideMemoryService } from './packing-guide-memory.service';
import {
  PackingGuideExample,
  PackingGuideExampleSchema,
  PackingGuideFeedback,
  PackingGuideFeedbackSchema,
  PackingGuideLog,
  PackingGuideLogSchema,
} from './schemas/packing-guide-memory.schema';

/**
 * Kế hoạch đóng gói (04/10/2026, làm lại): bộ giải BRKGA + CP-SAT, kế hoạch
 * 1/nhóm, tự tính khi lấy hàng xong. Danh mục thùng/túi/vật tư + hướng dẫn AI
 * vẫn ở PackagingModule (dùng lại, không đổi).
 */
import { ChoiceExplanationService } from './choice-explanation.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PackingPlan.name, schema: PackingPlanSchema },
      { name: OrderGroup.name, schema: OrderGroupSchema },
      { name: Order.name, schema: OrderSchema },
      // (05/10/2026) phiên đóng gói: cài đặt, giao người đóng, quét bằng SKU nội bộ.
      { name: PackingSettings.name, schema: PackingSettingsSchema },
      { name: User.name, schema: UserSchema },
      { name: MarketplaceSkuMapping.name, schema: MarketplaceSkuMappingSchema },
      // (23/10/2026) đọc profile_confirmed_at để báo kế hoạch cũ (profileStale).
      { name: ProductMaster.name, schema: ProductMasterSchema },
      // AOFP-224 (31/10/2026) — chỉ đọc luật cân tính cước của hãng mặc định.
      { name: ShippingCarrier.name, schema: ShippingCarrierSchema },
      { name: ShippingSettings.name, schema: ShippingSettingsSchema },
      // (05/11/2026) nhật ký dữ liệu gửi AI (TTL 30 ngày) + ví dụ mẫu đã chấm tốt.
      { name: PackingGuideLog.name, schema: PackingGuideLogSchema },
      { name: PackingGuideExample.name, schema: PackingGuideExampleSchema },
      { name: PackingGuideFeedback.name, schema: PackingGuideFeedbackSchema },
      // AOFP-332 — chỉ đọc danh sách kho cho ô "lấy món thay" khi báo sự cố.
      { name: Warehouse.name, schema: WarehouseSchema },
      // AOFP-772 — quy trình mẫu (bước thao tác) của thùng / túi niêm phong.
      { name: PackingProcedure.name, schema: PackingProcedureSchema },
      // AOFP-772 — cách sửa gom từ các lần cấu hình lại kế hoạch (đếm số lần, tự thành luật).
      { name: ReconfigureProposal.name, schema: ReconfigureProposalSchema },
    ]),
    OrderGroupsModule,
    PackagingModule,
    PackagingMaterialsModule, // thu hồi thùng khi tháo kiện
    NotificationsModule,
    ProductModelsModule, // AOFP-352 — chụp mô hình 3D vào kế hoạch
    ProductMasterModule, // AOFP-763 — danh sách SKU đã đo cho bảng chi phí bao bì (ProductMasterModule không import ngược)
  ],
  controllers: [PackingPlanController, PackingPlansController, PackingSettingsController, PackingProcedureController, PackingLearningController],
  providers: [
    PackingPlanService,
    PackingJobService,
    PackingQueueService,
    PackingSessionService,
    PackingSettingsService,
    PackingReportService,
    PackingProcedureService, // AOFP-772 — quy trình mẫu
    ReconfigureInstructionAiService, // AOFP-881 — dịch câu nói của người đóng thành chỉ dẫn cấu hình
    ReconfigureLearningService, // AOFP-772 — học từ cấu hình lại
    PackingEstimateService, // AOFP-763 — ước tính tiền bao bì bằng chạy thử bộ giải
    PackingFeedbackService,
    PackerAssignmentService,
    PackingGuideMemoryService,
    ChoiceExplanationService, // AOFP-597 — giải thích chọn thùng bằng lời (AI diễn đạt, số từ bộ giải)
  ],
  exports: [PackingPlanService, PackingReportService, PackingFeedbackService], // 28/10/2026 — Bảng điều khiển đọc chi phí bao bì
})
export class PackingModule {}
