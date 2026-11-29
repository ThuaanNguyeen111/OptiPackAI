# Quy tắc giao diện web nội bộ OptiPack AI (AOFP-361, issue #240)

Áp dụng cho `fe/` (web nhân viên). Không áp dụng cho app Flutter và website AURELLE.

Xem mọi thành phần ở cả sáng và tối: chạy `npm run dev -w fe`, mở `http://localhost:5173/ui` (chỉ có khi chạy dev).

## 1. Tiến độ

| Đợt | Việc | Trạng thái |
|---|---|---|
| 1 | Token, gộp biến CSS, trang `/ui` | ✅ |
| 2 | Thành phần B4–B23 | ✅ đã có trong thư viện, các màn cũ chưa chuyển sang |
| 3 | Khung trang, gộp 2 sidebar, thanh trên (B1–B3) | 🟡 đã gộp khung và đưa ô chọn kho lên thanh trên, còn chờ chốt số đếm trên menu |
| 4 | Chuyển màn demo: Nhóm đơn → Kho → Đóng gói → Giao hàng | 🟡 xong Nhóm đơn (3 trang) và Kho (Lấy hàng, Tồn kho, Cấu hình kho); còn Đóng gói, Giao hàng |
| 5 | Các màn còn lại | ⬜ |
| 6 | Lint chặn tái phạm trong CI, xoá bí danh biến cũ | ⬜ |

Trong lúc đợt 4–5 chưa xong, `tokens.css` còn giữ **bí danh** cho tên biến cũ (`--ls-*`, `--app-*`, `--brand*`, `--shell-*`) và các luật ghi đè trong `teal-shell.css` / `stages.css`. Không dùng chúng cho code mới.

Chưa gộp: `--ed-*` (trang giới thiệu) và biến riêng của `login-scene.css`.

### Khung trang (B1–B3)

| Phần | File | Ghi chú |
|---|---|---|
| Khung | `components/layout/AppLayout.tsx` | menu bên + vùng nội dung. Dùng `portal-gutter py-6` cho vùng nội dung của mỗi trang |
| Menu bên | `components/layout/Sidebar.tsx` | dùng chung mọi vai trò; thu gọn còn icon + chú thích; màn hẹp là ngăn trượt |
| Danh mục menu | `lib/nav-config.ts` | thêm / bớt mục ở đây. Admin thấy danh mục riêng; vai trò khác lọc theo quyền trang |
| Thanh trên | `components/portal/PortalTopBar.tsx` | mỗi trang truyền `breadcrumbs`. Lấy hàng và Tồn kho truyền ô chọn qua `warehouseControl` |
| Menu tài khoản | `components/layout/AccountMenu.tsx` | hồ sơ, đổi sáng / tối, đăng xuất |

Lấy hàng và Tồn kho dùng cách lưu lựa chọn kho hiện có. Cấu hình kho chọn bản ghi từ danh sách quản trị của trang. Số đếm cạnh mục menu cần chốt mục hiển thị và nguồn tổng từ API.

Trang mới phải có `PortalTopBar`: nút mở menu trên màn hẹp và nút đăng xuất nằm ở đó.

## 2. Token — nguồn duy nhất `fe/src/styles/tokens.css`

Mỗi token có giá trị sáng và tối, nên màn hình **không viết `dark:`**.

| Nhóm | Lớp dùng | Dùng cho |
|---|---|---|
| Hành động | `primary`, `primary-hover`, `primary-soft`, `on-primary` | nút chính, liên kết, mục đang chọn |
| Chữ | `ink`, `ink-muted`, `ink-subtle`, `ink-inverse` | chính / phụ / chú thích / trên nền đậm |
| Bề mặt | `surface` (thẻ), `surface-alt` (đầu bảng, rê chuột), `surface-sunken` (nền trang), `overlay` | |
| Viền | `line`, `line-strong` | |
| Trạng thái | `success`, `warning`, `danger`, `info` và bản `-soft`; `on-danger` | |
| Focus | `focus` | viền khi dùng bàn phím |

