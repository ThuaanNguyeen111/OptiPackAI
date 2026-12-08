# Quy tắc giao diện web nội bộ OptiPack AI (AOFP-361, issue #240)

Áp dụng cho `fe/` (web nhân viên). Không áp dụng cho app Flutter và website AURELLE.

Xem mọi thành phần ở cả sáng và tối: chạy `npm run dev -w fe`, mở `http://localhost:5173/ui` (chỉ có khi chạy dev).

## 1. Tiến độ

| Đợt | Việc | Trạng thái |
|---|---|---|
| 1 | Token, gộp biến CSS, trang `/ui` | ✅ |
| 2 | Thành phần B4–B23 | ✅ có trong thư viện; các màn đã dùng (30/11: đầu trang, toast, khung chờ, chú thích nút icon, nhãn trạng thái, phân trang) |
| 3 | Khung trang, gộp 2 sidebar, thanh trên (B1–B3) | ✅ đã gộp khung, đưa ô chọn kho lên thanh trên; số đếm mới có ở mục Thiếu hàng |
| 4 | Chuyển màn demo: Nhóm đơn → Kho → Đóng gói → Giao hàng | ✅ Nhóm đơn (3 trang), Kho (Lấy hàng, Tồn kho, Cấu hình kho), Đóng gói (gồm Vật liệu đóng gói), Giao hàng |
| 5 | Các màn còn lại | ✅ trừ phần ở mục "Ngoại lệ được giữ" và "Phạm vi chờ chốt" |
| 6 | Lint chặn tái phạm trong CI, xoá bí danh biến cũ | ✅ |

Bí danh biến cũ (`--ls-*`, `--app-*`, `--brand*`, `--shell-*`) và tên lớp cũ (`canvas`, `surface-1/2`, `hairline`, `ghost-border`, `success-bg`, `error`) đã xoá. `teal-shell.css` / `stages.css` còn các luật bố cục và vài luật ghi đè cho lớp Tailwind cũ.

**08/12/2026 — đồng bộ với trang giới thiệu.** Hai chất liệu dùng chung, khai ở cuối `teal-shell.css`:

- **Bìa carton** (`.carton`, mép sóng giấy `carton-edge-right` / `carton-edge-top`): chân trang giới thiệu và ô nổi bật ở Tổng quan. Menu bên giữ nền xanh đậm, chỉ dùng mép sóng giấy.
- **Tờ nhãn** (viền mực `border-frame`, ô kẻ bằng khe 1 px): thẻ, bảng, hộp thoại, ô số liệu ở Tổng quan, form đăng nhập. Thẻ lồng trong thẻ giữ viền nhạt `border-line`.

Phông là Be Vietnam Pro. Phông này không có chữ số đều bề ngang, nên cột số phải có lớp `tabular-nums` (hoặc `numeric` của `Table`); lớp đó lấy riêng chữ số từ Inter.

Trang giới thiệu khai màu `--ed-*` trong `editorial-landing.css`; file `.tsx` dùng lớp `text-ed-ink`, `border-ed-line`… (khai ở `tokens.css`). Chưa gộp bộ biến `--ls-*` riêng của `login-scene.css` (chỉ dùng trong màn đăng nhập).

### Khung trang (B1–B3)

| Phần | File | Ghi chú |
|---|---|---|
| Khung | `components/layout/AppLayout.tsx` | menu bên + vùng nội dung. Dùng `portal-gutter py-6` cho vùng nội dung của mỗi trang |
| Menu bên | `components/layout/Sidebar.tsx` | dùng chung mọi vai trò; thu gọn còn icon + chú thích; màn hẹp là ngăn trượt |
| Danh mục menu | `lib/nav-config.ts` | thêm / bớt mục ở đây. Admin thấy danh mục riêng; vai trò khác lọc theo quyền trang. Mọi nhóm có nhãn đều đóng/mở như nhau (cần `icon`), mục con thụt vào; "Thiết lập" của Admin nằm cuối menu, chỉ có "Lịch sử thao tác" ở dưới, và mặc định đóng (`defaultClosed`); menu Admin phải vừa màn 1366×768; mỗi mục một icon riêng. Hồ sơ chỉ mở từ menu ảnh đại diện |
| Thanh trên | `components/portal/PortalTopBar.tsx` | mỗi trang truyền `breadcrumbs`. Lấy hàng và Tồn kho truyền ô chọn qua `warehouseControl` |
| Menu tài khoản | `components/layout/AccountMenu.tsx` | hồ sơ, đổi sáng / tối, đăng xuất |

