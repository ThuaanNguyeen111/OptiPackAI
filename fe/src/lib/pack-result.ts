import type { PackingPlan } from '../types/packing-plan'
import { platformName } from './platforms'
import { displayRef } from '../utils/displayRef'

export type PackResultParcel = {
  parcelNo: number
  boxCode: string
  weightKg: number | null
  photoUrls: string[]
}

export type PackResult = {
  groupId: string
  /** "AURELLE NG-261126-…" — chụp lại lúc đóng xong, vì hàng đợi chuyển sang nhóm khác ngay sau đó. */
  label: string
  parcels: PackResultParcel[]
}

export function buildPackResult(
  group: { id: string; platform: string; groupCode?: string | null },
  plan: PackingPlan,
): PackResult {
  return {
    groupId: group.id,
    label: `${platformName(group.platform)} ${displayRef(group.groupCode, '')}`.trim(),
    // Kiện của đơn đã hủy (chờ tháo / đã tháo) không thuộc kết quả đóng gói.
    parcels: plan.parcels
      .filter((parcel) => parcel.status !== 'to_unpack' && parcel.status !== 'voided')
      .map((parcel) => ({
        parcelNo: parcel.parcelNo,
        boxCode: parcel.box.code,
        weightKg: parcel.actualWeightKg,
        photoUrls: parcel.sealPhotoUrls ?? [],
      })),
  }
}