Ví dụ: `bg-surface`, `text-ink-muted`, `border-line`, `bg-danger-soft`.

### Bảng đổi cũ → mới

| Cũ | Mới |
|---|---|
| `var(--ls-ink)`, `text-slate-900/800` | `text-ink` |
| `text-slate-700/600` | `text-ink-muted` |
| `var(--ls-muted)`, `text-slate-500/400` | `text-ink-subtle` |
| `var(--ls-card)`, `var(--ls-panel)`, `bg-white`, `bg-surface-1` | `bg-surface` |
| `var(--ls-subtle)`, `bg-slate-50/100`, `bg-surface-2` | `bg-surface-alt` |
| `bg-canvas` (nền trang) | `bg-surface-sunken` |
| `var(--ls-card-border)`, `border-slate-200`, `border-hairline` | `border-line` |
| `var(--ls-cta)`, `bg-teal-700` | `bg-primary` |
| `emerald-*` | `success` / `success-soft` |
| `amber-*` | `warning` / `warning-soft` |
| `rose-*`, `red-*` | `danger` / `danger-soft` |
| `blue-*`, `sky-*` | `info` / `info-soft` |
| `rounded-xl`, `rounded-2xl` | `rounded-lg` |
| `text-[10px]`, `text-[11px]` | `text-xs` |

### Chữ, khoảng cách, bo góc, bóng, kích thước

- Chữ: `text-xs` 12 (chú thích, badge) · `text-sm` 14 (**mặc định**) · `text-base` 16 · `text-lg` 18 (tiêu đề thẻ, hộp thoại) · `text-xl` 20 (tiêu đề trang) · `text-2xl` trở lên cho chỉ số lớn. Đậm: 400 thường, 500 nhãn và nút, 600 tiêu đề. Số trong bảng dùng `tabular-nums`.
- Khoảng cách: thẻ `p-4` (gọn `p-3`) · giữa khối `gap-4`/`gap-6` · giữa ô trong form `gap-3` · nhóm nút `gap-2` · lề ngang `portal-gutter` (16 px trên màn hẹp, 24 px từ `sm`) · lề dọc `py-6`.
- Bo góc: `rounded-md` (nút, ô nhập) · `rounded-lg` (thẻ, hộp thoại, menu) · `rounded-full` (nhãn tròn, avatar).
- Bóng: không bóng (thẻ trong trang) · `shadow-sm` (thẻ nổi) · `shadow-lg` (menu, hộp thoại, toast).
- Cao của nút, ô nhập, ô chọn: `sm` 32 · `md` 36 (mặc định) · `lg` 40 px. Icon trong điều khiển 16 px, đứng riêng 20 px. Chỉ dùng `lucide-react`.

## 3. Thành phần — `fe/src/components/ui/`

| Cần | Dùng | Ghi chú |
|---|---|---|
| Đầu trang | `PageHeader` | `title`, `description`, `actions` |
| Nút | `Button` | `variant`: primary, secondary, ghost, danger, link; `size`; `loading`; `icon`. Nút chỉ có icon: `iconOnly` + `aria-label` + `Tooltip` |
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
| Chú thích | `Tooltip` | thay thuộc tính `title`; con phải là một điều khiển nhận focus; `side="right"` cho menu |
| Đang tải | `Spinner`; lần đầu tải bảng / thẻ dùng `Skeleton` | |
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

## Hỏi xác nhận

Không dùng `window.confirm`. Hộp cố định thì dùng `ConfirmDialog`; hỏi giữa một thao tác bất đồng bộ (VD lỗi vượt sức chứa rồi gửi lại) thì dùng `useConfirm()` trong `components/ui/use-confirm.tsx`: `const ok = await confirm({ title, message, confirmLabel, cancelLabel, danger })`, và render `{confirmDialog}` ở cuối thành phần. Thao tác không hoàn tác đặt `danger: true`.
