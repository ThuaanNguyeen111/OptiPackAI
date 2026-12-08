'use client'

import { CartProvider as CoreCartProvider } from '@optipack/storefront-core/cart-provider'
import { CartAddedNotice } from '@/components/cart/cart-added-notice'

export { useCart } from '@optipack/storefront-core/cart-provider'

// Bọc ở client: layout là server component, không truyền hàm render được.
export function CartProvider({ children }: { children: React.ReactNode }) {
  return <CoreCartProvider renderNotice={(notice, close) => <CartAddedNotice notice={notice} onClose={close} />}>{children}</CoreCartProvider>
}
