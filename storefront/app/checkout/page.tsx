'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { useCart } from '@/components/cart/cart-provider'
import { ApiError, checkout, getCurrentCustomer, getDeliveryOptions, getNextOrderSequence, isCustomerSignedIn } from '@optipack/storefront-core/api-client'
import { DEMO_PROVINCE_NAME, DEMO_WARD_NAME, demoCheckoutPrefill } from '@optipack/storefront-core/demo-checkout'
import { normalizeText } from '@optipack/storefront-core/product-pricing'
import { getShippingFee, type DeliveryOption } from '@optipack/storefront-core/order-pricing'
import type { DeliveryOptionView } from '@optipack/storefront-core/types'
import { getAllProvince, getDistrictsByProvinceId } from 'vietnam-divisions-js/provinces'
import { getCommunesByDistrictId } from 'vietnam-divisions-js/districts'
import { getAllProvinces, getCommunesByProvinceId } from 'vietnam-divisions-js/v3'

type AddressMode = 'pre-merger' | 'post-merger'

type ShippingAddress = {
  recipient_name: string
  phone: string
  province: string
  district: string
  ward: string
  address_line: string
}

type OldProvince = Awaited<ReturnType<typeof getAllProvince>>[number]
type OldDistrict = Awaited<ReturnType<typeof getDistrictsByProvinceId>>[number]
type OldCommune = Awaited<ReturnType<typeof getCommunesByDistrictId>>[number]
type NewProvince = Awaited<ReturnType<typeof getAllProvinces>>[number]
type NewCommune = Awaited<ReturnType<typeof getCommunesByProvinceId>>[number]

const emptyAddress: ShippingAddress = {
  recipient_name: '',
  phone: '',
  province: '',
  district: '',
  ward: '',
  address_line: '',
}

function formatVnd(value: number) {
  return `${value.toLocaleString('en-US')}₫` // 21/12/2026 — dấu phẩy: 80,000₫
}

function formatClock(iso: string) {
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
}

