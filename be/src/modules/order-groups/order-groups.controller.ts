import type { OrderProductLine } from '../orders/utils/aggregate-order-items.util';
import type { RecipientProducts } from '../orders/utils/products-by-recipient.util';
import { NotifyGroupChangedInterceptor } from './notify-group-changed.interceptor';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ConsolidationReason } from './utils/consolidation-reason.util';
import { OrderGroupsService, GroupOrderCounts, type GroupOrderView, type OpenIncident } from './order-groups.service';
import { OrderGroupRegroupService } from './order-group-regroup.service';
import { OrderGroupPickingService, type PickItemResult } from './order-group-picking.service';
import { ListOrderGroupsQueryDto, OrderGroupDetailQueryDto } from './dto/list-order-groups-query.dto';
import { TransitionOrderGroupDto } from './dto/transition-order-group.dto';
import { PickItemDto } from './dto/pick-item.dto';
import { ReportMissingDto } from './dto/report-missing.dto';
import { ReportDamagedDto } from './dto/report-damaged.dto';
import { DecidePartialDto } from './dto/decide-partial.dto';
import { SellerCancelGroupDto, SellerCancelOrderDto } from './dto/seller-cancel-order.dto';
import { SetPriorityDto } from './dto/set-priority.dto';
import { LinkOrderGroupDto } from './dto/link-order-group.dto';
import { MergeOrderGroupsDto, SplitOrderFromGroupDto } from './dto/regroup-order-group.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { OrderGroupForPicking, PickableItem } from '../../common/interfaces/packaging.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { OrderGroupDocument } from './schemas/order-group.schema';
import { Features } from '../role-permissions/feature-scope';
import { AppException } from '../../common/exceptions/app-exception';
import { ORD_GROUP_ERROR_CODES } from './order-groups.errors';