Lấy hàng và Tồn kho dùng cách lưu lựa chọn kho hiện có. Cấu hình kho chọn bản ghi từ danh sách quản trị của trang. Số đếm cạnh mục menu hiện chỉ có ở **Thiếu hàng** (`GET /order-groups/shortage-count`, `hooks/useShortageCount.ts`: lấy lại khi đổi trang và mỗi phút lúc tab đang hiện; bằng 0 hoặc lỗi khi chưa có số thì ẩn; trên 99 hiện `99+`). Muốn thêm số cho mục khác thì cần API trả tổng, không đếm từ danh sách đã phân trang.

Trang mới phải có `PortalTopBar`: nút mở menu trên màn hẹp và nút đăng xuất nằm ở đó.

## 2. Token — nguồn duy nhất `fe/src/styles/tokens.css`

Mỗi token có giá trị sáng và tối, nên màn hình **không viết `dark:`**.

| Nhóm | Lớp dùng | Dùng cho |
|---|---|---|
| Hành động | `primary`, `primary-hover`, `primary-soft`, `on-primary` | nút chính, liên kết, mục đang chọn |
| Chữ | `ink`, `ink-muted`, `ink-subtle`, `ink-inverse` | chính / phụ / chú thích / trên nền đậm |
| Bề mặt | `surface` (thẻ), `surface-alt` (đầu bảng, rê chuột), `surface-sunken` (nền trang), `overlay` | |
| Viền | `frame` (viền mực của thẻ, bảng, hộp thoại, nút phụ), `line` (kẻ trong thẻ), `line-strong` (ô nhập) | |
| Liên kết | `text-primary` | màu xanh riêng (`--ui-link`), vì `primary` trùng màu mực của chữ. Không đặt `text-primary` trên nền `bg-primary`, dùng `text-on-primary` |
| Trạng thái | `success`, `warning`, `danger`, `info` và bản `-soft`; `on-danger` | |
| Focus | `focus` | viền khi dùng bàn phím |

Ví dụ: `bg-surface`, `text-ink-muted`, `border-line`, `bg-danger-soft`.

### Bảng đổi cũ → mới

| Cũ | Mới |
|---|---|
| `text-slate-900/800` | `text-ink` |
| `text-slate-700/600` | `text-ink-muted` |
| `text-slate-500/400` | `text-ink-subtle` |
| `bg-white` | `bg-surface` |
| `bg-slate-50/100` | `bg-surface-alt` |
| `border-slate-200` | `border-line` |
| `bg-teal-700` | `bg-primary` |
| `emerald-*` | `success` / `success-soft` |
| `amber-*` | `warning` / `warning-soft` |
| `rose-*`, `red-*` | `danger` / `danger-soft` |
| `blue-*`, `sky-*` | `info` / `info-soft` |
| `rounded-xl`, `rounded-2xl` | `rounded-lg` |
| `text-[10px]`, `text-[11px]` | `text-xs` |

### Chữ, khoảng cách, bo góc, bóng, kích thước

- Chữ: `text-xs` 12 (chú thích, badge) · `text-sm` 14 (**mặc định**) · `text-base` 16 · `text-lg` 18 (tiêu đề thẻ, hộp thoại) · `text-2xl` 24 trở lên cho tiêu đề trang và chỉ số lớn. Đậm: 400 thường, 500 nhãn, 600 nút, 700 tiêu đề. Số trong bảng dùng `tabular-nums`.
- Khoảng cách: thẻ `p-4` (gọn `p-3`) · giữa khối `gap-4`/`gap-6` · giữa ô trong form `gap-3` · nhóm nút `gap-2` · lề ngang `portal-gutter` (16 px trên màn hẹp, 24 px từ `sm`) · lề dọc `py-6`.
- Bo góc: `rounded-md` (nút, ô nhập) · `rounded-lg` (thẻ, hộp thoại, menu) đều 8 px · `rounded-xs` 4 px (nhãn trạng thái) · `rounded-full` (số đếm, avatar).
- Bóng: không bóng (thẻ trong trang) · `shadow-sm` (thẻ nổi) · `shadow-lg` (menu, hộp thoại, toast).
- Cao của nút, ô nhập, ô chọn: `sm` 32 · `md` 36 (mặc định) · `lg` 40 px. Icon trong điều khiển 16 px, đứng riêng 20 px. Chỉ dùng `lucide-react`.

## 3. Thành phần — `fe/src/components/ui/`

