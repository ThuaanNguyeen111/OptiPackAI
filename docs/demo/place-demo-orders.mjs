#!/usr/bin/env node
/**
 * Đặt đơn demo trên web Chợ Phiên (store.optipack.io.vn) đúng đường khách thật đi:
 * đăng ký/đăng nhập khách → checkout COD → BE tự bắn webhook → OptiPack nhận đơn, gộp nhóm, giữ tồn, giao việc lấy hàng.
 *
 *   node docs/demo/place-demo-orders.mjs              # đặt 3 đơn chuẩn bị sẵn: H1, H2 (cùng khách, cùng SĐT, địa chỉ gõ khác
 *                                                     #   → hệ thống KHÔNG tự gộp, 2 nhóm riêng để demo bấm gộp tay) + B1
 *   node docs/demo/place-demo-orders.mjs live         # đặt đơn C1 — để bấm trong buổi demo nếu không đặt tay trên web
 *   node docs/demo/place-demo-orders.mjs chuado      # 1 đơn Chợ Phiên có VAY-005-TRANG-S — dòng Chợ Phiên của SKU này để "chưa đo" (12/12) → lấy hàng xong nhóm vào tab Kẹt
 *   DEMO_RUN=demo-20261218 node docs/demo/place-demo-orders.mjs brkga   # đơn 5 món (mũ, dép, khoác, áo thun, kính) → BRKGA + CP-SAT ở tab Vì sao chọn
 *   node docs/demo/place-demo-orders.mjs twoshop      # 1 đơn AURELLE + 1 đơn Chợ Phiên, cùng tài khoản + cùng người nhận
 *   node docs/demo/place-demo-orders.mjs cancel ha KA-XXXX KA-YYYY        # khách huỷ đơn (chỉ khi đơn trên shop còn chờ xử lý)
 *   node docs/demo/place-demo-orders.mjs cancel thi@aurelle KA-XXXX       # huỷ đơn ở shop AURELLE
 *
 * Chạy lại an toàn: client_order_id cố định nên đơn đã đặt thì BE trả lại đơn cũ, không tạo trùng.
 * Muốn bộ đơn mới (diễn tập xong, demo thật), đổi DEMO_RUN bên dưới.
 */
const API = process.env.DEMO_API ?? 'https://api.optipack.io.vn'
const DEFAULT_STORE = 'chophien'
const DEMO_RUN = process.env.DEMO_RUN ?? 'demo-20261210'
const PASSWORD = 'Demo@2026'

const ADDRESS = { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Thành' }
const CUSTOMERS = {
  ha: { name: 'Nguyễn Thu Hà', email: 'demo.thuha@example.com', phone: '0901234561', address_line: '25 Lê Lợi' },
  bao: { name: 'Trần Quốc Bảo', email: 'demo.quocbao@example.com', phone: '0901234562', address_line: '88 Lê Thánh Tôn' },
  chau: { name: 'Lê Minh Châu', email: 'demo.minhchau@example.com', phone: '0901234563', address_line: '40 Pasteur' },
  // Tài khoản khách có sẵn ở cả 2 shop (mật khẩu đặt lại 10/12); không đăng ký mới.
  thi: { name: 'Trung Thi', email: 'trungmao1207@gmail.com', phone: '0905749864', address_line: '12 Nguyễn Du', password: 'Trungmao@2026', noRegister: true },
}
const ORDERS = {
  prepared: [
    { key: 'H1', who: 'ha', items: [['AOTHUN-001-BE-M', 1], ['QUANDAI-006-DEN-M', 1]], note: 'Đơn demo H1' },
    // Cùng SĐT nhưng khách gõ địa chỉ kiểu khác → khoá gộp khác → nhóm riêng; nhân viên gộp tay lúc demo.
    { key: 'H2', who: 'ha', address_line: 'Số 25 đường Lê Lợi', items: [['MATKINH-010-DEN-52', 1], ['DAM-004-DEN-M', 1]], note: 'Đơn demo H2 (cùng khách H1)' },
    { key: 'B1', who: 'bao', items: [['DEP-008-TRANG-28', 1], ['MU-011-XANHDUONG-54', 1], ['KHOAC-003-TRANG-L', 1]], note: 'Đơn demo B1' },
  ],
  // Ca "SKU chưa đo": product_master Chợ Phiên VAY-005-TRANG-S đặt needs_measurement (số đo cũ giữ nguyên, bấm xác nhận là xong).
  chuado: [{ key: 'U1', who: 'chau', items: [['VAY-005-TRANG-S', 1]], note: 'Đơn demo SKU chưa đo' }],
  // Ca "đơn nhiều món" (18/12): > 3 món nên bộ giải dùng BRKGA; chạy thử ra CTN-008 còn 3 tổ hợp mở → CP-SAT kiểm.
  brkga: [
    {
      key: 'K5',
      who: 'chau',
      items: [['MU-011-XANHDUONG-54', 1], ['DEP-008-XANHLA-27', 1], ['KHOAC-003-TRANG-L', 1], ['AOTHUN-001-BE-M', 1], ['MATKINH-010-DEN-48', 1]],
      note: 'Đơn demo 5 món (BRKGA + CP-SAT)',
    },
  ],
  live: [{ key: 'C1', who: 'chau', items: [['SHORT-007-DEN-L', 1], ['SOMI-002-XANHDUONG-M', 1]], note: 'Đơn demo C1 (đặt trực tiếp)' }],
  // Cùng người nhận ở 2 sàn → OptiPack gộp chung 1 nhóm (SKU 2 shop cùng nối 1 SKU nội bộ), phiếu in ghi tên từng sàn.
  twoshop: [
    { key: 'T1R', who: 'thi', store: 'aurelle', items: [['KHOAC-003-TRANG-L', 1], ['MATKINH-010-DEN-52', 1]], note: 'Đơn demo 2 sàn — AURELLE' },
    { key: 'T2', who: 'thi', store: 'chophien', items: [['QUANDAI-006-TRANG-M', 1], ['DEP-008-TRANG-28', 1]], note: 'Đơn demo 2 sàn — Chợ Phiên' },
  ],
}

async function call(path, { method = 'GET', body, cookie, store = DEFAULT_STORE } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'x-store-code': store, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data, setCookie: res.headers.getSetCookie?.() ?? [] }
}