// Response tối thiểu — cùng nguyên tắc "không trả thẳng Document ra
// ngoài" đã áp dụng ở orders.controller.ts (tránh lộ __v raw của
// Mongoose lẫn vào field khác). ĐÂY LÀ CANONICAL SHAPE — theo đúng
// Rule #22 (CLAUDE.md, "Canonical schema"): field trả ra ngoài chỉ
// gồm dữ liệu chuẩn hóa chung, không lộ field đặc thù sàn nào.
//
// `version` — lộ CÓ CHỦ ĐÍCH giá trị __v ra ngoài
// dưới tên rõ nghĩa hơn, để FE đọc rồi gửi lại đúng giá trị này vào
// body của 5 endpoint fulfillment (Rule #18, Optimistic Concurrency)
// — không phải rò rỉ Mongoose internal, mà là hợp đồng API có chủ đích.
export interface OrderGroupResponse {
  groupCode: string | null;
  // Liên kết tay (null = không có). Liên kết tự động xem linkedGroupCount.
  manualLink: { linkId: string; linkedBy: string | null; linkedAt: Date | null; note: string | null } | null;
  stockShortage: boolean; // K5
  /** giao thiếu đơn AURELLE chờ khách xác nhận (đóng gói bị khóa tới khi khách trả lời / quá hạn). */
  customerConfirmation: {
    orderIds: string[];
    requestedAt: Date;
    deadlineAt: Date;
    /** true = hỏa tốc: hạn 30 phút, quá hạn tự HỦY đơn (thường: 24 giờ, quá hạn tự giao phần có sẵn). */
    express: boolean;
    /** Món đang hỏi khách thiếu (theo đơn). */
    shortItems: { orderId: string; sku: string; quantity: number }[];
  } | null;
  /**
   * Khách hỏa tốc đã đồng ý nhận phần còn lại: "Hoàn tất lấy hàng" được thiếu đúng các món này
   * (chỉ lượt lấy hiện tại; khác lượt → null).
   */
  shortAllowance: { pickRound: number; items: { orderId: string; sku: string; quantity: number }[] } | null;
  /**
   * Nhóm đã lấy xong nhưng kẹt đóng gói vì SKU chưa đo (null = không kẹt).
   * reason: needs_measurement (có hồ sơ, chưa đo) | missing_product_master (chưa có hồ sơ).
   */
  packingBlocked: { reason: string; skus: string[]; at: Date | null } | null;
  /** Người đóng gói đang giữ nhóm (theo kế hoạch đang hoạt động). */
  assignedPackerId: string | null;
  assignedPackerName: string | null;
  warehouseId: string | null; // kho lấy hàng (giữ chỗ tính trong kho này)
  origin: 'marketplace' | 'replacement'; // đơn thay thế do đổi hàng
  sourceReturnId: string | null;
  stockShortageItems: {
    sku: string;
    needed: number;
    reserved: number;
    shortage: number;
  }[]; // K5
  /** Báo thiếu hàng gần nhất (null = chưa báo). */
  missingReport: {
    sku: string;
    quantity: number;
    stillNeeded: number;
    ordered: number;
    note: string | null;
    reporterId: string | null;
    reporterName: string | null;
    pickRound: number;
    at: Date;
  } | null;
  id: string;
  platform: string;
  shopId: string;
  orderCount: number;
  activeOrderCount: number; // Đơn còn phải xử lý (cùng quy tắc Picking List)
  canceledOrderCount: number; // Đơn đã hủy (status canceled)
  /**
   * ĐƠN GỘP NHIỀU NGƯỜI NHẬN. recipientNames: tên khác nhau của các đơn còn
   * hiệu lực (không gồm tên bị che). recipientNamesDiffer = true → hiện chip cảnh báo,
   * bắt quét từng món khi đóng (quick pack bị chặn). hasMaskedRecipientName: có đơn bị che tên.
   */
  recipientNames: string[];
  recipientNamesDiffer: boolean;
  hasMaskedRecipientName: boolean;
  /** 23/12/2026 — sản phẩm của các đơn còn hiệu lực (tên, phân loại, số lượng). */
  products: OrderProductLine[];
  /** 24/12/2026 — sản phẩm chia theo tên người nhận, kèm sàn từng người đặt. */
  recipientProducts: RecipientProducts[];
  /**
   * Vì sao các đơn chung nhóm: sàn của các đơn và trường trùng nhau (SĐT, địa chỉ,
   * tỉnh/thành, tên). null khi nhóm còn < 2 đơn hiệu lực. FE dùng để ghi "Gộp vì cùng SĐT…".
   */
  consolidation: ConsolidationReason | null;
  /**
   * Đóng gói nhóm này BẮT BUỘC quét từng món vào đúng kiện ("đóng nhanh" bị
   * chặn): nhóm còn ≥ 2 đơn hiệu lực (mỗi đơn 1 vận đơn riêng — món sai kiện = sai đơn khi trả
   * hàng) hoặc khác tên người nhận. Chưa gồm cài đặt `require_scan` chung của kho.
   */
  packScanRequired: boolean;
  /** tách/gộp tay: nhóm sinh ra từ nhóm nào / đã gộp vào nhóm nào. */
  splitFromGroupId: string | null;
  mergedIntoGroupId: string | null;
  /** true = nhóm không tự nhận thêm đơn gom đến muộn (nhóm tách ra). */
  consolidationClosed: boolean;
  fulfillmentStatus: string;
  assignedStaffId: string | null;
  /** Tên người lấy hàng (hệ thống tự giao người ít việc nhất lúc tạo nhóm); null = chưa giao / tài khoản đã xoá. */
  assignedStaffName: string | null;
  orderPriority: string;
  packagingDeadline: Date | null;
  isOverdue: boolean;
  /** Hỏa tốc khách chọn trên AURELLE, hẹn giao `deliveryDeadline`. chỉ giao qua Ahamove (thay `requiresSelfDelivery`). */
  requiresExpressCarrier: boolean;
  deliveryDeadline: Date | null;
  pickRound: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

// Nhóm đơn khác (có thể khác sàn) cùng
// recipient_key, chưa giao xong — dùng cho cảnh báo "lệch nhịp" khi ship.
export interface LinkedPendingGroup {
  id: string;
  fulfillmentStatus: string;
}

// Trạng thái ĐÃ tới hoặc SAU packed — không còn tính là "đang chờ đóng gói".
export const PACKED_OR_LATER_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.PACKED,
  GroupFulfillmentStatus.SHIPPED,
  GroupFulfillmentStatus.DELIVERED,
  GroupFulfillmentStatus.RETURNED,
  GroupFulfillmentStatus.CANCELED,
];

// Chức năng: Lấy phần khách hỏa tốc đã đồng ý thiếu (chỉ của lượt lấy hiện tại) để trả cho FE.
/** Phần khách hỏa tốc đã đồng ý thiếu, chỉ khi thuộc lượt lấy hiện tại (khác lượt → null). */
function shortAllowanceOf(group: OrderGroupDocument): OrderGroupResponse['shortAllowance'] {
  const allowance = group.short_allowance;
  if (allowance?.pick_round !== ((group.pick_round as number | undefined) ?? 0)) return null;
  return {
    pickRound: allowance.pick_round,
    items: allowance.items.map((i) => ({ orderId: i.order_id, sku: i.sku, quantity: i.quantity })),
  };
}