| Cần | Dùng | Ghi chú |
|---|---|---|
| Đầu trang | `PageHeader` | `title`, `description`, `eyebrow` (dòng trên tiêu đề), `titleExtra` (cạnh tiêu đề), `actions`. Màn hình không tự viết `<h1>` |
| Nút | `Button` | `variant`: primary, secondary, ghost, danger, link; `size`; `loading`; `icon`. Nút chỉ có icon: `iconOnly` + `aria-label`; chú thích tự hiện, không cần bọc `Tooltip` |
| Ô nhập | `Input`, `NumberInput`, `Textarea` | `label`, `hint`, `error`, `prefix`, `suffix` (đơn vị cm, kg) |
| Bố cục form | `Field`, `FormGrid`, `FormActions` | |
| Ô chọn | `Select` | thay `<select>`; tự có ô tìm (không dấu) khi hơn 8 lựa chọn |
| Menu ⋯ | `DropdownMenu` | mục xoá / huỷ thêm `destructive` |
| Tick, chọn một, công tắc | `Checkbox`, `Radio`, `Switch` | |
| Bảng | `Table` + các phần | `numeric` cho cột số, `dense`, `stickyHeader`, `selected` trên dòng |
| Thẻ | `Card` (`padded`), `CardHeader`, `CardTitle`, `CardContent`, `CardFooter` | |
| Nhãn | `Badge`; trạng thái nghiệp vụ dùng `StatusBadge` | `domain`: group, order, shipment, return. Nhãn lấy từ `types/`, màu từ `lib/stage-colors.ts` |
| Tab | `Tabs` | `line` (mặc định) hoặc `TabsList variant="segmented"` cho bộ lọc; `count` |
| Hộp thoại / ngăn bên | `Modal`, `Drawer` | `dirty` để hỏi trước khi bỏ thay đổi, `busy` khi đang gửi. `dismissible={false}` + `layer="system"` cho hộp hệ thống (hết phiên). Phần tử cần focus khi mở: thêm `data-autofocus`. `Dialog` là bản ghép tay, giữ cho màn cũ |
| Xác nhận | `ConfirmDialog` | hành động không hoàn tác thêm `danger`, mô tả hậu quả |
| Thông báo nổi | `useToast()` từ `toast-context` | `ToastProvider` đã gắn ở `App.tsx`. Tự ẩn 4 giây, lỗi 6 giây, tối đa 3 |
| Cảnh báo trong trang | `Alert` | |
| Ô chọn trong form đọc bằng `FormData` | `Select` + `<input type="hidden" name>` | xem `FormSelect` ở `PackagingMaterialsPage`; `Select` không có `name` |
| Chú thích | `Tooltip` (hoặc hook `useTooltip`) | cho điều khiển khác nút chỉ có icon; con phải là một điều khiển nhận focus; `side="right"` cho menu |
| Đang tải | `Spinner`; lần đầu tải bảng / thẻ dùng `LoadingSkeleton` | `label` là chữ cho trình đọc màn hình. Tải lỗi thì bỏ khung chờ, chỉ hiện lỗi |
| Rỗng | `EmptyState` | |
| Phân trang | `Pagination` | `QueuePaginationBar` chỉ giữ cho màn cũ |

Màu theo bước xử lý (lấy hàng, đóng gói, giao, hoàn — chốt 04/11) vẫn được giữ trong `StatusBadge`, ngoài 5 tone neutral, info, success, warning, danger.

## 4. Sáu quy tắc

1. Màn hình chỉ ghép thành phần ở mục 3. Không tự viết nút, ô nhập, ô chọn, hộp thoại, toast.
2. Không viết màu, cỡ chữ, bóng, `dark:` trong màn hình. Chỉ dùng token.
3. Mỗi trang: `PageHeader` → nội dung trong `Card`; khoảng cách theo mục 2.
4. Mỗi vùng có 1 nút `primary`; hành động phụ `secondary` hoặc `ghost`; xoá / huỷ không hoàn tác dùng `danger` + `ConfirmDialog`.
5. Trạng thái nghiệp vụ luôn qua `StatusBadge`.
6. Bảng số liệu: số căn phải, đơn vị cm và kg, không hiện mã ID thô.

## Lint chặn tái phạm

Luật ở `fe/eslint.ui-rules.js`; CI chạy `npm run lint` trong `fe/`. Lỗi lint làm job FE đỏ. Nhánh `main` chưa bật bảo vệ nên nút merge không bị khoá, nhưng job build và deploy cần job FE: code lỗi lint lọt vào `main` thì cả hệ thống không deploy được.

| Bị chặn | Phạm vi |
|---|---|
| màu bảng Tailwind, `dark:`, `var(--ls/--ed/--app/--brand/--shell/--stage…)`, `text-[…px]` | `fe/src` |
| mã màu hex trong chuỗi | `fe/src`, trừ màn đăng nhập |
| `animate-spin`, `fixed inset-0` | `fe/src`, trừ màn đăng nhập |
| `window.confirm` / `alert` / `prompt` | `fe/src` |
| `rounded-xl` / `2xl` / `3xl` | `fe/src`, trừ màn đăng nhập |
| thẻ `<h1>` | `fe/src`, trừ màn đăng nhập |
| `<button>`, `<input>` (trừ `file`, `hidden`), `<select>`, `<textarea>`, `<table>` | `fe/src`, trừ màn đăng nhập |

