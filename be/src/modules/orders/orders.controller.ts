import { Controller, Get, Param, ParseEnumPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { OrdersService, SyncResult } from './orders.service';
import { TikiOrderSyncService } from './tiki-order-sync.service';
import { SyncLazadaOrdersQueryDto } from './dto/sync-lazada-orders-query.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { OrderStatus } from './enums/order-status.enum';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import {
  aggregateOrderItems,
  AggregatedOrderItemView,
} from './utils/aggregate-order-items.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import { Features } from '../role-permissions/feature-scope';
import { codAmountOf } from '../shipping/utils/cod.util';
import { OrderGroupsService } from '../order-groups/order-groups.service';

// Hình dạng response public — KHÔNG trả thẳng OrderDocument ra ngoài
// (tránh lộ field nội bộ như __v, Mongoose internals). Cùng nguyên tắc
// "response tối thiểu" đã áp dụng ở marketplace-integration.controller.ts.
interface OrderResponse {
  id: string;
  platform: string;
  shopId: string;
  platformOrderId: string;
  platformOrderNumber?: string;
  status: OrderStatus;
  recipientName: string;
  recipientCity: string;
  isConsolidated: boolean;
  consolidatedGroupId: string | null;
  consolidatedGroupCode: string | null;
  totalAmount: number;
  /** Cách trả tiền + tiền phải thu khi giao (0 = đã trả trước). */
  paymentMethod: string | null;
  codAmountVnd: number;
  subtotalAmount: number | null;
  discountAmount: number | null;
  shippingFee: number | null;
  currency: string;
  itemCount: number;
  createdAt: Date;
  /** Bước xử lý nội bộ của nhóm (tiến trình lấy/đóng/giao). null nếu đơn chưa có nhóm. */
  fulfillmentStatus: string | null;
}

// GET /orders/:id trả THÊM những gì list không cần (địa chỉ đầy đủ,
// items đã gộp theo SKU) — tách interface riêng thay vì "OrderResponse
// + optional fields", để FE biết CHẮC CHẮN field nào luôn có ở endpoint
// nào (tường minh theo đúng yêu cầu, không dùng optional để né việc
// khai rõ 2 hình dạng response khác nhau).
interface OrderDetailResponse extends OrderResponse {
  recipientPhone: string;
  recipientAddressLine1: string;
  recipientAddressLine2: string | null;
  recipientPostalCode: string | null;
  recipientCountry: string;
  // null với đơn đồng bộ trước 08/10 hoặc sàn không trả cấp đó.
  recipientProvince: string | null;
  recipientDistrict: string | null;
  recipientWard: string | null;
  items: AggregatedOrderItemView[];
  // Luồng "chờ seller xác nhận hủy đơn": trả 4 field này để FE hiện
  // badge cảnh báo ngay trên trang chi tiết đơn (không chỉ qua chuông thông báo).
  needCancelConfirm: boolean;
  isCancelPending: boolean;
  cancelTriggerTime: Date | null;
  reverseOrderId: string | null;
  /** Người bán đã hủy đơn này trong OptiPack (`POST /order-groups/orders/:id/seller-cancel`). */
  sellerCanceled: boolean;
  /** 'replacement' = đơn thay thế do đổi hàng (không hủy kiểu người bán được). */
  origin: 'marketplace' | 'replacement';
  /** Cách giao khách chọn (AURELLE / Chợ Phiên); `express` kèm giờ hẹn giao. */
  deliveryOption: 'standard' | 'express';
  promisedDeliveryAt: Date | null;
  /**
   * Chỉ đơn Tiki (null với sàn khác): kiểu giao, kho Tiki, shop đã báo đủ hàng chưa
   * (`pending` chờ xác nhận / `confirmed` / `canceled` / `not_required`), hạn xác nhận, lỗi lần
   * tự xác nhận gần nhất.
   */
  marketplace: {
    fulfillmentType: string | null;
    warehouseCode: string | null;
    confirmationStatus: 'pending' | 'confirmed' | 'canceled' | 'not_required';
    confirmSlaAt: Date | null;
    confirmError: string | null;
  } | null;
}

