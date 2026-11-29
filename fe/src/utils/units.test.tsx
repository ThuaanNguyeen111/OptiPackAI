import { describe, expect, it } from 'vitest'
import { planWeights, type PackingPlan } from '../types/packing-plan'
import { cmToMm, formatDimsMmAsCm, formatGAsKg, gToKg, kgToG, mmToCm } from './units'

describe('units (AOFP-358)', () => {
  it('đổi mm ↔ cm, g ↔ kg; hiển thị cm/kg kiểu vi-VN', () => {
    expect(cmToMm(30)).toBe(300)
    expect(cmToMm(12.35)).toBe(124)
    expect(kgToG(0.3)).toBe(300)
    expect(mmToCm(356)).toBe(35.6)
    expect(gToKg(350)).toBe(0.35)
    expect(formatDimsMmAsCm(300, 200, 20)).toBe('30 × 20 × 2 cm')
    expect(formatDimsMmAsCm(350, 250, 200)).toBe('35 × 25 × 20 cm')
    expect(formatGAsKg(300)).toBe('0,3 kg')
    expect(formatGAsKg(200)).toBe('0,2 kg')
  })

  it('3 số cân của kế hoạch lấy từ số BE: thùng 35 × 25 × 20 cm, cân 1,2 kg, hệ số 5000 → quy đổi 3,5 kg, tính cước 3,5 kg', () => {
    const plan = {
      parcels: [
        {
          box: { outerMm: { lengthMm: 350, widthMm: 250, heightMm: 200 } },
          estimatedWeightG: 1100,
          actualWeightKg: 1.2,
          volumetricWeightG: 3500,
          billableWeightG: 3500,
        },
      ],
    } as unknown as PackingPlan
    expect(planWeights(plan)).toEqual({
      actualKg: 1.2,
      actualIsEstimate: false,
      volumetricKg: 3.5,
      billableKg: 3.5,
      byVolumetric: true,
      boxSizes: ['35 × 25 × 20 cm'],
    })
  })

  it('kiện chưa cân → cân thật là ước tính', () => {
    const plan = {
      parcels: [
        { box: { outerMm: { lengthMm: 200, widthMm: 150, heightMm: 100 } }, estimatedWeightG: 800, actualWeightKg: null, volumetricWeightG: 600, billableWeightG: 1000 },
      ],
    } as unknown as PackingPlan
    expect(planWeights(plan)).toMatchObject({ actualKg: 0.8, actualIsEstimate: true, byVolumetric: false, billableKg: 1 })
  })
})