Ngoài phạm vi: `components/ui/`, `components/packing/scene/`, trang giới thiệu, file không dùng, test. Màu theo bước truyền qua `style` thì lấy từ `STAGE_COLOR` trong `lib/stage-colors.ts`. Luật chỉ đọc file `.ts` / `.tsx`, không đọc `.css`. Cần ngoại lệ thì ghi `eslint-disable-next-line no-restricted-syntax -- <lý do>`.

## Ngoại lệ được giữ

- Nhóm màn đăng nhập (đăng nhập, quên / đặt lại / đổi mật khẩu, đăng ký, trang trả về OAuth): thiết kế riêng trong `login-scene.css`, được dùng thẻ thô nhưng vẫn phải dùng token màu.
- Trang giới thiệu (`components/landing/`, `components/marketing/`) có bảng màu riêng. `AuthLayout`, `AuthInput`, `layout/Header`, `Hero3DCanvas` hiện không trang nào dùng.
- `lib/recipient-color.ts`: sáu màu chỉ để phân biệt người nhận (chốt 04/11).
- Màu là dữ liệu: màu món hàng và màu phân biệt đơn trong cảnh 3D (`product-models.ts`, `utils/packing-layout.ts`), giá trị mặc định ô chọn màu sản phẩm (`CatalogPanels`).
- Bản in của trang Trả hàng viết HTML và CSS dạng chuỗi (cửa sổ in không có token). Bảng ẩn cho trình đọc màn hình ở `RevenueChart`.
- `EmbedPackingPage` phủ toàn màn hình vì nhúng trong app mobile; lớp phủ menu của `Sidebar` dùng Radix.
- Ô chọn file ẩn (`ProofPhotoPicker`, `SealPhotoPicker`) và ô ẩn mang giá trị cho form.
- Cảnh 3D (`components/packing/scene/`): màu vật liệu viết bằng mã hex. Khung bao quanh cảnh dùng token `stage-3d*` (nền sáng ở cả hai giao diện, không theo `.dark`).
- Chữ trắng đè lên hình camera (`CameraCapture`).
- Thanh lọc trạng thái ở trang Giao hàng giữ khung kéo ngang riêng, không dùng `Tabs`: `Tabs` đổi tab ngay khi nhấn chuột xuống nên kéo để cuộn sẽ đổi tab.

## Đối chiếu tiêu chí nghiệm thu (30/11/2026)

- Đạt, có kiểm chứng: `.tsx` không còn `--ls/--ed/--stage/--app` ngoài màn đăng nhập (`--ls-*` riêng) và `STAGE_COLOR`; trang `/ui` có khung trang, menu bên, thanh trên, `Field`; một menu bên / thanh trên chung; build và vitest.
- Bàn phím: Edge không giao diện + API giả. Tab trên 6 trang (Tổng quan, Người dùng, Giao hàng, Nhóm đơn, Trả hàng, Tồn kho): phần tử nhận focus đều có viền. Hộp tạo tài khoản, hộp thoại / ngăn bên / hỏi xác nhận ở `/ui`: focus vào hộp, Tab không lọt ra, Esc đóng. Ô chọn mở bằng Enter, đóng bằng Esc. Chưa đi hết mọi hộp thoại.
- Chưa đạt trọn: luật lint chưa áp cho phần ở mục dưới; CI chưa chạy trên GitHub (chạy khi mở PR); ảnh trước / sau phải đính tay vào PR.

## Phạm vi chờ chốt

Mục E của issue #240 áp cho toàn bộ `pages/**` và `components/**`, chỉ trừ `components/ui/` và cảnh 3D. Luật hiện tại loại thêm trang giới thiệu, `AuthLayout`, `AuthInput`, `layout/Header`; màn đăng nhập chỉ bị chặn về màu lớp và hộp thoại trình duyệt. Cần người phụ trách issue đồng ý, hoặc chuyển tiếp các phần này.

## Hỏi xác nhận

Không dùng `window.confirm`. Hộp cố định thì dùng `ConfirmDialog`; hỏi giữa một thao tác bất đồng bộ (VD lỗi vượt sức chứa rồi gửi lại) thì dùng `useConfirm()` trong `components/ui/use-confirm.tsx`: `const ok = await confirm({ title, message, confirmLabel, cancelLabel, danger })`, và render `{confirmDialog}` ở cuối thành phần. Thao tác không hoàn tác đặt `danger: true`.