// Chức năng: Đổi 1 nhóm đơn trong DB thành dữ liệu trả cho FE (camelCase, có version, hỏa tốc, thiếu hàng…).
export function toResponse(
  group: OrderGroupDocument,
  counts: GroupOrderCounts,
  packer: { id: string; name: string | null } | null = null,
  staffName: string | null = null,
): OrderGroupResponse {
  // Nhóm cũ đọc qua lean có thể chưa lưu pick_round.
  const pickRound = (group.pick_round as number | undefined) ?? 0;
  return {
    manualLink: group.manual_link_id
      ? {
          linkId: group.manual_link_id.toString(),
          linkedBy: group.manual_linked_by ?? null,
          linkedAt: group.manual_linked_at ?? null,
          note: group.manual_link_note ?? null,
        }
      : null,
    stockShortage: group.stock_shortage === true, // K5
    // giao thiếu đơn AURELLE đang chờ khách xác nhận trên website (null = không chờ).
    customerConfirmation: group.customer_confirmation
      ? {
          orderIds: group.customer_confirmation.order_ids.map((id) => id.toString()),
          requestedAt: group.customer_confirmation.requested_at,
          deadlineAt: group.customer_confirmation.deadline_at,
          express: group.customer_confirmation.express === true,
          shortItems: (group.customer_confirmation.short_items ?? []).map((i) => ({ orderId: i.order_id, sku: i.sku, quantity: i.quantity })),
        }
      : null,
    shortAllowance: shortAllowanceOf(group),
    packingBlocked: group.packing_blocked_reason
      ? {
          reason: group.packing_blocked_reason,
          skus: group.packing_blocked_skus ?? [],
          at: group.packing_blocked_at ?? null,
        }
      : null,
    assignedPackerId: packer?.id ?? null,
    assignedPackerName: packer?.name ?? null,
    warehouseId: group.warehouse_id?.toString() ?? null,
    origin: group.origin ?? 'marketplace',
    sourceReturnId: group.source_return_id?.toString() ?? null,
    stockShortageItems: group.stock_shortage_items ?? [], // K5
    missingReport: group.missing_report
      ? {
          sku: group.missing_report.sku,
          quantity: group.missing_report.quantity,
          stillNeeded: group.missing_report.still_needed,
          ordered: group.missing_report.ordered,
          note: group.missing_report.note,
          reporterId: group.missing_report.reporter_id?.toString() ?? null,
          reporterName: group.missing_report.reporter_name,
          pickRound: group.missing_report.pick_round,
          at: group.missing_report.at,
        }
      : null,
    id: group._id.toString(),
    groupCode: group.group_code ?? null,
    platform: group.platform,
    shopId: group.shop_id,
    orderCount: group.order_count,
    activeOrderCount: counts.activeOrderCount,
    canceledOrderCount: counts.canceledOrderCount,
    recipientNames: counts.recipientNames ?? [],
    recipientNamesDiffer: counts.recipientNamesDiffer === true,
    hasMaskedRecipientName: counts.hasMaskedRecipientName === true,
    products: counts.products ?? [],
    recipientProducts: counts.recipientProducts ?? [],
    consolidation: counts.consolidation ?? null,
    packScanRequired: counts.activeOrderCount >= 2 || counts.recipientNamesDiffer === true,
    splitFromGroupId: group.split_from_group_id?.toString() ?? null,
    mergedIntoGroupId: group.merged_into_group_id?.toString() ?? null,
    consolidationClosed: group.consolidation_closed === true,
    fulfillmentStatus: group.fulfillment_status,
    assignedStaffId: group.assigned_staff_id
      ? group.assigned_staff_id.toString()
      : null,
    assignedStaffName: group.assigned_staff_id ? staffName : null,
    orderPriority: group.order_priority,
    packagingDeadline: group.packaging_deadline,
    isOverdue: group.is_overdue,
    // Nhóm tạo trước chưa có field (lean) → coi như false.
    requiresExpressCarrier: (group.requires_express_carrier as boolean | undefined) === true,
    deliveryDeadline: group.delivery_deadline ?? null,
    pickRound,
    version: group.__v,
    createdAt: group.created_at ?? new Date(0),
    updatedAt: group.updated_at ?? new Date(0),
  };
}

const NO_ORDERS: GroupOrderCounts = {
  activeOrderCount: 0,
  canceledOrderCount: 0,
};

// Chức năng: Dữ liệu trả về cho 1 nhóm đơn kèm số đơn còn hiệu lực / đã hủy.
/** response 1 nhóm đơn kèm số đơn còn hiệu lực / đã hủy (1 truy vấn đếm). */
export async function buildOrderGroupResponse(
  service: OrderGroupsService,
  group: OrderGroupDocument,
): Promise<OrderGroupResponse> {
  const [counts, packers, staffNames] = await Promise.all([
    service.getOrderCountsForGroups([group._id]),
    safePackers(service, [group._id]),
    safeStaffNames(service, [group]),
  ]);
  const key = group._id.toString();
  return toResponse(group, counts.get(key) ?? NO_ORDERS, packers.get(key) ?? null, staffNameOf(group, staffNames));
}

