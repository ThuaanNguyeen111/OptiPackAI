import { ListReturnsQueryDto } from './dto/list-query.dto';
import { Body, Controller, ForbiddenException, Get, HttpStatus, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ReturnsService, type ReturnListFilter } from './returns.service';
import { ReturnRequestDocument } from './schemas/return-request.schema';
import { InspectionResult, isShopFaultReason, RETURN_REASON_LABELS, ReturnReason, ReturnStatus, ReturnType } from './enums/return.enums';
import { InspectReturnDto, ReturnActionDto, SetReturnFeeDto } from './dto/return.dto';
import { ReturnCostService } from './return-cost.service';
import type { ReturnCost } from './return-cost.util';
import { canSeeMoney } from '../../common/utils/money-visibility.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { AppException } from '../../common/exceptions/app-exception';
import { RETURN_ERROR_CODES } from './returns.errors';
import type { ReturnRefundQuote } from './return-refund.util';
import { Features } from '../role-permissions/feature-scope';
import { OrderGroupsService } from '../order-groups/order-groups.service';

export interface ReturnListTotals {
  /** Tổng lỗ của mọi phiếu khớp bộ lọc (không chỉ trang đang xem). */
  lossVnd: number;
  countedCount: number;
  notCountedCount: number;
  notApplicableCount: number;
  refundedVnd: number;
}

/** 25/12/2026 — chi phí của phiếu cho màn Trả hàng của Admin và Chủ cửa hàng. `totalVnd` null = chưa tính được. */
function toCostResponse(d: ReturnRequestDocument, cost: ReturnCost): Record<string, unknown> {
  return {
    status: cost.status,
    outboundShipping: cost.outboundShipping,
    returnShipping: {
      ...cost.returnShipping,
      edits: (d.return_shipping_fee_history ?? []).map((h) => ({ fromVnd: h.from_vnd, toVnd: h.to_vnd, source: h.source, note: h.note, by: h.by, at: h.at })),
    },
    exchangeShipping: cost.exchangeShipping,
    box: cost.box,
    materials: cost.materials,
    exchangePackagingVnd: cost.exchangePackagingVnd,
    totalVnd: cost.totalVnd,
    estimated: cost.estimated,
  };
}

