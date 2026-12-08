import type { ReactNode } from 'react'
import { Barcode } from './Barcode'
import { HandlingMarks } from './PackedCartonIllustration'

const SERVICES = [
  {
    title: 'Chọn thùng vừa nhất',
    body: 'Thử nhiều cách xếp trên những cỡ thùng còn trong kho, rồi chọn thùng nhỏ nhất chứa vừa.',
  },
  {
    title: 'Không bán trùng hàng',
    body: 'Món đã có đơn được giữ chỗ, nên hai sàn không bán cùng một món.',
  },
  {
    title: 'Hàng nhập trước, xuất trước',
    body: 'Tồn kho theo từng ô và từng lô. Lô cũ luôn được lấy trước.',
  },
  {
    title: 'Trả hàng, dùng lại thùng',
    body: 'Kho kiểm hàng hoàn rồi nhập lại. Thùng còn tốt để dành cho đơn sau.',
  },
  {
    title: 'Đúng người, đúng màn hình',
    body: 'Mỗi vai trò chỉ thấy phần việc của mình, do Admin chọn.',
  },
  {
    title: 'Xem lại được mọi bước',
    body: 'Mỗi lần đổi trạng thái đều ghi lại ai làm và lúc nào.',
  },
] as const

export function EditorialServices(): ReactNode {
  return (
    <section id="services" className="ed-on-label ed-wrap">
      <div className="ed-label">
        <div className="ed-label-head">
          <h2 className="ed-title">Những việc kho không phải tự nhớ</h2>
          <svg viewBox="-2 -2 158 50" aria-hidden>
            <HandlingMarks />
          </svg>
        </div>
        <dl className="ed-label-cells">
          {SERVICES.map((item) => (
            <div key={item.title}>
              <dt className="text-lg font-semibold text-ed-ink">{item.title}</dt>
              <dd className="m-0 mt-2 text-base leading-relaxed text-ed-ink-soft">{item.body}</dd>
            </div>
          ))}
        </dl>
        <Barcode className="ed-barcode" />
      </div>
    </section>
  )
}
