import { Inject, Injectable } from '@nestjs/common';
import { CARRIER_ADAPTER } from './carrier-adapter.interface';
import type { CarrierAdapter } from './carrier-adapter.interface';
import { AhamoveAdapter } from './adapters/ahamove.adapter';

/** 01/12/2026 — mã hãng Ahamove trong danh mục hãng (shipping_carriers.code), tạo bằng scripts/seed-ahamove-carrier.ts. */
export const AHAMOVE_CARRIER_CODE = 'AHAMOVE';

/**
 * 01/12/2026 — chọn adapter theo HÃNG của vận đơn / báo giá: Ahamove (giao hỏa tốc) có adapter
 * riêng; mọi hãng 'live' khác dùng adapter mặc định (GHN hoặc mock theo CARRIER_MODE).
 */
@Injectable()
export class CarrierRegistry {
  constructor(
    @Inject(CARRIER_ADAPTER) private readonly defaultAdapter: CarrierAdapter,
    private readonly ahamove: AhamoveAdapter,
  ) {}

  forCarrier(carrierCode: string | null | undefined): CarrierAdapter {
    return carrierCode?.trim().toUpperCase() === AHAMOVE_CARRIER_CODE ? this.ahamove : this.defaultAdapter;
  }

  get ahamoveAdapter(): AhamoveAdapter {
    return this.ahamove;
  }
}