function toReturnResponse(d: ReturnRequestDocument, codes?: ReadonlyMap<string, string>, refund?: ReturnRefundQuote, cost?: ReturnCost): Record<string, unknown> {
  return {
    id: d._id.toString(),
    rmaCode: d.rma_code,
    orderGroupId: d.order_group_id.toString(),
    orderGroupCode: codes?.get(String(d.order_group_id)) ?? null,
    shipmentId: d.shipment_id?.toString() ?? null,
    type: d.type,
    source: d.source,
    platform: d.platform,
    externalRef: d.external_ref ?? null, // 21/10/2026 — id yêu cầu trả bên sàn (AURELLE) khi source = marketplace
    sourceOrderId: d.source_order_id?.toString() ?? null,
    status: d.status,
    items: d.items.map((i, index) => ({
      sellerSku: i.seller_sku, quantity: i.quantity, reasonCode: i.reason_code, reasonLabel: RETURN_REASON_LABELS[i.reason_code],
      shopFault: isShopFaultReason(i.reason_code), // lỗi của shop: hoàn đủ dù kho kiểm hàng hỏng
      // 23/12/2026 — tên, phân loại, đơn giá, tiền hoàn của món (theo đơn gốc của khách).
      name: refund?.lines[index]?.name ?? null, variation: refund?.lines[index]?.variation ?? null,
      unitPrice: refund?.lines[index]?.unitPrice ?? null, refundAmount: refund?.lines[index]?.amount ?? null,
    })),
    // 23/12/2026 — tiền hoàn cho khách (không gồm phí vận chuyển): expected = dự kiến, refunded = đã hoàn, none = không hoàn.
    refundAmount: refund?.amount ?? null,
    refundState: refund?.state ?? 'none',
    inspection: d.inspection.map((l) => ({
      sellerSku: l.seller_sku, quantity: l.quantity, result: l.result,
      warehouseId: l.warehouse_id?.toString() ?? null, binLocationId: l.bin_location_id?.toString() ?? null, note: l.note,
      disposition: l.result === InspectionResult.QUARANTINE ? (l.disposition ?? 'pending') : null,
      disposedAt: l.disposed_at ?? null, disposedBy: l.disposed_by ?? null, dispositionNote: l.disposition_note ?? null,
    })),
    exchangeItems: d.exchange_items.map((i) => ({ sellerSku: i.seller_sku, quantity: i.quantity })),
    replacementStatus: d.replacement_status,
    replacementOrderId: d.replacement_order_id?.toString() ?? null,
    replacementGroupId: d.replacement_group_id?.toString() ?? null,
    replacementGroupCode: codes?.get(String(d.replacement_group_id)) ?? null,
    replacementError: d.replacement_error,
    packagingInspection: d.packaging_inspection.map((p) => ({
      materialCode: p.material_code, quantity: p.quantity, grade: p.grade, reuseCycleSeen: p.reuse_cycle_seen,
      oldLabelRemoved: p.old_label_removed, recoveredToReuse: p.recovered_to_reuse, outcome: p.outcome,
    })),
    // 25/12/2026 — khách gửi về bằng gì: own_reusable | own_damaged | other_packaging; null = phiếu cũ, kho chưa ghi.
    boxState: d.box_state ?? null,
    // 25/12/2026 — tiền shop mất cho phiếu này. Chỉ có trong câu trả lời cho Admin và Chủ cửa hàng.
    ...(cost ? { cost: toCostResponse(d, cost) } : {}),
    customerNote: d.customer_note,
    decisionNote: d.decision_note,
    createdBy: d.created_by,
    decidedBy: d.decided_by,
    receivedBy: d.received_by,
    inspectedBy: d.inspected_by,
    // 10/11/2026 — ảnh hàng hoàn lúc kiểm (phiếu cũ: []).
    inspectionPhotoUrls: d.inspection_photo_urls ?? [],
    closedAt: d.closed_at,
    version: d.__v,
    createdAt: d.created_at ?? null,
    updatedAt: d.updated_at ?? null,
  };
}

/**
 * G3 (27/09/2026) — trả/hoàn hàng bản gọn (bấm nút, giả lập khách).
 * Luồng: [Admin đóng vai khách] tạo -> [Store Owner] duyệt/từ chối ->
 * [Kho] nhận hàng -> [Kho] kiểm hàng -> đóng. Kiện giao thất bại về kho
 * thì hệ thống tự tạo phiếu ở bước "đã nhận".
 */
@ApiTags('Returns')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Features('returns', 'shipping', 'picking', 'inventory')
@Controller('returns')
export class ReturnsController {
  constructor(
    private readonly returnsService: ReturnsService,
    private readonly groups: OrderGroupsService,
    private readonly costs: ReturnCostService,
  ) {}

  private async response(doc: ReturnRequestDocument, user: AuthenticatedUser): Promise<Record<string, unknown>> {
    // Thông tin phụ: tra lỗi thì để trống, không làm hỏng kết quả của thao tác đã ghi xong.
    const [codes, refunds, costs] = await Promise.all([
      this.groups.getGroupCodes([doc.order_group_id, doc.replacement_group_id]).catch(() => new Map<string, string>()),
      this.returnsService.refundQuotes([doc]).catch(() => new Map<string, ReturnRefundQuote>()),
      canSeeMoney(user.role) ? this.costs.costsFor([doc]) : new Map<string, ReturnCost>(),
    ]);
    return toReturnResponse(doc, codes, refunds.get(doc._id.toString()), costs.get(doc._id.toString()));
  }

