import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { mapWithConcurrency } from '../../common/utils/concurrency.util';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { itemsInParcels, parcelsOfPlan } from '../packing/utils/parcels.util';
import {
  CreateCarrierDto,
  UpdateCarrierDto,
  UpdateShippingSettingsDto,
} from './dto/shipping.dto';
import {
  ShippingCarrier,
  ShippingCarrierDocument,
} from './schemas/shipping-carrier.schema';
import {
  ShippingSettings,
  ShippingSettingsDocument,
} from './schemas/shipping-settings.schema';
import { SHIP_ERROR_CODES } from './shipping.errors';
import { AHAMOVE_CARRIER_CODE } from '../carriers/carrier-registry';
import {
  LiveCarrierService,
  QUOTE_CONCURRENCY,
  type LiveServiceRef,
  type RecipientPreview,
  type ToLocationInput,
} from './live-carrier.service';
import { PackingPlanService } from '../packing/packing-plan.service';
import {
  pickRecommended,
  quoteService,
  serviceFitsChargeableWeight,
  totalChargeableForParcels,
  GHN_HEAVY_MIN_CHARGEABLE_G,
  type ParcelInput,
  type ServiceQuote,
  type ShippingStrategy,
} from './utils/shipping-cost.util';
import { kgToGCeil } from '../../common/utils/units';

export interface ShippingSettingsView {
  strategy: ShippingStrategy;
  defaultCarrierCode: string | null;
  defaultServiceCode: string | null;
  /** (21/10/2026) Người gửi in trên nhãn vận đơn tự in. */
  sender: { name: string | null; phone: string | null; address: string | null };
  expressWarnMinutes: number;
  /** AOFP-769 — giới hạn chuyến hỏa tốc nhiều điểm giao. */
  expressTrip: { maxExtraMinutes: number; maxStops: number };
}

/** "" hoặc khoảng trắng → null (xóa); undefined → giữ nguyên. */
const cleanOptional = (value: string | null | undefined): string | null | undefined =>
  value === undefined ? undefined : value === null || value.trim() === '' ? null : value.trim();

/** C6 (14/10/2026) — 1 phương án đóng gói của 1 kiện kèm TỔNG chi phí. */
export interface PackagingOptionCost {
  boxCode: string;
  boxName: string;
  outerMm: { length_mm: number; width_mm: number; height_mm: number };
  estimatedWeightG: number;
  chargeableWeightG: number | null;
  boxPriceVnd: number;
  materialsCostVnd: number;
  shippingVnd: number | null; // null = hãng không báo giá được (xem shippingError)
  shippingError: string | null;
  totalVnd: number | null;
  available: number | null; // tồn thùng khả dụng (null với phương án hiện tại)
  isCurrent: boolean;
}

export interface PackagingOptionsResult {
  groupId: string;
  carrierCode: string;
  serviceCode: string;
  isLive: boolean;
  parcels: {
    parcelNo: number;
    orderId: string;
    platformOrderId: string | null;
    sealed: boolean;
    options: PackagingOptionCost[]; // đã sắp theo totalVnd tăng dần
    best: PackagingOptionCost | null;
    current: PackagingOptionCost;
    savingVnd: number; // current.totalVnd − best.totalVnd (≥ 0)
  }[];
  totalCurrentVnd: number;
  totalBestVnd: number;
  totalSavingVnd: number;
}

export interface GroupQuote {
  /** 25/12/2026 — tổng tiền ship khách đã trả theo giá báo lúc đặt (AURELLE, Chợ Phiên); null = sàn khác. */
  customerShippingVnd: number | null;
  groupId: string;
  parcelCount: number;
  strategy: ShippingStrategy;
  quotes: ServiceQuote[];
  recommended: { carrierCode: string; serviceCode: string } | null;
}

/**
 * ===================================================================
 * shipping.service.ts — MỚI (30/09/2026): hãng vận chuyển, bảng cước, báo giá
 * ===================================================================
 * Báo giá đọc các KIỆN của nhóm (đa kiện) từ phương án đóng gói đã duyệt/đã
 * đóng: cân thực = cân thật lúc pack nếu có, chưa pack thì cân ước tính; kích
 * thước ngoài của thùng để quy đổi thể tích. Cước từng kiện cộng lại.
 * ===================================================================
 */