// Chức năng: Tra người đóng gói của các nhóm; lỗi thì để trống, không làm hỏng danh sách.
/** Tên người đóng là thông tin phụ: lỗi tra cứu không làm hỏng danh sách. */
async function safePackers(
  service: OrderGroupsService,
  groupIds: OrderGroupDocument['_id'][],
): Promise<Map<string, { id: string; name: string | null }>> {
  try {
    return await service.getPackersForGroups(groupIds);
  } catch {
    return new Map();
  }
}

// Chức năng: Tra tên người lấy hàng của các nhóm; lỗi thì để trống tên.
/** Tên người lấy hàng cũng là thông tin phụ: lỗi tra cứu chỉ để trống tên. */
async function safeStaffNames(
  service: OrderGroupsService,
  groups: OrderGroupDocument[],
): Promise<Map<string, string>> {
  const ids = groups.flatMap((g) => (g.assigned_staff_id ? [g.assigned_staff_id] : []));
  if (ids.length === 0) return new Map();
  try {
    return await service.getStaffNames(ids);
  } catch {
    return new Map();
  }
}

// Chức năng: Lấy tên người lấy hàng của 1 nhóm từ bảng tên đã tra.
function staffNameOf(group: OrderGroupDocument, names: Map<string, string>): string | null {
  return group.assigned_staff_id ? (names.get(group.assigned_staff_id.toString()) ?? null) : null;
}

// Chức năng: Dữ liệu trả về cho danh sách nhóm đơn (đếm đơn, tên người làm cho cả danh sách 1 lần).
/** response danh sách nhóm đơn: đếm cho cả danh sách trong 1 truy vấn. */
export async function buildOrderGroupResponses(
  service: OrderGroupsService,
  groups: OrderGroupDocument[],
): Promise<OrderGroupResponse[]> {
  const ids = groups.map((g) => g._id);
  const [counts, packers, staffNames] = await Promise.all([
    service.getOrderCountsForGroups(ids),
    safePackers(service, ids),
    safeStaffNames(service, groups),
  ]);
  return groups.map((g) =>
    toResponse(
      g,
      counts.get(g._id.toString()) ?? NO_ORDERS,
      packers.get(g._id.toString()) ?? null,
      staffNameOf(g, staffNames),
    ),
  );
}

/**
 * ===================================================================
 * order-groups.controller.ts
 * ===================================================================
 * Route ĐỌC (list, detail, picking-list) và route GHI trạng thái — pick/pack/ship/
 * deliver/return — dùng CHUNG 1 hàm Service duy nhất
 * (transitionFulfillmentStatus), chỉ khác targetStatus truyền vào.
 *
 * MỖI route đều validate qua allowed-status-transitions.ts (không cho
 * nhảy trạng thái tùy tiện) VÀ áp Rule #18 Optimistic Concurrency
 * (bắt buộc body kèm expected_version, lấy từ field `version` của lần
 * GET gần nhất) — 2 lớp bảo vệ độc lập, không lớp nào thay thế lớp kia.
 * ===================================================================
 */
@ApiTags('Order Groups')
@ApiBearerAuth('JWT-auth')
@Features('order_groups', 'picking', 'packing', 'shipping')
@Controller('order-groups')
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(NotifyGroupChangedInterceptor)
export class OrderGroupsController {
  constructor(
    private readonly orderGroupsService: OrderGroupsService,
    private readonly regroupService: OrderGroupRegroupService,
    private readonly pickingService: OrderGroupPickingService,
  ) {}