export default function CheckoutPage() {
  const router = useRouter()
  const { items, total, clear } = useCart()
  const [address, setAddress] = useState<ShippingAddress>(emptyAddress)
  // 22/10/2026 — chỉ dùng địa chỉ MỚI 2 cấp (tỉnh + phường): GHN nhận kiểu này khi tạo vận đơn;
  // địa chỉ cũ (phường không kèm mã quận) GHN báo "Sai thông tin đầu vào".
  const [addressMode] = useState<AddressMode>('post-merger')
  const [oldProvinces, setOldProvinces] = useState<OldProvince[]>([])
  const [oldDistricts, setOldDistricts] = useState<OldDistrict[]>([])
  const [oldCommunes, setOldCommunes] = useState<OldCommune[]>([])
  const [newProvinces, setNewProvinces] = useState<NewProvince[]>([])
  const [newCommunes, setNewCommunes] = useState<NewCommune[]>([])
  const [loadingLocations, setLoadingLocations] = useState(true)
  const paymentMethod = 'cod' as const
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [placedOrderId, setPlacedOrderId] = useState('')
  const [clientOrderId] = useState(() => crypto.randomUUID())
  // 29/10/2026 — giao tiêu chuẩn / hỏa tốc: BE báo phí + hỏa tốc có chọn được không (vùng, giờ 8:00–14:00 T2–T7).
  const [deliveryOption, setDeliveryOption] = useState<DeliveryOption>('standard')
  const [deliveryOptions, setDeliveryOptions] = useState<DeliveryOptionView[]>([])
  const [optionsTick, setOptionsTick] = useState(0)

  useEffect(() => {
    let current = true
    setLoadingLocations(true)
    setOldDistricts([])
    setOldCommunes([])
    setNewCommunes([])

    async function loadProvinces() {
      try {
        if (addressMode === 'pre-merger') {
          setOldProvinces(await getAllProvince())
        } else {
          setNewProvinces(await getAllProvinces())
        }
      } finally {
        if (current) setLoadingLocations(false)
      }
    }

    void loadProvinces()
    return () => {
      current = false
    }
  }, [addressMode])

  useEffect(() => {
    if (!address.province) return
    let current = true

    async function loadChildren() {
      if (addressMode === 'pre-merger') {
        const districts = await getDistrictsByProvinceId(address.province)
        if (!current) return
        setOldDistricts(districts)
        setOldCommunes([])
      } else {
        const communes = await getCommunesByProvinceId(address.province)
        if (!current) return
        setNewCommunes(communes)
      }
    }

    void loadChildren()
    return () => {
      current = false
    }
  }, [address.province, addressMode])

  useEffect(() => {
    if (addressMode !== 'pre-merger' || !address.district) return
    let current = true

    async function loadCommunes() {
      const communes = await getCommunesByDistrictId(address.district)
      if (current) setOldCommunes(communes)
    }

    void loadCommunes()
    return () => {
      current = false
    }
  }, [address.district, addressMode])

  // 21/12/2026 (Thuận chốt) — chưa đăng nhập thì báo ngay đầu trang + khoá nút Đặt hàng (trước đây bấm xong mới bị
  // chuyển sang trang đăng nhập). Đã đăng nhập thì điền sẵn tên/SĐT/số nhà demo theo số thứ tự đơn của web.
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const prefilled = useRef({ contact: false, province: false, ward: false })
  useEffect(() => {
    let active = true
    void (async () => {
      const ok = await isCustomerSignedIn(true)
      if (!active) return
      setSignedIn(ok)
      if (!ok || prefilled.current.contact) return
      prefilled.current.contact = true
      const { sequence } = await getNextOrderSequence().catch(() => ({ sequence: 1 }))
      if (!active) return
      const demo = demoCheckoutPrefill(sequence)
      setAddress((current) => ({
        ...current,
        recipient_name: current.recipient_name || demo.recipientName,
        phone: current.phone || demo.phone,
        address_line: current.address_line || demo.street,
      }))
    })()
    return () => { active = false }
  }, [])
  // Chọn sẵn TP.HCM rồi phường Bình Lợi Trung (một lần; khách đổi được).
  useEffect(() => {
    if (prefilled.current.province || address.province || newProvinces.length === 0) return
    prefilled.current.province = true
    const hcm = newProvinces.find((province) => normalizeText(province.name).includes(normalizeText(DEMO_PROVINCE_NAME)))
    if (hcm) setAddress((current) => (current.province ? current : { ...current, province: hcm.idProvince, district: '', ward: '' }))
  }, [newProvinces, address.province])
  useEffect(() => {
    if (prefilled.current.ward || address.ward || newCommunes.length === 0) return
    prefilled.current.ward = true
    const ward = newCommunes.find((commune) => normalizeText(commune.name).includes(normalizeText(DEMO_WARD_NAME)))
    if (ward) setAddress((current) => (current.ward ? current : { ...current, ward: ward.idCommune }))
  }, [newCommunes, address.ward])

  // Gửi đúng tên tỉnh, phường sẽ nằm trong đơn, để phí hiện ở đây bằng phí BE tính lúc đặt.
  const provinceName = (addressMode === 'pre-merger' ? oldProvinces : newProvinces).find((province) => province.idProvince === address.province)?.name ?? ''
  const wardName = (addressMode === 'pre-merger' ? oldCommunes : newCommunes).find((commune) => commune.idCommune === address.ward)?.name ?? ''
  const cartKey = items.map((item) => `${item.variant.id}:${String(item.quantity)}`).join(',')
  // 01/12/2026 — phí hỏa tốc Ahamove theo quãng đường: gửi cả số nhà, chờ khách gõ xong (0,8 giây) mới hỏi lại.
  const [street, setStreet] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setStreet(address.address_line.trim()), 800)
    return () => window.clearTimeout(timer)
  }, [address.address_line])

  useEffect(() => {
    let current = true
    getDeliveryOptions({ province: provinceName || undefined, ward: wardName || undefined, street: street || undefined, subtotal: total, items: items.map((item) => ({ variantId: item.variant.id, quantity: item.quantity })) })
      .then((result) => {
        if (!current) return
        // Hỏa tốc xét theo tên phường mới: chọn địa chỉ cũ thì chưa giao hỏa tốc được, như trước.
        setDeliveryOptions(addressMode === 'pre-merger'
          ? result.options.map((option) => (option.code === 'express' ? { ...option, available: false, unavailableText: 'Chọn tỉnh/thành và phường/xã để xem có giao hỏa tốc không.', promisedDeliveryAt: null } : option))
          : result.options)
      })
      .catch(() => { if (current) setDeliveryOptions([]) })
    return () => { current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cartKey đại diện cho items
  }, [provinceName, wardName, street, total, cartKey, addressMode, optionsTick])

  // Khung giờ hỏa tốc đóng lúc 14:00 — tải lại mỗi phút để nút không còn chọn được khi hết giờ.
  useEffect(() => {
    const timer = window.setInterval(() => setOptionsTick((tick) => tick + 1), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const expressView = deliveryOptions.find((option) => option.code === 'express')
  useEffect(() => {
    if (deliveryOption === 'express' && expressView && !expressView.available) setDeliveryOption('standard')
  }, [deliveryOption, expressView])

  const shippingFee = deliveryOptions.find((option) => option.code === deliveryOption)?.feeVnd ?? getShippingFee(deliveryOption)

  function changeAddress(field: keyof ShippingAddress, value: string) {
    setAddress((current) => {
      const next = { ...current, [field]: value }
      if (field === 'province') {
        next.district = ''
        next.ward = ''
      }
      if (field === 'district') next.ward = ''
      return next
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    if (!localStorage.getItem('kaira-customer')) {
      try {
        const result = await getCurrentCustomer()
        localStorage.setItem('kaira-customer', JSON.stringify(result.customer))
        window.dispatchEvent(new Event('kaira-auth-changed'))
      } catch {
        router.push('/auth/login?returnTo=/checkout')
        return
      }
    }

    try {
      const selectedProvince = provinces.find((province) => province.idProvince === address.province)
      const selectedDistrict = oldDistricts.find((district) => district.idDistrict === address.district)
      const selectedWard = addressMode === 'post-merger'
        ? newCommunes.find((commune) => commune.idCommune === address.ward)
        : oldCommunes.find((commune) => commune.idCommune === address.ward)
      const shippingAddress = addressMode === 'post-merger'
        ? {
            recipient_name: address.recipient_name.trim(),
            phone: address.phone.replace(/[\s.()-]/g, '').replace(/^\+?84(?=\d{9}$)/, '0'), // 07/12/2026: nhận cả +84
            province: selectedProvince?.name ?? address.province,
            ward: selectedWard?.name ?? address.ward,
            address_line: address.address_line,
          }
        : {
            ...address,
            province: selectedProvince?.name ?? address.province,
            district: selectedDistrict?.name ?? address.district,
            ward: selectedWard?.name ?? address.ward,
          }
      const order = await checkout({
        items: items.map((item) => ({ variant_id: item.variant.id, quantity: item.quantity })),
        shippingAddress,
        paymentMethod,
        clientOrderId,
        deliveryOption,
        quotedShippingFee: shippingFee,
      })
      clear()
      setDone(`Đặt hàng thành công: ${order.orderNumber}`)
      setPlacedOrderId(order.id)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        localStorage.removeItem('kaira-customer')
        window.dispatchEvent(new Event('kaira-auth-changed'))
        router.push('/auth/login?returnTo=/checkout')
        return
      }
      setOptionsTick((tick) => tick + 1) // hãng vừa đổi giá, hoặc hỏa tốc vừa đóng (quá 14:00...) → tải lại lựa chọn
      setError(err instanceof Error ? err.message : 'Không thể tạo đơn hàng')
    }
  }

  if (done) return <><Header /><main className="page-shell"><div className="success"><h1>Cảm ơn bạn!</h1><p>{done}</p>{placedOrderId && <Link className="button" href={`/account/orders/${placedOrderId}`}>Theo dõi đơn hàng</Link>} <Link className="button" href="/shop">Tiếp tục mua sắm</Link></div></main><Footer /></>
  if (!items.length) return <><Header /><main className="page-shell"><div className="empty">Giỏ hàng đang trống. <Link href="/shop">Quay lại cửa hàng →</Link></div></main><Footer /></>

  const provinces = addressMode === 'pre-merger' ? oldProvinces : newProvinces
  const grandTotal = total + shippingFee

  return <>
    <Header />
    <main className="page-shell">
      <div className="page-title checkout-page-title"><span className="eyebrow">Sắp là của bạn</span><h1>Thanh toán</h1></div>
      <div className="checkout-layout">
      <div className="form-card checkout-form-card">
        {signedIn === false && <div className="checkout-login-required" role="alert">
          <strong>Bạn cần đăng nhập trước khi đặt hàng.</strong>
          <p>Đăng nhập xong bạn sẽ quay lại đúng trang này, giỏ hàng vẫn giữ nguyên.</p>
          <Link className="button" href="/auth/login?returnTo=/checkout">Đăng nhập</Link>
        </div>}
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="form-field">
              Họ và tên người nhận
              <input required maxLength={100} value={address.recipient_name} placeholder="Nhập họ và tên" onChange={(event) => changeAddress('recipient_name', event.target.value)} />
            </label>
            <label className="form-field">
              Số điện thoại
              <input required type="tel" inputMode="tel" maxLength={17} pattern="(\+?84|0)[0-9\s.\-]{9,13}" title="10 số bắt đầu bằng 0, hoặc +84" value={address.phone} placeholder="VD 0912345678" onChange={(event) => changeAddress('phone', event.target.value)} />
            </label>
          </div>

          <p className="form-hint">
            Địa chỉ theo đơn vị hành chính <strong>mới</strong> (tỉnh/thành + phường/xã, không còn quận/huyện).
            Chọn đúng phường của số nhà — đơn vị vận chuyển đối chiếu số nhà với phường, chọn sai sẽ không giao được.
          </p>

          <div className="form-grid">
            <label className="form-field">
              Tỉnh / Thành phố
              <select required value={address.province} disabled={loadingLocations} onChange={(event) => changeAddress('province', event.target.value)}>
                <option value="">{loadingLocations ? 'Đang tải danh sách...' : 'Chọn tỉnh / thành phố'}</option>
                {provinces.map((province) => <option key={province.idProvince} value={province.idProvince}>{province.name}</option>)}
              </select>
            </label>

            {addressMode === 'pre-merger' ? <>
              <label className="form-field">
                Quận / Huyện
                <select required value={address.district} disabled={!address.province} onChange={(event) => changeAddress('district', event.target.value)}>
                  <option value="">{address.province ? 'Chọn quận / huyện' : 'Chọn tỉnh / thành phố trước'}</option>
                  {oldDistricts.map((district) => <option key={district.idDistrict} value={district.idDistrict}>{district.name}</option>)}
                </select>
              </label>
              <label className="form-field full">
                Phường / Xã
                <select required value={address.ward} disabled={!address.district} onChange={(event) => changeAddress('ward', event.target.value)}>
                  <option value="">{address.district ? 'Chọn phường / xã' : 'Chọn quận / huyện trước'}</option>
                  {oldCommunes.map((commune) => <option key={commune.idCommune} value={commune.idCommune}>{commune.name}</option>)}
                </select>
              </label>
            </> : <label className="form-field">
              Phường / Xã
              <select required value={address.ward} disabled={!address.province} onChange={(event) => changeAddress('ward', event.target.value)}>
                <option value="">{address.province ? 'Chọn phường / xã' : 'Chọn tỉnh / thành phố trước'}</option>
                {newCommunes.map((commune) => <option key={commune.idCommune} value={commune.idCommune}>{commune.name}</option>)}
              </select>
            </label>}

            <label className="form-field full">
              Số nhà, tên đường
              <input required maxLength={255} value={address.address_line} placeholder="Ví dụ: 12 Nguyễn Huệ" onChange={(event) => changeAddress('address_line', event.target.value)} />
            </label>
          </div>

          <h3>Cách giao hàng</h3>
          <div className="radio-list delivery-options">
            {(deliveryOptions.length ? deliveryOptions : [
              { code: 'standard', label: 'Giao tiêu chuẩn', feeVnd: getShippingFee(), listFeeVnd: getShippingFee(), available: true, unavailableReason: null, unavailableText: null, promise: '', promisedDeliveryAt: null } satisfies DeliveryOptionView,
            ]).map((option) => <label key={option.code} className={option.available ? 'delivery-option' : 'delivery-option disabled'}>
              <input
                type="radio"
                name="delivery_option"
                value={option.code}
                checked={deliveryOption === option.code}
                disabled={!option.available}
                onChange={() => setDeliveryOption(option.code)}
              />
              <span>
                <strong>{option.label}</strong>{' — '}
                {formatVnd(option.feeVnd)}
                {option.promise && <small className="delivery-option-note">{option.promise}</small>}
                {option.available && option.promisedDeliveryAt && <small className="delivery-option-note">Đặt ngay: dự kiến giao trước {formatClock(option.promisedDeliveryAt)} hôm nay.</small>}
                {!option.available && option.unavailableText && <small className="delivery-option-note">{option.unavailableText}</small>}
              </span>
            </label>)}
          </div>

          <h3>Phương thức thanh toán</h3>
          <div className="radio-list">
            <label><input type="radio" checked readOnly /> Thanh toán khi nhận hàng (COD)</label>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button" type="submit" disabled={signedIn !== true} title={signedIn === false ? 'Đăng nhập để đặt hàng' : undefined}>Xác nhận đặt hàng</button>
        </form>
      </div>
      <aside className="checkout-summary" aria-labelledby="checkout-summary-title">
        <span className="eyebrow">Đơn hàng của bạn</span>
        <h2 id="checkout-summary-title">Tóm tắt đơn hàng</h2>
        <div className="checkout-summary-items">
          {items.map((item) => {
            const imageUrl = item.variant.imageUrl ?? item.product.thumbnailUrl
            return <div className="checkout-summary-item" key={item.variant.id}>
              <div className="checkout-summary-image">
                {imageUrl ? <Image src={imageUrl} alt={item.product.name} fill sizes="64px" /> : null}
              </div>
              <div>
                <h3>{item.product.name}</h3>
                <p>{item.variant.variantName}</p>
                <p>Số lượng: {item.quantity}</p>
              </div>
              <strong className="checkout-summary-price">{formatVnd(item.variant.price * item.quantity)}</strong>
            </div>
          })}
        </div>
        <div className="checkout-summary-line"><span>Tạm tính</span><strong>{formatVnd(total)}</strong></div>
        <div className="checkout-summary-line"><span>Vận chuyển{deliveryOption === 'express' ? ' (hỏa tốc 3 giờ)' : ''}</span><strong>{formatVnd(shippingFee)}</strong></div>
        <div className="checkout-summary-total"><span>Tổng thanh toán</span><strong>{formatVnd(grandTotal)}</strong></div>
        <Link className="checkout-cart-link" href="/cart">← Chỉnh sửa giỏ hàng</Link>
      </aside>
      </div>
    </main>
    <Footer />
  </>
}