@Injectable()
export class ShippingService {
  constructor(
    @InjectModel(ShippingCarrier.name)
    private readonly carrierModel: Model<ShippingCarrierDocument>,
    @InjectModel(ShippingSettings.name)
    private readonly settingsModel: Model<ShippingSettingsDocument>,
    @InjectModel(PackingPlan.name)
    private readonly planModel: Model<PackingPlanDocument>,
    private readonly orderGroupsService: OrderGroupsService,
    // C4 (14/10/2026) — báo giá / tạo vận đơn qua API hãng thật (GHN). Optional để
    // các test cũ (dựng service bằng tay) không phải đổi; thiếu thì hãng 'live' báo không khả dụng.
    @Optional() private readonly liveCarrier?: LiveCarrierService,
    // C6 (14/10/2026) — phương án thùng xếp vừa từng kiện (chỉ đọc).
    @Optional() private readonly packingPlanService?: PackingPlanService,
  ) {}

  // ------------------------------------------------------------------ hãng

  async listCarriers(activeOnly = true): Promise<ShippingCarrierDocument[]> {
    return this.carrierModel
      .find(activeOnly ? { is_active: true } : {})
      .sort({ code: 1 });
  }

  /**
   * 07/12/2026 (rà nhập bậy 10.11) — KHÔNG tạo hãng mới qua API nữa. Route này chỉ tạo được hãng kiểu
   * BẢNG CƯỚC tự nhập (`kind: 'table'`), mà kiểu này đã bỏ (01/12 xoá 2 hãng mẫu, bỏ tự giao): GHN và
   * Ahamove lấy cước từ API hãng và được thêm bằng scripts/seed-ghn-carrier.ts, seed-ahamove-carrier.ts.
   * Muốn mở lại: lấy lại thân hàm cũ trong lịch sử git (trước commit AOFP-423).
   */
  createCarrier(dto: CreateCarrierDto): Promise<ShippingCarrierDocument> {
    throw new AppException(
      SHIP_ERROR_CODES.TABLE_CARRIER_RETIRED,
      'Không tạo hãng bảng cước tự nhập nữa — hệ thống chỉ dùng hãng lấy cước từ API (GHN, Ahamove), thêm bằng script seed.',
      HttpStatus.GONE,
      { code: dto.code },
    );
  }

  async updateCarrier(
    id: string,
    dto: UpdateCarrierDto,
  ): Promise<ShippingCarrierDocument> {
    const carrier = await this.findCarrier(id);
    if (dto.services && carrier.kind === 'live') {
      // Dịch vụ của hãng API mang service_type_id gửi hãng — PATCH theo khuôn bảng cước sẽ làm mất.
      throw new AppException(
        SHIP_ERROR_CODES.LIVE_CARRIER_SERVICES_LOCKED,
        `Hãng "${carrier.code}" lấy cước từ API — không sửa danh sách dịch vụ qua PATCH (chạy lại scripts/seed-ghn-carrier.ts).`,
        HttpStatus.BAD_REQUEST,
        { code: carrier.code },
      );
    }
    if (dto.services) this.assertValidServices(dto.services);
    const set: Record<string, unknown> = {};
    if (dto.name !== undefined) set.name = dto.name;
    if (dto.volumetric_divisor !== undefined)
      set.volumetric_divisor = dto.volumetric_divisor;
    if (dto.weight_step_g !== undefined) set.weight_step_g = dto.weight_step_g;
    if (dto.services !== undefined)
      set.services = dto.services.map((s) => this.toServiceDoc(s));
    if (dto.is_sample !== undefined) set.is_sample = dto.is_sample;
    if (dto.is_active !== undefined) set.is_active = dto.is_active;
    const updated = await this.carrierModel.findByIdAndUpdate(
      carrier._id,
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!updated) throw this.carrierNotFound(id);
    return updated;
  }