  @Get('reason-codes')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.SHIPPING_COORDINATOR)
  @ApiOperation({ summary: 'Danh sách lý do trả hàng (dropdown).' })
  reasonCodes(): { code: ReturnReason; label: string }[] {
    return Object.values(ReturnReason).filter((r) => r !== ReturnReason.FAILED_DELIVERY).map((code) => ({ code, label: RETURN_REASON_LABELS[code] }));
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.SHIPPING_COORDINATOR)
  @ApiQuery({ name: 'status', required: false, enum: ReturnStatus })
  @ApiQuery({ name: 'order_group_id', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async list(
    @Query() q: ListReturnsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ items: Record<string, unknown>[]; total: number; page: number; limit: number; totals?: ReturnListTotals }> {
    const p = q.page ?? 1;
    const l = q.limit ?? 20;
    const filter = {
      status: q.status,
      orderGroupId: q.order_group_id,
      reasonCode: q.reason_code,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
    };
    if (canSeeMoney(user.role)) return this.listWithCosts(filter, p, l, q.sort);
    if (q.sort) throw new ForbiddenException('Chỉ Admin và Chủ cửa hàng xếp được theo tiền lỗ.');
    const { items, total } = await this.returnsService.list({ ...filter, page: p, limit: l });
    const [codes, refunds] = await Promise.all([
      this.groups.getGroupCodes(items.flatMap((row) => [row.order_group_id, row.replacement_group_id])),
      this.returnsService.refundQuotes(items),
    ]);
    return { items: items.map((row) => toReturnResponse(row, codes, refunds.get(row._id.toString()))), total, page: p, limit: l };
  }

  /** Admin, Chủ cửa hàng: kèm tiền lỗ từng phiếu và dòng tổng của MỌI phiếu khớp bộ lọc. */
  private async listWithCosts(
    filter: ReturnListFilter,
    page: number,
    limit: number,
    sort: 'loss_desc' | 'loss_asc' | undefined,
  ): Promise<{ items: Record<string, unknown>[]; total: number; page: number; limit: number; totals: ReturnListTotals }> {
    const all = await this.returnsService.listAll(filter);
    const [costs, refunds] = await Promise.all([this.costs.costsFor(all), this.returnsService.refundQuotes(all)]);
    const lossOf = (row: ReturnRequestDocument): number | null => costs.get(row._id.toString())?.totalVnd ?? null;
    if (sort) {
      const sign = sort === 'loss_desc' ? -1 : 1;
      // Phiếu chưa tính được luôn nằm cuối, dù xếp chiều nào.
      all.sort((a, b) => {
        const [x, y] = [lossOf(a), lossOf(b)];
        if (x === null || y === null) return Number(x === null) - Number(y === null);
        return sign * (x - y);
      });
    }
    const rows = all.slice((page - 1) * limit, page * limit);
    const codes = await this.groups.getGroupCodes(rows.flatMap((row) => [row.order_group_id, row.replacement_group_id]));
    const count = (status: ReturnCost['status'][]): number => [...costs.values()].filter((c) => status.includes(c.status)).length;
    return {
      items: rows.map((row) => toReturnResponse(row, codes, refunds.get(row._id.toString()), costs.get(row._id.toString()))),
      total: all.length,
      page,
      limit,
      totals: {
        lossVnd: all.reduce((sum, row) => sum + (lossOf(row) ?? 0), 0),
        countedCount: count(['ready', 'no_cost']),
        notCountedCount: count(['pending', 'missing_fee']),
        notApplicableCount: count(['not_applicable']),
        refundedVnd: [...refunds.values()].reduce((sum, r) => sum + (r.state === 'refunded' ? (r.amount ?? 0) : 0), 0),
      },
    };
  }

  @Put(':id/return-shipping-fee')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: '[Admin, Chủ cửa hàng] Ghi phí ship chuyến về thật của phiếu; `amount_vnd: null` = quay về số ước tính. Giữ lịch sử từng lần đổi.' })
  async setReturnFee(@Param('id') id: string, @Body() dto: SetReturnFeeDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.costs.setReturnFee(id, dto.amount_vnd, dto.note?.trim() ? dto.note.trim() : null, user.userId), user);
  }

  @Post(':id/create-replacement')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Tạo lại đơn thay thế cho phiếu đổi hàng (khi lần tạo tự động bị lỗi).' })
  async createReplacement(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.returnsService.createReplacement(id, user.userId), user);
  }

  @Get(':id')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.SHIPPING_COORDINATOR)
  async get(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.returnsService.get(id), user);
  }

  /**
   * 22/10/2026 — BỎ giả lập trả hàng cho MỌI sàn (Lazada lẫn AURELLE). Phiếu trả/đổi
   * chỉ còn 2 nguồn: (1) khách tự gửi trên website AURELLE → tự đồng bộ về
   * (createFromMarketplace), (2) giao thất bại → hệ thống tự tạo phiếu hoàn
   * (createFromFailedDelivery). Route giữ lại để FE cũ nhận lỗi rõ ràng thay vì 404.
   */
  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Báo endpoint tạo phiếu trả mô phỏng đã ngừng.", description: "Trả 410 RMA_SIMULATION_DISABLED. Phiếu trả được nhận từ AURELLE hoặc sinh khi giao thất bại.",
  })
  create(): never {
    throw new AppException(
      RETURN_ERROR_CODES.SIMULATION_DISABLED,
      'Đã bỏ giả lập trả hàng. Khách tự gửi yêu cầu trả/đổi trên website bán hàng, phiếu tự hiện ở danh sách; giao thất bại thì hệ thống tự tạo phiếu hoàn.',
      HttpStatus.GONE,
    );
  }

  @Post(':id/approve')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: '[Duyệt] return_refund trả đủ nhóm → nhóm returned, phiếu awaiting_receipt. refund_only đóng phiếu luôn. Người tạo không tự duyệt.' })
  async approve(@Param('id') id: string, @Body() dto: ReturnActionDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.returnsService.approve(id, dto.expected_version, user.userId, dto.note), user);
  }

  @Post(':id/reject')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: '[Từ chối] Bắt buộc lý do; return_refund trả đủ nhóm khôi phục nhóm delivered.' })
  async reject(@Param('id') id: string, @Body() dto: ReturnActionDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.returnsService.reject(id, dto.expected_version, user.userId, dto.note), user);
  }

  @Post(':id/cancel')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: '[Hủy phiếu đã duyệt] Khách không gửi hàng: awaiting_receipt → canceled, bắt buộc note. return_refund trả đủ nhóm khôi phục nhóm delivered.' })
  async cancel(@Param('id') id: string, @Body() dto: ReturnActionDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.returnsService.cancel(id, dto.expected_version, user.userId, dto.note), user);
  }

  @Post(':id/receive')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: '[Kho] Nhận kiện: phiếu awaiting_receipt → received; nhóm trả đủ giữ returned, chưa nhập tồn/chưa canceled. Phiếu cũ tiếp tục xử lý được.' })
  async receive(@Param('id') id: string, @Body() dto: ReturnActionDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return this.response(await this.returnsService.receive(id, dto.expected_version, user.userId), user);
  }

  @Post(':id/inspect')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: '[Kho] Kiểm đủ từng SKU: restock/discard, phiếu → closed. return_refund trả đủ nhóm → canceled cùng transaction nhập tồn.' })
  async inspect(@Param('id') id: string, @Body() dto: InspectReturnDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    const closed = await this.returnsService.inspect(id, dto, user.userId);
    // Giao thất bại: hỏi hãng phí hoàn đã tính thật, không bắt kho chờ.
    if (closed.type === ReturnType.FAILED_DELIVERY) this.costs.refreshCarrierFeeSoon(id);
    return this.response(closed, user);
  }
}