  // Chức năng: API GET /order-groups: danh sách nhóm đơn (trang Nhóm đơn, Lấy hàng, Đóng gói) theo bộ lọc và vai trò.
  @Get()
  @Roles(
    UserRole.WAREHOUSE_STAFF,
    UserRole.PACKAGING_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary:
      "Liệt kê nhóm đơn theo bộ lọc.", description: "Hỗ trợ trạng thái, người lấy, người đóng gói, thiếu hàng, quá hạn, kẹt đóng gói và mức ưu tiên. q nhận mã nhóm hoặc mã đơn. Trang đầu ưu tiên nhóm hỏa tốc chưa hoàn tất, trừ khi lọc đơn thường. Mặc định 100 dòng, tối đa 200. Dùng before để lấy trang tiếp theo.",
  })
  async list(
    @Query() query: ListOrderGroupsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse[]> {
    // Nhân viên đóng gói chỉ thấy việc được giao cho chính mình: BE ép bộ lọc, không tin tham số gửi lên.
    const assignedPackerId = user.role === UserRole.PACKAGING_STAFF ? user.userId : query.assigned_packer_id;
    const groups = await this.orderGroupsService.listOrderGroups({
      fulfillmentStatus: query.fulfillment_status,
      platform: query.platform,
      orderPriority: query.order_priority,
      // Trang Nhóm đơn của nhân viên kho: BE ép theo tài khoản, không tin tham số gửi lên.
      assignedStaffId: query.mine === 'true' && user.role === UserRole.WAREHOUSE_STAFF ? user.userId : query.assigned_staff_id,
      // Nhân viên kho: chỉ nhóm của mình và nhóm chưa có người (để «Nhận việc»). BE ép theo tài khoản; chỉ Admin thấy hết.
      pickerView: user.role === UserRole.WAREHOUSE_STAFF ? user.userId : undefined,
      assignedPackerId,
      stockShortage: query.stock_shortage === undefined ? undefined : query.stock_shortage === 'true',
      isOverdue: query.is_overdue === undefined ? undefined : query.is_overdue === 'true',
      isDueSoon: query.is_due_soon === undefined ? undefined : query.is_due_soon === 'true',
      packingBlocked: query.packing_blocked === undefined ? undefined : query.packing_blocked === 'true',
      hideDemo: query.hide_demo === 'true',
      q: query.q,
      before: query.before ? new Date(query.before) : undefined,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      limit: query.limit,
    });
    return buildOrderGroupResponses(this.orderGroupsService, groups);
  }

  // Chức năng: Trang Nhóm đơn của nhân viên kho / đóng gói: chỉ mở được nhóm giao cho chính mình.
  private async assertAssignedTo(group: OrderGroupDocument, user: AuthenticatedUser): Promise<void> {
    if (user.role !== UserRole.WAREHOUSE_STAFF && user.role !== UserRole.PACKAGING_STAFF) return;
    const ownerId =
      user.role === UserRole.WAREHOUSE_STAFF
        ? group.assigned_staff_id?.toString()
        : (await this.orderGroupsService.getPackersForGroups([group._id])).get(group._id.toString())?.id;
    if (ownerId === user.userId) return;
    throw new AppException(ORD_GROUP_ERROR_CODES.NOT_ASSIGNED_TO_YOU, 'Nhóm đơn này không giao cho bạn.', HttpStatus.FORBIDDEN, {
      groupId: group._id.toString(),
    });
  }

  // Chức năng: API GET /order-groups/shortage-count: số nhóm đang thiếu hàng (số trên menu).
  @Get('shortage-count')
  @Features('order_groups')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Đếm nhóm đơn thiếu hàng đang cần xử lý cho sidebar.' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['count'],
      properties: { count: { type: 'integer', minimum: 0, example: 12 } },
    },
  })
  async shortageCount(): Promise<{ count: number }> {
    const count = await this.orderGroupsService.countShortageGroups();
    return { count };
  }

  // Chức năng: API GET /order-groups/incidents/open: danh sách sự cố lấy hàng chưa giải quyết.
  @Get('incidents/open')
  @Features('order_groups')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Sự cố lấy hàng chưa giải quyết kèm bước gặp phải, người đang thực hiện, người báo và ảnh bằng chứng (cảnh báo ở trang Đơn hàng).' })
  async openIncidents(): Promise<{ items: OpenIncident[] }> {
    return { items: await this.orderGroupsService.listOpenIncidents() };
  }

  // Chức năng: API GET /order-groups/incident-count: số sự cố chưa giải quyết (số trên menu).
  @Get('incident-count')
  @Features('order_groups')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Đếm sự cố lấy hàng CHƯA giải quyết (thiếu hàng chờ quyết định + hàng hỏng chưa lấy xong món thay) cho sidebar và trang Sự cố.' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['count'],
      properties: {
        count: { type: 'integer', minimum: 0, example: 3 },
        openMissing: { type: 'integer', minimum: 0, example: 1 },
        openDamaged: { type: 'integer', minimum: 0, example: 2 },
        openDamagedGroupIds: { type: 'array', items: { type: 'string' } },
      },
    },
  })
  async incidentCount(): Promise<{ count: number; openMissing: number; openDamaged: number; openDamagedGroupIds: string[] }> {
    return this.orderGroupsService.getOpenIncidents();
  }

  // Chức năng: API GET /order-groups/:id: chi tiết 1 nhóm kèm đơn bên trong và số nhóm liên kết.
  @Get(':id')
  @Roles(
    UserRole.WAREHOUSE_STAFF,
    UserRole.PACKAGING_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary:
      "Chi tiết 1 Order Group — đọc field \"version\" để dùng cho các API chuyển trạng thái.", description: "\"linkedGroupCount\": số nhóm khác (có thể khác sàn) cùng người nhận, chưa giao xong. \"orders\" các đơn trong nhóm kèm người nhận + món đã gộp (cả đơn đã hủy).",
  })
  async findOne(
    @Param('id') id: string,
    @Query() query: OrderGroupDetailQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse & { linkedGroupCount: number; orders: GroupOrderView[] }> {
    const group = await this.orderGroupsService.findOrderGroupById(id);
    if (query.mine === 'true') await this.assertAssignedTo(group, user);
    else if (user.role === UserRole.WAREHOUSE_STAFF) this.orderGroupsService.assertPickerOwns(group, user.userId, 'view');
    else await this.orderGroupsService.assertPackerAccess(id, user);
    const [linked, orders, detail] = await Promise.all([
      this.regroupService.findLinkedGroups(id),
      this.orderGroupsService.listOrdersInGroup(id),
      buildOrderGroupResponse(this.orderGroupsService, group),
    ]);
    return {
      ...detail,
      linkedGroupCount: linked.length,
      orders,
    };
  }

  // Chức năng: API GET /order-groups/:id/linked: các nhóm khác cùng người nhận (liên kết).
  @Get(':id/linked')
  @Roles(
    UserRole.WAREHOUSE_STAFF,
    UserRole.PACKAGING_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary:
      'Các nhóm đơn KHÁC (có thể khác sàn) cùng người nhận với nhóm này, chưa giao xong. Dùng để hiển thị "Đi cùng: N kiện" và chuẩn bị giao chung chuyến.',
  })
  async linked(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<{ linkedGroups: OrderGroupResponse[] }> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'view');
    await this.orderGroupsService.assertPackerAccess(id, user);
    const groups = await this.regroupService.findLinkedGroups(id);
    return { linkedGroups: await buildOrderGroupResponses(this.orderGroupsService, groups) };
  }

  // Chức năng: API POST /order-groups/:id/link: Coordinator liên kết tay 2 nhóm cùng người nhận.
  @Post(':id/link')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "LIÊN KẾT TAY nhóm này với `target_group_id` (cùng người nhận nhưng hệ thống không tự nhận ra — VD đơn Lazada bị che dữ liệu).", description: "Sau đó 2 nhóm hiện \"Đi cùng\", Picking List gộp được và giao chung chuyến (POST /shipments/batch). Cả 2 nhóm phải chưa giao. Trả danh sách nhóm đang liên kết với nhóm này.",
  })
  async linkManually(
    @Param('id') id: string,
    @Body() dto: LinkOrderGroupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ linkedGroups: OrderGroupResponse[] }> {
    const groups = await this.regroupService.linkGroupsManually(id, dto.target_group_id, dto.note, user.userId);
    return { linkedGroups: await buildOrderGroupResponses(this.orderGroupsService, groups) };
  }

  // Chức năng: API DELETE /order-groups/:id/link: bỏ liên kết tay.
  @Delete(':id/link')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Bỏ liên kết tay của nhóm này (nhóm phải chưa giao).", description: "Liên kết tự động theo cùng người nhận (recipient_key) không bị ảnh hưởng.",
  })
  async unlinkManually(@Param('id') id: string): Promise<{ message: string }> {
    await this.regroupService.unlinkGroupManually(id);
    return { message: 'Đã bỏ liên kết tay.' };
  }

  // Chức năng: API POST /order-groups/:id/orders/:orderId/split: tách 1 đơn ra khỏi nhóm gộp thành nhóm riêng.
  @Post(':id/orders/:orderId/split')
  @Roles(UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "TÁCH 1 đơn ra khỏi nhóm gộp thành nhóm riêng (gộp nhầm 2 khách cùng SĐT + địa chỉ).", description: "Chỉ khi nhóm đang chờ/đang lấy hàng và CHƯA quét món nào. Nhóm mới không tự nhận đơn gom đến muộn, được gán nhân viên kho + giữ chỗ như nhóm mới. 409 ORD_GROUP_REGROUP_HAS_PICKS nếu đã quét; ORD_GROUP_REGROUP_NOT_ALLOWED nếu sai trạng thái / chỉ còn 1 đơn; ORD_GROUP_STATE_CONFLICT nếu version cũ.",
  })
  async splitOrder(
    @Param('id') id: string,
    @Param('orderId') orderId: string,
    @Body() dto: SplitOrderFromGroupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ sourceGroup: OrderGroupResponse; newGroup: OrderGroupResponse }> {
    const { sourceGroup, newGroup } = await this.regroupService.splitOrderFromGroup(
      id,
      orderId,
      dto.expected_version,
      dto.note.trim(),
      user.userId,
    );
    const [source, created] = await Promise.all([
      buildOrderGroupResponse(this.orderGroupsService, sourceGroup),
      buildOrderGroupResponse(this.orderGroupsService, newGroup),
    ]);
    return { sourceGroup: source, newGroup: created };
  }

  // Chức năng: API POST /order-groups/:id/merge: gộp nhóm khác vào nhóm này.
  @Post(':id/merge')
  @Roles(UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "GỘP nhóm `source_group_id` VÀO nhóm này (cùng khách nhưng hệ thống không tự gộp, VD đơn bị che SĐT).", description: "Cùng sàn + cùng shop (khác shop → dùng POST :id/link). Cả 2 nhóm đang chờ/đang lấy và chưa quét món nào. Đơn chuyển sang nhóm này, nhóm nguồn → canceled (mergedIntoGroupId), giữ chỗ tính lại.",
  })
  async merge(
    @Param('id') id: string,
    @Body() dto: MergeOrderGroupsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    const group = await this.regroupService.mergeGroups(
      id,
      dto.source_group_id,
      dto.expected_version,
      dto.note.trim(),
      user.userId,
    );
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API GET /order-groups/:id/picking-list: danh sách cần lấy (số đặt + đã quét).
  @Get(':id/picking-list')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Danh sách sản phẩm cần lấy: số đặt + đã quét trong lượt hiện tại (picked_quantity). Số đo chỉ có khi hồ sơ đóng gói đã ready — KHÔNG bắt buộc để lấy hàng. Bản có vị trí kệ: GET /warehouse/:warehouseId/picking-list/:groupId.',
  })
  async pickingList(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<OrderGroupForPicking> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'view');
    return this.orderGroupsService.getPickableItemsForGroup(id);
  }

  // Chức năng: API GET /order-groups/:id/picking-list/:sku: chi tiết 1 món cần lấy.
  @Get(':id/picking-list/:sku')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Chi tiết 1 món hàng riêng lẻ trong Order Group — dùng cho màn hình Stepper số lượng/confirm từng item trước khi quét.',
  })
  async pickingListItemDetail(
    @Param('id') id: string,
    @Param('sku') sku: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PickableItem> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'view');
    return this.pickingService.getPickableItemDetail(id, sku);
  }

  // Chức năng: API POST /order-groups/:id/fulfillment/pick-item: quét 1 món khi lấy hàng (Warehouse Staff, Admin).
  @Post(':id/fulfillment/pick-item')
  @SkipThrottle()
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Quét/nhập tay 1 SKU khi lấy hàng — trừ tồn kho ngay (atomic). Gọi NHIỀU LẦN, mỗi lần 1 SKU, TRƯỚC KHI bấm "pick" (xác nhận xong cả nhóm) bên dưới. Dùng client_event_id khi Mobile App offline-sync retry (chống trừ trùng).',
  })
  async pickItem(
    @Param('id') id: string,
    @Body() body: PickItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PickItemResult> {
    return this.pickingService.pickItem(
      id,
      body.warehouse_id,
      body.sku,
      body.scanned_quantity,
      body.scan_method,
      body.client_event_id,
      body.bin_location_id, // K3
      user.userId, // K3 — sổ cái
      body.expected_pick_round,
      user.role === UserRole.WAREHOUSE_STAFF ? user.userId : undefined,
    );
  }

  // Chức năng: API POST …/fulfillment/report-missing: báo thiếu hàng khi lấy.
  @Post(':id/fulfillment/report-missing')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Báo thiếu hàng khi lấy (UC-07 Alt Flow) — group chuyển "partial_needs_review", DỪNG LẠI chờ Packaging Staff/Admin quyết định (Hướng Y), thông báo Store Owner ngay.',
  })
  async reportMissing(
    @Param('id') id: string,
    @Body() body: ReportMissingDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'act');
    const group = await this.pickingService.reportMissing(
      id,
      user.userId,
      body.sku,
      body.missing_quantity,
      body.expected_version,
      body.note,
      body.warehouse_id,
    );
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API POST …/fulfillment/report-damaged: báo hàng hỏng khi lấy (kèm ảnh).
  @Post(':id/fulfillment/report-damaged')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Báo hàng hỏng khi lấy hàng — bỏ món hỏng, lấy món mới thay (mỗi món hỏng trừ 2 trong kho), nhóm ở / quay lại bước lấy hàng, báo Admin + Chủ cửa hàng.',
  })
  async reportDamaged(
    @Param('id') id: string,
    @Body() body: ReportDamagedDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'act');
    const group = await this.pickingService.reportDamaged(id, user.userId, {
      items: body.items.map((item) => ({
        sku: item.sku,
        quantity: item.quantity,
        binLocationId: item.bin_location_id,
        alreadyScanned: item.already_scanned,
        photoUrls: item.photo_urls,
      })),
      warehouseId: body.warehouse_id,
      note: body.note,
      expectedVersion: body.expected_version,
    });
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API POST …/fulfillment/start-pick: nút «Bắt đầu lấy hàng».
  @Post(':id/fulfillment/start-pick')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Bắt đầu lấy hàng: awaiting_packaging → picking. Nhóm mới không tự sang picking; chỉ sau bước này mới quét được. Sai trạng thái → 409 ORD_GROUP_INVALID_TRANSITION.',
  })
  async startPick(
    @Param('id') id: string,
    @Body() body: TransitionOrderGroupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'act');
    const group = await this.pickingService.startPicking(id, user.userId, body.expected_version);
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API POST …/fulfillment/resume-missing: lấy tiếp sau khi thiếu hàng (đã có hàng bổ sung).
  @Post(':id/fulfillment/resume-missing')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Nhân viên lấy hàng xử lý sự cố thiếu hàng: đưa nhóm "partial_needs_review" về "picking" để lấy bổ sung (giữ lượt lấy và số đã quét; mỗi lần quét bổ sung trừ thêm tồn kho). Không dùng được khi đang chờ khách AURELLE xác nhận giao thiếu.',
  })
  async resumeMissing(
    @Param('id') id: string,
    @Body() body: TransitionOrderGroupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'act');
    const group = await this.pickingService.resumeAfterMissing(id, user.userId, body.expected_version);
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API POST …/fulfillment/decide-partial: quyết định nhóm thiếu hàng (giao phần có sẵn / lấy lại).
  @Post(':id/fulfillment/decide-partial')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Quyết định group đang "partial_needs_review" — approve=true: tiếp tục với phần có sẵn (picked), đơn AURELLE thiếu được báo giao thiếu; approve=false: hủy lượt lấy, mở lượt mới (pick_round + 1) và vào thẳng picking, hàng đã quét của lượt hủy nhập lại đúng ô.',
  })
  async decidePartial(
    @Param('id') id: string,
    @Body() body: DecidePartialDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    await this.orderGroupsService.assertPackerAccess(id, user);
    const group = await this.pickingService.decidePartial(
      id,
      body.approve,
      body.expected_version,
      user.userId,
    );
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API POST /order-groups/orders/:orderId/seller-cancel: người bán hủy 1 đơn website.
  @Post('orders/:orderId/seller-cancel')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Người bán hủy 1 đơn website (AURELLE, Chợ Phiên) khi hàng chưa rời kho (hết hàng, sai địa chỉ…).", description: "Nhóm tự trả hàng dư/tháo kiện/nhả giữ chỗ; website hiện \"Người bán đã hủy đơn\" + lý do, đơn đã thanh toán chuyển \"đã hoàn tiền\". 409 ORD_GROUP_SELLER_CANCEL_NOT_ALLOWED: không phải đơn website / đã giao vận chuyển / đã hủy.",
  })
  async sellerCancel(
    @Param('orderId') orderId: string,
    @Body() body: SellerCancelOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderGroupsService.sellerCancelOrder(orderId, body.reason, user.userId);
  }

  // Chức năng: API POST /order-groups/:id/seller-cancel: người bán hủy cả nhóm gộp.
  @Post(':id/seller-cancel')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Người bán hủy MỌI đơn còn xử lý của nhóm gộp, cùng một lý do, trong một transaction.',
    description: '409 ORD_GROUP_SELLER_CANCEL_NOT_ALLOWED: order_ids lệch với các đơn còn xử lý của nhóm / có đơn không phải của website / đã giao vận chuyển — không đơn nào bị hủy.',
  })
  async sellerCancelGroup(
    @Param('id') id: string,
    @Body() body: SellerCancelGroupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ group_id: string; order_ids: string[] }> {
    return this.orderGroupsService.sellerCancelGroup(id, body.order_ids, body.reason, user.userId);
  }

  // Chức năng: API POST …/fulfillment/pick: nút «Hoàn tất lấy hàng» (gọi confirmPicked).
  @Post(':id/fulfillment/pick')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Xác nhận ĐÃ LẤY XONG toàn bộ hàng trong Order Group (picking -> picked). Server đối soát mọi SKU đã quét đủ số đặt trong lượt hiện tại; thiếu → 409 ORD_GROUP_PICK_INCOMPLETE (dùng report-missing). Sau bước này hệ thống tự tính kế hoạch đóng gói.',
  })
  async pick(
    @Param('id') id: string,
    @Body() body: TransitionOrderGroupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    await this.orderGroupsService.assertPickerAccess(id, user, 'act');
    const group = await this.pickingService.confirmPicked(id, body.expected_version, user.userId);
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API PATCH /order-groups/:id/priority: đặt / bỏ hỏa tốc tay.
  @Patch(':id/priority')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Đánh dấu đơn Hỏa Tốc/Bình thường — Lazada KHÔNG cung cấp tín hiệu tự động (đã xác minh bằng doc thật), Store Owner/Admin tự tay quyết định. Tự tính packaging_deadline theo giờ hành chính (8h-17h, tính cả Thứ 7).',
  })
  async setPriority(
    @Param('id') id: string,
    @Body() body: SetPriorityDto,
  ): Promise<OrderGroupResponse> {
    const group = await this.orderGroupsService.setPriority(
      id,
      body.order_priority,
      body.deadline_hours,
    );
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }
}

// Tên rõ nghĩa khi dùng ngoài file (legacy-fulfillment.controller.ts).
export const toOrderGroupResponse = buildOrderGroupResponse;
// G1 — 3 route POST :id/fulfillment/{ship,deliver,return} đã CHUYỂN sang shipments/legacy-fulfillment.controller.ts (giữ nguyên URL/body/response).
