import { volumetricWeightG } from '../../../common/utils/units';
import { validateCandidate } from '../../packaging/engine/validator';
import type { BoxSpec, PackingUnit, Placement, Violation } from '../../packaging/engine/types';
import { billableWeightG, type ChargeRule } from './objective';

/**
 * ===================================================================
 * Kiểm lại kế hoạch ĐÃ LƯU (AOFP-575) — không chạy lại bộ tìm kiếm
 * ===================================================================
 * Hình học: đưa tọa độ đã lưu qua validator độc lập (validator.ts).
 * Cước: tính lại cân quy đổi từ kích thước ngoài, so với số đã lưu, rồi
 * ra cân tính cước theo công thức của hãng. Admin dùng để chứng minh kết quả.
 * ===================================================================
 */

export interface BillableFormula {
  outer_mm: { length_mm: number; width_mm: number; height_mm: number };
  divisor: number;
  volumetric_g: number;
  stored_volumetric_g: number;
  /** Cân thật nếu đã cân lúc đóng, chưa cân thì cân ước tính (hàng + thùng + vật tư). */
  weight_g: number;
  weight_source: 'actual' | 'estimated';
  step_g: number;
  billable_g: number;
  /** Cân quy đổi tính lại = số đã lưu. */
  matches: boolean;
  /** false = kế hoạch cũ chưa lưu hệ số chia lúc tính; `divisor` là luật hãng hiện tại. */
  rule_snapshot: boolean;
}

export interface ParcelVerification {
  /** null = không có tọa độ 3D để kiểm (kiện đóng tay / chỉ có số đo). */
  violations: Violation[] | null;
  formula: BillableFormula;
}

export interface ParcelToVerify {
  /** Thùng đúng như đã đóng (sau cắt hạ nếu có). */
  box: BoxSpec;
  /** Món theo hình dạng lúc xếp (đã gập nếu tọa độ ghi gập). */
  units: PackingUnit[];
  placements: Placement[];
  weight_g: number;
  weight_source: 'actual' | 'estimated';
  stored_volumetric_g: number;
  rule_snapshot: boolean;
}

export function verifyParcel(parcel: ParcelToVerify, charge: ChargeRule): ParcelVerification {
  const volumetric = volumetricWeightG(parcel.box.outer, charge.volumetricDivisor);
  const billable = billableWeightG(parcel.weight_g, volumetric, charge.billingStepG);
  return {
    violations:
      parcel.placements.length > 0 ? validateCandidate(parcel.units, parcel.box, parcel.placements) : null,
    formula: {
      outer_mm: { ...parcel.box.outer },
      divisor: charge.volumetricDivisor,
      volumetric_g: volumetric,
      stored_volumetric_g: parcel.stored_volumetric_g,
      weight_g: parcel.weight_g,
      weight_source: parcel.weight_source,
      step_g: charge.billingStepG,
      billable_g: billable,
      matches: parcel.stored_volumetric_g === volumetric,
      rule_snapshot: parcel.rule_snapshot,
    },
  };
}