  private toServiceDoc(
    s: CreateCarrierDto['services'][number],
  ): Record<string, unknown> {
    return {
      code: s.code,
      name: s.name,
      eta_min_days: s.eta_min_days,
      eta_max_days: s.eta_max_days,
      bands: s.bands.map((b) => ({
        up_to_g: b.up_to_g,
        price_vnd: b.price_vnd,
      })),
      extra_price_vnd_per_500g: s.extra_price_vnd_per_500g ?? 0,
    };
  }

  /** Bảng cước hợp lệ: bậc tăng dần thật sự, ETA min ≤ max, mã dịch vụ không trùng. */
  private assertValidServices(services: CreateCarrierDto['services']): void {
    const codes = new Set<string>();
    for (const service of services) {
      const fail = (reason: string): AppException =>
        new AppException(
          SHIP_ERROR_CODES.INVALID_RATE_TABLE,
          `Dịch vụ ${service.code}: ${reason}`,
          HttpStatus.BAD_REQUEST,
          {
            serviceCode: service.code,
          },
        );
      if (codes.has(service.code))
        throw fail('mã dịch vụ bị trùng trong cùng hãng.');
      codes.add(service.code);
      if (service.eta_min_days > service.eta_max_days)
        throw fail('thời gian giao tối thiểu lớn hơn tối đa.');
      for (let i = 1; i < service.bands.length; i += 1) {
        const prev = service.bands[i - 1];
        const cur = service.bands[i];
        if (prev && cur && cur.up_to_g <= prev.up_to_g)
          throw fail(
            'các bậc cước phải tăng dần theo khối lượng, không trùng nhau.',
          );
      }
    }
  }