@ApiTags('Orders')
@ApiBearerAuth('JWT-auth')
@Features('orders', 'order_groups', 'picking', 'packing', 'shipping')
@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly tikiSync: TikiOrderSyncService,
    private readonly groups: OrderGroupsService,
  ) {}

  // Chức năng: API POST /orders/lazada/sync: đồng bộ đơn Lazada của 1 shop.
  @Post('lazada/sync')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Kích hoạt tay 1 lần đồng bộ đơn từ Lazada cho 1 shop đã kết nối — dùng để demo Mainflow 1 (GetOrders → GetOrderItems → chuẩn hóa → check gộp đơn → lưu Mongo)',
  })
  async syncLazada(
    @Query() query: SyncLazadaOrdersQueryDto,
  ): Promise<SyncResult> {
    return this.ordersService.syncLazadaOrders(query.shop_id);
  }

  // Chức năng: API POST /orders/:platform/sync: nút Đồng bộ cho từng sàn (Lazada, website, Tiki).
  // route TỔNG
  // QUÁT theo platform, dùng cho AURELLE (và mọi sàn tương thích sau
  // này) — giữ NGUYÊN route `lazada/sync` phía trên cho FE đã tích hợp
  // sẵn, KHÔNG thay thế.
  @Post(':platform/sync')
  @Roles(UserRole.ADMIN)
  @ApiParam({ name: 'platform', enum: MarketplacePlatform })
  @ApiOperation({
    summary:
      'Kích hoạt tay 1 lần đồng bộ đơn cho 1 shop đã kết nối, theo platform bất kỳ (Lazada, AURELLE...) — bản tổng quát của lazada/sync.',
  })
  async syncPlatform(
    @Param('platform', new ParseEnumPipe(MarketplacePlatform))
    platform: MarketplacePlatform,
    @Query() query: SyncLazadaOrdersQueryDto,
  ): Promise<SyncResult> {
    // Tiki không cùng vỏ Lazada: kéo event queue + quét dự phòng (TikiOrderSyncService).
    if (platform === MarketplacePlatform.TIKI) return this.tikiSync.syncShop(query.shop_id, { sweep: true });
    return this.ordersService.syncShopOrders(platform, query.shop_id);
  }

  // Chức năng: API GET /orders/:id/marketplace-labels: nhãn vận chuyển do sàn cấp (Tiki dropship).
  @Get(':id/marketplace-labels')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR)
  @ApiOperation({
    summary:
      "Nhãn do sàn cấp cho 1 đơn (hiện chỉ Tiki dropship, sau khi đã xác nhận đủ hàng).", description: "shippingLabelUrl (dán ngoài kiện), shippingStampUrl (bỏ trong kiện) — link HTML để in.",
  })
  async marketplaceLabels(@Param('id') id: string): Promise<{ platformOrderId: string; shippingLabelUrl: string | null; shippingStampUrl: string | null }> {
    return this.tikiSync.getDropshipLabels(id);
  }

  // Chức năng: API GET /orders: danh sách đơn kèm mã nhóm + trạng thái kho; dịch bộ lọc bước kho và mã nhóm ở ô tìm.
  @Get()
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({
    summary: 'Danh sách đơn đã đồng bộ, phân trang kiểu cursor theo created_at',
  })
  async list(
    @Query() query: ListOrdersQueryDto,
  ): Promise<{ orders: OrderResponse[]; nextCursor: string | null }> {
    const groupId = query.consolidated_group_id ?? (query.consolidated_group_code
      ? await this.groups.getGroupIdByCode(query.consolidated_group_code)
      : null);
    if (query.consolidated_group_code && !groupId) return { orders: [], nextCursor: null };
    const { orders, nextCursor } = await this.ordersService.listOrders({
      shopId: query.shop_id,
      status: query.status,
      needCancelConfirm: query.need_cancel_confirm === 'true',
      consolidatedGroupId: groupId ?? undefined,
      before: query.before ? new Date(query.before) : undefined,
      q: query.q,
      // Ô tìm hiểu cả mã nhóm đơn (NG-… hoặc một đoạn mã).
      searchGroupIds: await this.groups.groupIdsByCodeFragment(query.q),
      limit: query.limit ?? 20,
      ...(query.progress
        ? {
          progress: {
            groupIds: await this.groups.groupIdsByStatus(query.progress),
            includeUngrouped: query.progress === GroupFulfillmentStatus.AWAITING_PACKAGING,
            marketplaceStatus:
              query.progress === GroupFulfillmentStatus.CANCELED
                ? OrderStatus.CANCELED
                : query.progress === GroupFulfillmentStatus.RETURNED
                  ? OrderStatus.RETURNED
                  : null,
          },
        }
        : {}),
    });

    const groupMeta = await this.groups.getGroupListMeta(orders.map((order) => order.consolidated_group_id));
    return {
      orders: orders.map((order) => {
        const groupId = order.consolidated_group_id ? order.consolidated_group_id.toString() : null;
        const meta = groupId ? groupMeta.get(groupId) : undefined;
        return {
          id: order._id.toString(),
          platform: order.platform,
          shopId: order.shop_id,
          platformOrderId: order.platform_order_id,
          platformOrderNumber: order.platform_order_number,
          status: order.status,
          recipientName: order.recipient.full_name,
          recipientCity: order.recipient.city,
          isConsolidated: order.is_consolidated,
          consolidatedGroupCode: meta?.code ?? null,
          consolidatedGroupId: groupId,
          fulfillmentStatus: meta?.fulfillmentStatus ?? null,
          totalAmount: order.total_amount,
          paymentMethod: order.payment_method ?? null,
          codAmountVnd: codAmountOf(order),
          subtotalAmount: order.subtotal_amount ?? null,
          discountAmount: order.discount_amount ?? null,
          shippingFee: order.shipping_fee ?? null,
          currency: order.currency,
          itemCount: order.items.length,
          createdAt: order.created_at ?? new Date(0),
        };
      }),
      nextCursor,
    };
  }

  // Chức năng: API GET /orders/:id: chi tiết 1 đơn kèm thông tin nhóm.
  @Get(':id')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({
    summary:
      'Chi tiết 1 đơn hàng, bao gồm sản phẩm (đã gộp theo SKU+trạng thái) và địa chỉ đầy đủ — dùng cho màn hình chi tiết đơn của FE',
  })
  async findOne(@Param('id') id: string): Promise<OrderDetailResponse> {
    const order = await this.ordersService.findOrderDetail(id);
    const groupMeta = await this.groups.getGroupListMeta([order.consolidated_group_id]);
    const groupId = order.consolidated_group_id ? order.consolidated_group_id.toString() : null;
    const meta = groupId ? groupMeta.get(groupId) : undefined;

    return {
      id: order._id.toString(),
      platform: order.platform,
      shopId: order.shop_id,
      platformOrderId: order.platform_order_id,
      platformOrderNumber: order.platform_order_number,
      status: order.status,
      recipientName: order.recipient.full_name,
      recipientPhone: order.recipient.phone,
      recipientAddressLine1: order.recipient.address_line1,
      recipientAddressLine2: order.recipient.address_line2 ?? null,
      recipientCity: order.recipient.city,
      recipientPostalCode: order.recipient.postal_code ?? null,
      recipientCountry: order.recipient.country,
      recipientProvince: order.recipient.province_name ?? null,
      recipientDistrict: order.recipient.district_name ?? null,
      recipientWard: order.recipient.ward_name ?? null,
      isConsolidated: order.is_consolidated,
      consolidatedGroupCode: meta?.code ?? null,
      consolidatedGroupId: groupId,
      fulfillmentStatus: meta?.fulfillmentStatus ?? null,
      totalAmount: order.total_amount,
      paymentMethod: order.payment_method ?? null,
      codAmountVnd: codAmountOf(order),
      subtotalAmount: order.subtotal_amount ?? null,
      discountAmount: order.discount_amount ?? null,
      shippingFee: order.shipping_fee ?? null,
      currency: order.currency,
      itemCount: order.items.length,
      items: aggregateOrderItems(order.items),
      needCancelConfirm: order.need_cancel_confirm,
      isCancelPending: order.is_cancel_pending,
      cancelTriggerTime: order.cancel_trigger_time,
      reverseOrderId: order.reverse_order_id,
      sellerCanceled: order.raw_statuses.includes('seller_canceled'),
      origin: order.origin ?? 'marketplace',
      deliveryOption: order.delivery_option,
      promisedDeliveryAt: order.promised_delivery_at ?? null,
      marketplace: order.marketplace_meta
        ? {
            fulfillmentType: order.marketplace_meta.fulfillment_type,
            warehouseCode: order.marketplace_meta.warehouse_code,
            confirmationStatus: order.marketplace_meta.confirmation_status,
            confirmSlaAt: order.marketplace_meta.confirm_sla_at,
            confirmError: order.marketplace_confirm_error ?? null,
          }
        : null,
      createdAt: order.created_at ?? new Date(0),
    };
  }
}
