import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { MoneyInput } from '../components/ui/Input'
import { mapUnitCost, unitCostText } from './unit-cost'

function Harness({ onValue }: { onValue: (v: number | undefined) => void }) {
  const [value, setValue] = useState<number | undefined>()
  return (
    <MoneyInput
      label="Giá"
      value={value}
      onValueChange={(next) => {
        setValue(next)
        onValue(next)
      }}
    />
  )
}

describe('giá nhập', () => {
  it('không có field thì ẩn, null thì "Chưa có giá", ước tính thì ghi rõ', () => {
    expect(unitCostText(mapUnitCost({}), true)).toBeNull()
    expect(unitCostText(mapUnitCost({ unitCostVnd: null, unitCostSource: null }), true)).toBe('Chưa có giá')
    expect(unitCostText(mapUnitCost({ unitCostVnd: 90000, unitCostSource: 'entered' }), true)).toBe('90.000 đ')
    expect(unitCostText(mapUnitCost({ unitCostVnd: 90000, unitCostSource: 'estimated' }), true)).toBe('90.000 đ (ước tính)')
  })

  it('ô tiền chấm hàng nghìn, dán "90.000" ra 90000, xoá hết thì trống', () => {
    let last: number | undefined
    render(<Harness onValue={(v) => (last = v)} />)
    const input = screen.getByLabelText('Giá') as HTMLInputElement
    fireEvent.change(input, { target: { value: '90.000' } })
    expect(last).toBe(90000)
    expect(input.value).toBe('90.000')
    fireEvent.change(input, { target: { value: '' } })
    expect(last).toBeUndefined()
    expect(input.value).toBe('')
  })
})
