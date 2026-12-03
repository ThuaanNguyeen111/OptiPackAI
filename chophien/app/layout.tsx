import type { Metadata } from 'next'
import { Archivo, Barlow_Condensed, Patrick_Hand } from 'next/font/google'
import './globals.css'
import { CartProvider } from '@/components/cart/cart-provider'
import { siteConfig } from '@/lib/site-config'

// next/font tải font lúc build rồi tự phục vụ — không gọi Google Fonts lúc chạy.
const display = Barlow_Condensed({ subsets: ['vietnamese', 'latin'], weight: ['600', '700', '800'], variable: '--font-display' })
const body = Archivo({ subsets: ['vietnamese', 'latin'], variable: '--font-body' })
const hand = Patrick_Hand({ subsets: ['vietnamese', 'latin'], weight: '400', variable: '--font-hand' })

export const metadata: Metadata = { title: siteConfig.title, description: siteConfig.description }

// suppressHydrationWarning: tiện ích trình duyệt (Grammarly…) tự gắn thuộc tính vào <body> trước khi React chạy → cảnh báo hydration giả.
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="vi" className={`${display.variable} ${body.variable} ${hand.variable}`}><body suppressHydrationWarning>
    {/*
      DIRECTION CONTRACT — Chợ Phiên (impeccable, persuade, seed 6a29f0e0, hướng #5 được giao)
      THESIS: Sổ hoá đơn nhiều liên của sạp chợ — mỗi món là một dòng phiếu ghi rõ giá phiên, giá gốc gạch ngang, số còn lại;
        giảm giá là con dấu mực đỏ đóng lệch tay. Khách trẻ săn deal tin vì thấy con số, không vì lời quảng cáo.
      OWN-WORLD: giấy liên trắng/hồng/vàng, mực than xanh tím (carbon), mực dấu đỏ, đường xé răng cưa, dòng kẻ chấm dẫn giá,
        chữ đậm hẹp như số in máy đánh số, chữ tay bút bi cho ghi chú. Không flash sale, không đếm ngược: "phiên" chỉ là giọng.
      STORY: vào chợ → lướt phiếu giá trong ngày → chọn món → nhận phiếu giao (đơn) có đủ dòng chi phí.
      FIRST VIEWPORT: trái là câu chính + tìm kiếm; phải là một tờ phiếu thật liệt kê các món đang giảm nhiều nhất (từ dữ liệu, không bịa).
      FORM: nền giấy sáng (khách lướt điện thoại ban ngày); lưới phiếu thẳng hàng, số tabular; một khoảnh khắc chuyển động duy nhất:
        dấu "đã thêm" đóng xuống khi thêm vào giỏ.
      RAISES (challenger bị loại vẫn góp kỷ luật):
        - Đông Hồ (competitive): bảng mực phẳng giới hạn — 3 mực + giấy, không gradient trang trí.
        - split-flap concourse: mọi con số giá/số lượng dùng tabular-nums, căn phải theo cột.
        - ANSI BBS: căn ô ký tự cố định chỉ cho mã đơn/mã SKU.
        - moon-shadow bazaar: một hướng nguồn sáng duy nhất cho bóng (từ trên-trái, lệch xuống).
        - jacquard brocade: mô-đun khoảng cách 4px, không giá trị lẻ.
        - itasha vinyl: viền cắt sticker chỉ dùng cho con dấu giảm giá, không lan sang chỗ khác.
      FINISH: tsc + next build xanh; chạy thử 360px và 1280px; tương phản AA; không eyebrow; trạng thái rỗng/lỗi/hết hàng đủ.
    */}
    <CartProvider>{children}</CartProvider>
  </body></html>
}