  private async findCarrier(id: string): Promise<ShippingCarrierDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        SHIP_ERROR_CODES.INVALID_CARRIER_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    const carrier = await this.carrierModel.findById(id);
    if (!carrier) throw this.carrierNotFound(id);
    return carrier;
  }

  private carrierNotFound(id: string): AppException {
    return new AppException(
      SHIP_ERROR_CODES.CARRIER_NOT_FOUND,
      `Không tìm thấy hãng vận chuyển "${id}".`,
      HttpStatus.NOT_FOUND,
      {
        id,
      },
    );
  }

  // ------------------------------------------------------------------ tùy chọn

  async getSettings(): Promise<ShippingSettingsView> {
    const doc = await this.settingsModel.findOne({ key: 'default' });
    return {
      strategy: doc?.strategy ?? 'cheapest',
      defaultCarrierCode: doc?.default_carrier_code ?? null,
      defaultServiceCode: doc?.default_service_code ?? null,
      sender: {
        name: doc?.sender_name ?? null,
        phone: doc?.sender_phone ?? null,
        address: doc?.sender_address ?? null,
      },
      expressWarnMinutes: doc?.express_warn_minutes ?? 60,
      expressTrip: { maxExtraMinutes: doc?.express_trip_max_extra_minutes ?? 10, maxStops: doc?.express_trip_max_stops ?? 5 },
    };
  }

  /** AOFP-771 — Admin chỉnh ngưỡng tô vàng đồng hồ hỏa tốc. */
  async setExpressWarnMinutes(minutes: number, userId: string): Promise<ShippingSettingsView> {
    await this.settingsModel.updateOne(
      { key: 'default' },
      { $set: { express_warn_minutes: minutes, updated_by: new Types.ObjectId(userId) } },
      { upsert: true },
    );
    return this.getSettings();
  }

  /** AOFP-769 — Admin chỉnh giới hạn chuyến hỏa tốc. */
  async setExpressTripLimits(maxExtraMinutes: number, maxStops: number, userId: string): Promise<ShippingSettingsView> {
    await this.settingsModel.updateOne(
      { key: 'default' },
      { $set: { express_trip_max_extra_minutes: maxExtraMinutes, express_trip_max_stops: maxStops, updated_by: new Types.ObjectId(userId) } },
      { upsert: true },
    );
    return this.getSettings();
  }

  async updateSettings(
    dto: UpdateShippingSettingsDto,
    userId: string,
  ): Promise<ShippingSettingsView> {
    const carrierCode = dto.default_carrier_code ?? null;
    const serviceCode = dto.default_service_code ?? null;
    if (
      dto.strategy === 'fixed' ||
      carrierCode !== null ||
      serviceCode !== null
    ) {
      if (carrierCode === null || serviceCode === null) {
        throw new AppException(
          SHIP_ERROR_CODES.SETTINGS_SERVICE_INVALID,
          'Chiến lược "fixed" (hoặc có mặc định) cần đủ cả carrier_code và service_code.',
          HttpStatus.BAD_REQUEST,
        );
      }
      await this.resolveService(carrierCode, serviceCode); // ném SHIP_SERVICE_NOT_FOUND nếu không có
    }
    // (21/10/2026) Người gửi: chỉ ghi field có gửi lên (không gửi = giữ nguyên).
    const sender: Record<string, string | null> = {};
    const senderName = cleanOptional(dto.sender_name);
    const senderPhone = cleanOptional(dto.sender_phone);
    const senderAddress = cleanOptional(dto.sender_address);
    if (senderName !== undefined) sender.sender_name = senderName;
    if (senderPhone !== undefined) sender.sender_phone = senderPhone;
    if (senderAddress !== undefined) sender.sender_address = senderAddress;
    await this.settingsModel.updateOne(
      { key: 'default' },
      {
        $set: {
          strategy: dto.strategy,
          default_carrier_code: carrierCode,
          default_service_code: serviceCode,
          ...sender,
          updated_by: new Types.ObjectId(userId),
        },
        $setOnInsert: { key: 'default' },
      },
      { upsert: true },
    );
    return this.getSettings();
  }

  // ------------------------------------------------------------------ báo giá

  /**
   * (05/10/2026) Số kiện của nhóm đang chờ tháo (đơn hủy sau khi đóng). Còn kiện
   * phải tháo thì không giao — kiện đó vẫn nằm lẫn với các kiện đi giao.
   */
  async countParcelsToUnpack(groupId: string): Promise<number> {
    const plan = await this.planModel
      .findOne({ order_group_id: new Types.ObjectId(groupId), is_active: true })
      .select('parcels.status')
      .lean();
    return plan ? plan.parcels.filter((p) => p.status === 'to_unpack').length : 0;
  }

  /** Các kiện của nhóm (kế hoạch đã duyệt hoặc đã đóng). Đọc qua parcelsOfPlan() — hợp đồng duy nhất. */
  async parcelsOfGroup(groupId: string): Promise<ParcelInput[]> {
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    const plan = await this.planModel.findOne({
      order_group_id: group._id,
      is_active: true,
      status: { $in: ['approved', 'packing', 'packed'] },
    });
    if (!plan) return [];
    return parcelsOfPlan(plan).map((p) => ({
      orderId: p.orderId,
      orderIds: p.orderIds,
      cartonIndex: p.indexInOrder,
      parcelNo: p.parcelNo,
      // Cân thật lúc pack nếu có (kg → g); chưa pack thì cân ước tính (hàng + bì + vật tư).
      actualG: p.actualWeightKg !== null ? kgToGCeil(p.actualWeightKg) : p.estimatedWeightG,
      outer: p.outerMm,
      contents: p.contents,
    }));
  }

  /** Hàng thật trong các kiện của nhóm (kiện hoàn về kho). null = không đọc được từ kế hoạch đóng gói. */
  async itemsOfParcels(groupId: string, parcelNos: readonly number[]): Promise<{ sku: string; quantity: number }[] | null> {
    const plan = await this.planModel
      .findOne({
        order_group_id: new Types.ObjectId(groupId),
        is_active: true,
        status: { $in: ['approved', 'packing', 'packed'] },
      })
      .select('parcels.parcel_no parcels.placements')
      .lean();
    return plan ? itemsInParcels(plan, parcelNos) : null;
  }

  /**
   * 01/12/2026 — hãng được báo giá cho nhóm: nhóm hỏa tốc (khách AURELLE chọn, hẹn 3 giờ) CHỈ đi
   * Ahamove; nhóm thường KHÔNG đi Ahamove (GHN / hãng khác).
   */
  async carriersForGroup(express: boolean | undefined): Promise<ShippingCarrierDocument[]> {
    const carriers = await this.listCarriers(true);
    // nhóm cũ có thể chưa có trường cờ hỏa tốc (undefined) → coi là nhóm thường
    return carriers.filter((c) => (c.code.toUpperCase() === AHAMOVE_CARRIER_CODE) === (express === true));
  }

  /** 01/12/2026 — hãng + dịch vụ mặc định cho nhóm hỏa tốc (Ahamove, dịch vụ đầu tiên). */
  async expressCarrierChoice(): Promise<{ carrierCode: string; serviceCode: string }> {
    const carrier = await this.carrierModel.findOne({ code: AHAMOVE_CARRIER_CODE, is_active: true }).select('code services').lean();
    const service = carrier?.services[0];
    if (!carrier || !service) {
      throw new AppException(
        SHIP_ERROR_CODES.EXPRESS_CARRIER_MISSING,
        'Chưa có hãng Ahamove (giao hỏa tốc) trong danh mục hãng — chạy scripts/seed-ahamove-carrier.ts.',
        HttpStatus.CONFLICT,
      );
    }
    return { carrierCode: carrier.code, serviceCode: service.code };
  }

  async quoteForGroup(groupId: string, toLocation?: ToLocationInput | null): Promise<GroupQuote> {
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    const parcels = await this.parcelsOfGroup(groupId);
    if (parcels.length === 0) {
      throw new AppException(
        SHIP_ERROR_CODES.NO_PARCELS,
        'Nhóm chưa có kiện nào đã duyệt đóng gói để báo giá.',
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    const carriers = await this.carriersForGroup(group.requires_express_carrier);
    // (14/10/2026) Các dịch vụ hỏi song song (giữ thứ tự hãng/dịch vụ như trước).
    // 12/12/2026 — GHN LIGHT/HEAVY: chỉ hỏi đúng dải cân (< 20 kg ↔ LIGHT, ≥ 20 kg ↔ HEAVY).
    const pairs = carriers.flatMap((carrier) => {
      const chargeableG = totalChargeableForParcels(parcels, carrier.volumetric_divisor);
      return carrier.services
        .filter((service) => serviceFitsChargeableWeight(service.code, chargeableG))
        .map((service) => ({ carrier, service }));
    });
    const quotes: ServiceQuote[] = await Promise.all(
      pairs.map(({ carrier, service }) =>
        carrier.kind === 'live'
          ? // C4 — hãng API: hỏi hãng cho từng kiện; lỗi (sai địa chỉ...) không làm hỏng cả bảng báo giá.
            this.safeLiveQuote(this.toLiveRef(carrier, service), parcels, toLocation)
          : Promise.resolve(quoteService(carrier, service, parcels)),
      ),
    );
    const settings = await this.getSettings();
    const available = quotes.filter((q) => !q.unavailableReason);
    const recommended = pickRecommended(available, settings.strategy, {
      carrierCode: settings.defaultCarrierCode,
      serviceCode: settings.defaultServiceCode,
    });
    return {
      groupId,
      parcelCount: parcels.length,
      customerShippingVnd: (await this.liveCarrier?.customerShippingOf(parcels.flatMap((x) => x.orderIds ?? []))) ?? null,
      strategy: settings.strategy,
      quotes,
      recommended: recommended
        ? {
            carrierCode: recommended.carrierCode,
            serviceCode: recommended.serviceCode,
          }
        : null,
    };
  }

  /** Báo giá đúng 1 dịch vụ đã chọn (dùng khi tạo vận đơn). */
  async quoteChosenService(
    groupId: string,
    carrierCode: string,
    serviceCode: string,
    toLocation?: ToLocationInput | null,
  ): Promise<ServiceQuote> {
    const { carrier, service } = await this.resolveService(
      carrierCode,
      serviceCode,
    );
    const parcels = await this.parcelsOfGroup(groupId);
    if (parcels.length === 0) {
      throw new AppException(
        SHIP_ERROR_CODES.NO_PARCELS,
        'Nhóm chưa có kiện nào đã duyệt đóng gói để báo giá.',
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    this.assertServiceFitsParcelWeight(carrier, service.code, parcels);
    if (carrier.kind === 'live') {
      // C4 — tạo vận đơn với hãng API: báo giá CHẶT (lỗi địa chỉ chặn trước khi tạo vận đơn).
      return this.requireLive().quoteParcels(this.toLiveRef(carrier, service), parcels, toLocation);
    }
    return quoteService(carrier, service, parcels);
  }

  /** Chặn chọn LIGHT khi ≥ 20 kg hoặc HEAVY khi &lt; 20 kg (theo tổng cân tính cước). */
  private assertServiceFitsParcelWeight(
    carrier: Pick<ShippingCarrierDocument, 'volumetric_divisor'>,
    serviceCode: string,
    parcels: ParcelInput[],
  ): void {
    const chargeableG = totalChargeableForParcels(parcels, carrier.volumetric_divisor);
    if (serviceFitsChargeableWeight(serviceCode, chargeableG)) return;
    const kg = (chargeableG / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
    const heavyMinKg = GHN_HEAVY_MIN_CHARGEABLE_G / 1000;
    throw new AppException(
      SHIP_ERROR_CODES.SERVICE_WEIGHT_MISMATCH,
      chargeableG >= GHN_HEAVY_MIN_CHARGEABLE_G
        ? `Cân tính cước ${kg} kg (≥ ${String(heavyMinKg)} kg) — chọn «Hàng nặng», không dùng «Hàng nhẹ».`
        : `Cân tính cước ${kg} kg (< ${String(heavyMinKg)} kg) — chọn «Hàng nhẹ», không dùng «Hàng nặng».`,
      HttpStatus.CONFLICT,
      { serviceCode, totalChargeableG: chargeableG, heavyMinG: GHN_HEAVY_MIN_CHARGEABLE_G },
    );
  }

  // ---------------------------------------------------------- C4: hãng API (GHN)

  /** Hãng + dịch vụ kiểu 'live' theo mã (dùng khi tạo vận đơn ở hãng). */
  async resolveLiveService(carrierCode: string, serviceCode: string): Promise<LiveServiceRef> {
    const { carrier, service } = await this.resolveService(carrierCode, serviceCode);
    if (carrier.kind !== 'live') {
      throw new AppException(
        SHIP_ERROR_CODES.NOT_LIVE_CARRIER,
        `Hãng "${carrierCode}" dùng bảng cước, không gọi API.`,
        HttpStatus.BAD_REQUEST,
        { carrierCode },
      );
    }
    return this.toLiveRef(carrier, service);
  }

  /** true khi (carrier, service) là hãng API — ShipmentsService rẽ nhánh tạo vận đơn ở hãng. */
  async isLiveCarrier(carrierCode: string): Promise<boolean> {
    const carrier = await this.carrierModel.findOne({ code: carrierCode, is_active: true }).select('kind').lean();
    return carrier?.kind === 'live';
  }

  /**
   * 28/10/2026 — địa chỉ hệ thống SẼ gửi hãng cho từng đơn của nhóm (từ đơn, hoặc địa chỉ mô
   * phỏng khi đơn bị che và đang bật demo). FE dùng để điền sẵn 4 ô địa chỉ ở màn Giao hàng.
   * Chỉ đọc: địa chỉ mô phỏng tính lại từ dữ liệu đơn, gọi nhiều lần vẫn ra cùng kết quả.
   */
  async recipientsForGroup(groupId: string): Promise<RecipientPreview[]> {
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    return this.requireLive().previewRecipientsForGroup(group._id);
  }

  requireLive(): LiveCarrierService {
    if (!this.liveCarrier) {
      throw new AppException(
        SHIP_ERROR_CODES.LIVE_CARRIER_UNAVAILABLE,
        'Chưa nạp module đơn vị vận chuyển (carriers) — không gọi được hãng.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return this.liveCarrier;
  }

  private toLiveRef(
    carrier: Pick<ShippingCarrierDocument, 'code' | 'name' | 'volumetric_divisor'>,
    service: ShippingCarrierDocument['services'][number],
  ): LiveServiceRef {
    return {
      carrierCode: carrier.code,
      carrierName: carrier.name,
      volumetricDivisor: carrier.volumetric_divisor,
      serviceCode: service.code,
      serviceName: service.name,
      serviceTypeId: service.carrier_service_type_id ?? null,
    };
  }

  private async safeLiveQuote(ref: LiveServiceRef, parcels: ParcelInput[], toLocation?: ToLocationInput | null): Promise<ServiceQuote> {
    try {
      return await this.requireLive().quoteParcels(ref, parcels, toLocation);
    } catch (error: unknown) {
      const code = error instanceof AppException ? error.errorCode : 'CARRIER_UNAVAILABLE';
      const message = error instanceof Error ? error.message : String(error);
      return {
        carrierCode: ref.carrierCode,
        carrierName: ref.carrierName,
        serviceCode: ref.serviceCode,
        serviceName: ref.serviceName,
        etaMinDays: 0,
        etaMaxDays: 0,
        parcels: [],
        totalChargeableG: 0,
        totalCostVnd: 0,
        isSample: false,
        isLive: true,
        unavailableReason: `${code}: ${message}`,
        assumptions: [],
      };
    }
  }

  // ---------------------------------------------------------- C6: so phương án đóng gói

  /**
   * C6 (14/10/2026) — với 1 hãng/dịch vụ: mỗi kiện, thử mọi thùng xếp vừa (solver của
   * module packing), tính TỔNG = giá thùng + vật tư chèn + phí ship (bảng cước hoặc GHN
   * preview), sắp tăng dần, chỉ ra phương án rẻ nhất và số tiền tiết kiệm so với thùng
   * hiện tại. CHỈ ĐỌC — áp dụng bằng POST /order-groups/:groupId/packing-plan/parcels/:parcelNo/change-box
   * (chưa duyệt) hoặc .../change-box-in-session (đang đóng, chưa niêm phong).
   */
  async packagingOptions(
    groupId: string,
    carrierCode: string,
    serviceCode: string,
    toLocation?: ToLocationInput | null,
  ): Promise<PackagingOptionsResult> {
    if (!this.packingPlanService) {
      throw new AppException(SHIP_ERROR_CODES.NO_PARCELS, 'Chưa nạp module đóng gói.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    const { carrier, service } = await this.resolveService(carrierCode, serviceCode);
    const isLive = carrier.kind === 'live';
    const parcels = await this.packingPlanService.boxOptionsForGroup(groupId);
    if (parcels.length === 0) {
      throw new AppException(SHIP_ERROR_CODES.NO_PARCELS, 'Nhóm chưa có kiện nào để so phương án đóng gói.', HttpStatus.CONFLICT, { groupId });
    }
    const priceOne = async (
      parcelNo: number,
      orderId: string,
      weightG: number,
      outer: { length_mm: number; width_mm: number; height_mm: number },
    ): Promise<{ shipping: number | null; chargeable: number | null; error: string | null }> => {
      const input: ParcelInput = { orderId, cartonIndex: 0, parcelNo, actualG: weightG, outer };
      if (!isLive) {
        const q = quoteService(carrier, service, [input]);
        return { shipping: q.totalCostVnd, chargeable: q.totalChargeableG, error: null };
      }
      const q = await this.safeLiveQuote(this.toLiveRef(carrier, service), [input], toLocation);
      return q.unavailableReason
        ? { shipping: null, chargeable: null, error: q.unavailableReason }
        : { shipping: q.totalCostVnd, chargeable: q.totalChargeableG, error: null };
    };
    const result: PackagingOptionsResult['parcels'] = [];
    for (const p of parcels) {
      const cur = await priceOne(p.parcelNo, p.orderId, p.current.estimatedWeightG, p.current.outerMm);
      const current: PackagingOptionCost = {
        ...p.current,
        chargeableWeightG: cur.chargeable,
        shippingVnd: cur.shipping,
        shippingError: cur.error,
        totalVnd: cur.shipping === null ? null : p.current.boxPriceVnd + p.current.materialsCostVnd + cur.shipping,
        available: null,
        isCurrent: true,
      };
      // hết thùng → không đề xuất (và không tốn lượt gọi hãng)
      const candidates = p.options.filter((o) => o.boxCode !== p.current.boxCode && o.available > 0);
      // (14/10/2026) Hỏi giá các thùng thay thế song song, tối đa QUOTE_CONCURRENCY lượt cùng lúc.
      const priced = await mapWithConcurrency(candidates, QUOTE_CONCURRENCY, (o) =>
        priceOne(p.parcelNo, p.orderId, o.estimatedWeightG, o.outerMm),
      );
      const options: PackagingOptionCost[] = [
        current,
        ...candidates.map((o, i): PackagingOptionCost => {
          const c = priced[i] as { shipping: number | null; chargeable: number | null; error: string | null };
          return {
            ...o,
            chargeableWeightG: c.chargeable,
            shippingVnd: c.shipping,
            shippingError: c.error,
            totalVnd: c.shipping === null ? null : o.boxPriceVnd + o.materialsCostVnd + c.shipping,
            isCurrent: false,
          };
        }),
      ];
      options.sort((a, b) => (a.totalVnd ?? Number.MAX_SAFE_INTEGER) - (b.totalVnd ?? Number.MAX_SAFE_INTEGER) || Number(b.isCurrent) - Number(a.isCurrent));
      const best = options.find((o) => o.totalVnd !== null) ?? null;
      const saving = best && current.totalVnd !== null && best.totalVnd !== null ? Math.max(0, current.totalVnd - best.totalVnd) : 0;
      result.push({ parcelNo: p.parcelNo, orderId: p.orderId, platformOrderId: p.platformOrderId, sealed: p.sealed, options, best, current, savingVnd: saving });
    }
    const totalCurrentVnd = result.reduce((s, r) => s + (r.current.totalVnd ?? 0), 0);
    const totalBestVnd = result.reduce((s, r) => s + (r.best?.totalVnd ?? r.current.totalVnd ?? 0), 0);
    return {
      groupId,
      carrierCode,
      serviceCode,
      isLive,
      parcels: result,
      totalCurrentVnd,
      totalBestVnd,
      totalSavingVnd: result.reduce((s, r) => s + r.savingVnd, 0),
    };
  }

  /** Ghi cước ước tính lên TỪNG KIỆN của kế hoạch (thay cho `null`). */
  async persistCosts(
    groupId: string,
    quote: ServiceQuote,
    session: ClientSession,
  ): Promise<void> {
    const plan = await this.planModel
      .findOne({ order_group_id: new Types.ObjectId(groupId), is_active: true })
      .session(session);
    if (!plan) return;
    const views = parcelsOfPlan(plan);
    const set: Record<string, number> = {};
    for (const q of quote.parcels) {
      const view = views.find((v) => v.orderId === q.orderId && v.indexInOrder === q.cartonIndex);
      const index = view ? plan.parcels.findIndex((p) => p.parcel_no === view.parcelNo) : -1;
      if (index >= 0) set[`parcels.${String(index)}.shipping_cost_vnd`] = q.costVnd;
    }
    if (Object.keys(set).length > 0)
      await this.planModel.updateOne({ _id: plan._id }, { $set: set }, { session });
  }

  private async resolveService(
    carrierCode: string,
    serviceCode: string,
  ): Promise<{
    carrier: ShippingCarrierDocument;
    service: ShippingCarrierDocument['services'][number];
  }> {
    const carrier = await this.carrierModel.findOne({
      code: carrierCode,
      is_active: true,
    });
    const service = carrier?.services.find((s) => s.code === serviceCode);
    if (!carrier || !service) {
      throw new AppException(
        SHIP_ERROR_CODES.SERVICE_NOT_FOUND,
        `Không có dịch vụ "${serviceCode}" của hãng "${carrierCode}" (hoặc đã ngừng dùng).`,
        HttpStatus.NOT_FOUND,
        { carrierCode, serviceCode },
      );
    }
    return { carrier, service };
  }
}