async function session(c, store = DEFAULT_STORE) {
  const password = c.password ?? PASSWORD
  if (!c.noRegister) {
    const reg = await call('/customer-auth/register', { method: 'POST', store, body: { name: c.name, email: c.email, password, phone: c.phone } })
    if (reg.status >= 400 && reg.status !== 409) console.log(`  (đăng ký ${c.email}: ${reg.status} — thử đăng nhập)`)
  }
  const login = await call('/customer-auth/login', { method: 'POST', store, body: { email: c.email, password } })
  if (login.status >= 400) throw new Error(`Đăng nhập ${c.email} (${store}) lỗi ${login.status}: ${JSON.stringify(login.data)}`)
  return login.setCookie.map((s) => s.split(';')[0]).join('; ')
}

async function cancel([whoAtStore = '', ...orderNumbers]) {
  const [who, store = DEFAULT_STORE] = whoAtStore.split('@')
  const c = CUSTOMERS[who]
  if (!c || orderNumbers.length === 0) throw new Error(`Dùng: cancel <${Object.keys(CUSTOMERS).join('|')}>[@aurelle|@chophien] <mã đơn KA-...> ...`)
  const cookie = await session(c, store)
  const list = await call('/storefront/orders', { cookie, store })
  for (const no of orderNumbers) {
    const found = (Array.isArray(list.data) ? list.data : []).find((o) => o.orderNumber === no)
    if (!found) {
      console.log(`${no}: không thấy trong tài khoản ${c.email}`)
      continue
    }
    const res = await call(`/storefront/orders/${found.id}/cancel`, { method: 'POST', cookie, store, body: { reason: 'Huỷ đơn demo' } })
    console.log(`${no}: ${res.status < 400 ? 'đã huỷ' : `lỗi ${res.status} ${JSON.stringify(res.data)}`}`)
  }
}

async function main() {
  if (process.argv[2] === 'cancel') return cancel(process.argv.slice(3))
  const mode = ORDERS[process.argv[2]] ? process.argv[2] : 'prepared'
  const catalogs = {}
  const cookies = {}
  for (const order of ORDERS[mode]) {
    const store = order.store ?? DEFAULT_STORE
    if (!catalogs[store]) {
      const products = await call('/storefront/products?limit=100', { store })
      if (!Array.isArray(products.data)) throw new Error(`Không đọc được danh sách sản phẩm ${store}: ${products.status}`)
      catalogs[store] = new Map(products.data.flatMap((p) => p.variants.map((v) => [v.sku, v])))
    }
    const variants = catalogs[store]
    const c = CUSTOMERS[order.who]
    const sessionKey = `${order.who}@${store}`
    cookies[sessionKey] ??= await session(c, store)
    const items = order.items.map(([sku, quantity]) => {
      const v = variants.get(sku)
      if (!v) throw new Error(`Không thấy SKU ${sku} trên ${store}`)
      if (v.availableQuantity < quantity) throw new Error(`${sku} chỉ còn ${v.availableQuantity} — nhập thêm tồn trước khi đặt`)
      return { variant_id: v.id, quantity }
    })
    const res = await call('/storefront/orders/checkout', {
      method: 'POST',
      store,
      cookie: cookies[sessionKey],
      body: {
        items,
        shipping_address: { recipient_name: c.name, phone: c.phone, address_line: order.address_line ?? c.address_line, ...ADDRESS },
        payment_method: 'cod',
        customer_note: order.note,
        client_order_id: `${DEMO_RUN}-${order.key}`,
        delivery_option: 'standard',
      },
    })
    if (res.status >= 400) throw new Error(`Đặt đơn ${order.key} lỗi ${res.status}: ${JSON.stringify(res.data)}`)
    const o = res.data.order ?? res.data
    console.log(`${order.key} [${store}]: ${o.orderNumber ?? o.order_number} · ${c.name} · ${order.items.map(([s, q]) => `${s}×${q}`).join(', ')} · ${o.totalAmount ?? o.total_amount}đ`)
  }
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
