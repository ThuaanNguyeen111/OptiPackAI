// AOFP-361 (issue #240) — trang mẫu (chỉ dev, đường dẫn /ui): mọi thành phần trong components/ui.
import { useState, type ReactNode } from 'react'
import { Moon, MoreHorizontal, PackageOpen, Pencil, RefreshCw, Search, Sun, Trash2 } from 'lucide-react'
import { Alert } from '../components/ui/Alert'
import { Avatar, AvatarFallback } from '../components/ui/Avatar'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/Card'
import { Checkbox, Radio, Switch } from '../components/ui/Choice'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/DropdownMenu'
import { EmptyState } from '../components/ui/EmptyState'
import { Field, FormActions, FormGrid } from '../components/ui/Field'
import { Input, NumberInput, Textarea } from '../components/ui/Input'
import { Drawer, Modal } from '../components/ui/Modal'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { Select } from '../components/ui/Select'
import { Skeleton, Spinner } from '../components/ui/Spinner'
import { StatusBadge, type StatusDomain } from '../components/ui/StatusBadge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { Tooltip } from '../components/ui/Tooltip'
import { RemovablePhoto } from '../components/ui/RemovablePhoto'
import { boxSelectOption, boxSpecLine, type BoxSpec } from '../components/packing/box-option'
import { useToast } from '../components/ui/toast-context'
import { useTheme } from '../hooks/useTheme'
import { Sidebar } from '../components/layout/Sidebar'
import { PortalProvider } from '../context/portal-provider'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { UserRole } from '../types/auth'

const COLORS = [
  'primary', 'primary-hover', 'primary-soft', 'ink', 'ink-muted', 'ink-subtle', 'ink-inverse',
  'surface', 'surface-alt', 'surface-sunken', 'overlay', 'line', 'line-strong', 'focus',
  'success', 'success-soft', 'warning', 'warning-soft', 'danger', 'danger-soft', 'info', 'info-soft',
]

const STATUSES: [StatusDomain, string[]][] = [
  ['group', ['awaiting_packaging', 'picking', 'pending_approval', 'packed', 'delivered', 'partial_needs_review']],
  ['shipment', ['awaiting_pickup', 'in_transit', 'delivery_failed', 'returning_to_warehouse']],
  ['return', ['requested', 'closed', 'rejected']],
  ['order', ['unpaid', 'pending', 'canceled']],
]

const CITIES = ['TP. Hồ Chí Minh', 'Hà Nội', 'Đà Nẵng', 'Cần Thơ', 'Hải Phòng', 'Bình Dương', 'Đồng Nai', 'Khánh Hòa', 'Lâm Đồng', 'Nghệ An']

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card padded className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </Card>
  )
}

const row = 'flex flex-wrap items-center gap-2'

const SAMPLE_BOXES: BoxSpec[] = [
  { code: 'CTN-001', lengthCm: 20, widthCm: 15, heightCm: 10, qtyNew: 40, qtyReused: 5 },
  { code: 'CTN-002', lengthCm: 30, widthCm: 22, heightCm: 12, qtyNew: 18, qtyReused: 0 },
  { code: 'CTN-003', lengthCm: 35, widthCm: 25, heightCm: 20, qtyNew: 0, qtyReused: 0 },
  { code: 'CTN-004', lengthCm: 45, widthCm: 30, heightCm: 25, qtyNew: 6, qtyReused: 2 },
]

const SAMPLE_PHOTOS = ['seagreen', 'peru', 'steelblue'].map(
  (fill) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' fill='${fill}'/></svg>`)}`,
)

export function UiKitPage() {
  const { theme, toggleTheme } = useTheme()
  const { toast } = useToast()
  const [city, setCity] = useState('')
  const [kind, setKind] = useState('box')
  const [agree, setAgree] = useState(true)
  const [auto, setAuto] = useState(true)
  const [overlay, setOverlay] = useState<'modal' | 'drawer' | 'confirm' | null>(null)
  const [note, setNote] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [bannerOpen, setBannerOpen] = useState(true)
  const [photos, setPhotos] = useState(SAMPLE_PHOTOS)
  const [boxCode, setBoxCode] = useState('CTN-001')
  const close = () => {
    setOverlay(null)
    setNote('')
  }

  return (
    <div className="min-h-svh bg-surface-sunken p-6 text-ink">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <PageHeader
          title="Thư viện giao diện"
          description="Trang chỉ có khi chạy dev. Quy tắc dùng ở GUIDE_DOC/UI_GUIDELINES.md."
          actions={
            <Button variant="secondary" onClick={toggleTheme} icon={theme === 'dark' ? <Sun /> : <Moon />}>
              {theme === 'dark' ? 'Chế độ sáng' : 'Chế độ tối'}
            </Button>
          }
        />

        <Section title="Khung trang: menu bên và thanh trên">
          <p className="text-xs text-ink-subtle">
            AppShell = Sidebar + vùng nội dung có PortalTopBar. Đây là thành phần thật, menu theo vai trò Admin.
            Menu bên ẩn khi cửa sổ hẹp hơn 1024 px.
          </p>
          {/* /ui nằm ngoài khu đăng nhập nên khung mẫu tự mang PortalProvider. */}
          <PortalProvider>
            <div className="flex h-128 overflow-hidden rounded-lg border border-line">
              <Sidebar previewRole={UserRole.ADMIN} />
              <div className="flex min-w-0 flex-1 flex-col bg-surface-sunken">
                <PortalTopBar breadcrumbs={[{ label: 'OptiPackAI' }, { label: 'Trang mẫu' }]} />
                <div className="flex-1 overflow-auto p-4 text-sm text-ink-muted">Vùng nội dung của trang.</div>
              </div>
            </div>
          </PortalProvider>
        </Section>

        <Section title="Màu theo nghĩa">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {COLORS.map((name) => (
              <div key={name} className="flex items-center gap-2 text-xs">
                <span className="size-6 shrink-0 rounded-md border border-line" style={{ background: `var(--ui-${name})` }} />
                {name}
              </div>
            ))}
          </div>
        </Section>

        <Section title="Chữ">
          <p className="text-2xl font-semibold tabular-nums">1.280 đơn</p>
          <p className="text-xl font-semibold">Tiêu đề trang (text-xl)</p>
          <p className="text-lg font-semibold">Tiêu đề thẻ, tiêu đề hộp thoại (text-lg)</p>
          <p className="text-base">Đoạn văn (text-base)</p>
          <p className="text-sm">Mặc định: bảng, form, nút, menu (text-sm) — Đã gỡ, Ẫ Ỗ Ữ</p>
          <p className="text-xs text-ink-subtle">Chú thích, nhãn cột phụ (text-xs)</p>
        </Section>

        <Section title="Nút">
          <div className={row}>
            <Button>Chính</Button>
            <Button variant="secondary">Phụ</Button>
            <Button variant="ghost">Mờ</Button>
            <Button variant="danger" icon={<Trash2 />}>Xoá</Button>
            <Button variant="link">Liên kết</Button>
            <Button loading>Đang lưu</Button>
            <Button disabled>Đã khoá</Button>
          </div>
          <div className={row}>
            <Button size="sm">Nhỏ 32</Button>
            <Button size="md">Vừa 36</Button>
            <Button size="lg">Lớn 40</Button>
            <Tooltip content="Tải lại danh sách">
              <Button variant="secondary" iconOnly aria-label="Tải lại danh sách">
                <RefreshCw />
              </Button>
            </Tooltip>
          </div>
        </Section>

        <Section title="Form">
          <FormGrid columns={2}>
            <Input label="Tên thùng" placeholder="VD Thùng carton M" required />
            <NumberInput label="Chiều dài" suffix="cm" defaultValue={35} hint="Đo lọt lòng." />
            <Input label="Tìm kiếm" prefix={<Search />} placeholder="Mã nhóm, SKU…" />
            <Input label="Cân nặng" suffix="kg" defaultValue="-1" error="Cân nặng phải lớn hơn 0." />
            <Select label="Tỉnh / thành (có ô tìm)" value={city} onChange={setCity} options={CITIES.map((c) => ({ value: c, label: c }))} />
            <Select
              label="Loại bao bì"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'box', label: 'Thùng carton', hint: 'còn 20' },
                { value: 'bag', label: 'Túi niêm phong', hint: 'còn 4' },
                { value: 'none', label: 'Hết hàng', disabled: true },
              ]}
            />
          </FormGrid>
          <Textarea label="Ghi chú" placeholder="Nội dung…" />
          <Field label="Điều khiển riêng trong Field" hint="Field gắn nhãn, gợi ý và lỗi cho điều khiển bất kỳ.">
            {(control) => <Input {...control} placeholder="VD mã màu" />}
          </Field>
          <div className="flex flex-wrap items-center gap-4">
            <Checkbox label="Hàng dễ vỡ" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <Radio name="kit-radio" label="Thùng mới" defaultChecked />
            <Radio name="kit-radio" label="Tái sử dụng" />
            <Switch label="Tự đồng bộ" checked={auto} onChange={setAuto} />
          </div>
          <FormActions>
            <Button variant="secondary">Huỷ</Button>
            <Button>Lưu</Button>
          </FormActions>
        </Section>

        <Section title="Nhãn trạng thái">
          <div className={row}>
            {(['neutral', 'info', 'success', 'warning', 'danger'] as const).map((tone) => (
              <Badge key={tone} tone={tone}>{tone}</Badge>
            ))}
          </div>
          {STATUSES.map(([domain, list]) => (
            <div key={domain} className={row}>
              <span className="w-20 text-xs text-ink-subtle">{domain}</span>
              {list.map((status) => (
                <StatusBadge key={status} domain={domain} status={status} />
              ))}
            </div>
          ))}
        </Section>

        <Section title="Tab">
          <Tabs defaultValue="a">
            <TabsList>
              <TabsTrigger value="a" count={4}>Chờ duyệt</TabsTrigger>
              <TabsTrigger value="b" count={12}>Chờ đóng</TabsTrigger>
              <TabsTrigger value="c">Đã đóng</TabsTrigger>
            </TabsList>
            <TabsContent value="a" className="text-sm text-ink-muted">Nội dung tab Chờ duyệt.</TabsContent>
            <TabsContent value="b" className="text-sm text-ink-muted">Nội dung tab Chờ đóng.</TabsContent>
            <TabsContent value="c" className="text-sm text-ink-muted">Nội dung tab Đã đóng.</TabsContent>
          </Tabs>
          <Tabs defaultValue="all">
            <TabsList variant="segmented">
              <TabsTrigger value="all">Tất cả</TabsTrigger>
              <TabsTrigger value="empty">Ô trống</TabsTrigger>
              <TabsTrigger value="full">Đã đầy</TabsTrigger>
            </TabsList>
          </Tabs>
        </Section>

        <Card>
          <CardHeader actions={<Button size="sm" variant="secondary">Xuất CSV</Button>}>
            <CardTitle>Bảng</CardTitle>
            <CardDescription>Số căn phải, cột cuối là menu hành động.</CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead numeric>Tồn</TableHead>
                <TableHead numeric>Cân nặng</TableHead>
                <TableHead className="w-12"><span className="sr-only">Thao tác</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                { sku: 'AOTHUN-001-TRANG-M', status: 'picking', stock: 24, weight: '0,2 kg' },
                { sku: 'QUANDAI-006-TRANG-M', status: 'packed', stock: 3, weight: '0,45 kg' },
              ].map((item, index) => (
                <TableRow key={item.sku} selected={index === 1}>
                  <TableCell>{item.sku}</TableCell>
                  <TableCell><StatusBadge domain="group" status={item.status} /></TableCell>
                  <TableCell numeric>{item.stock}</TableCell>
                  <TableCell numeric>{item.weight}</TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" iconOnly aria-label={`Thao tác ${item.sku}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem><Pencil /> Sửa</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem destructive><Trash2 /> Xoá</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination
            rangeStart={(page - 1) * pageSize + 1}
            rangeEnd={Math.min(page * pageSize, 42)}
            total={42}
            page={page}
            totalPages={Math.ceil(42 / pageSize)}
            onPageChange={setPage}
            pageSize={pageSize}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Thẻ</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-3 text-sm text-ink-muted">
            <Avatar><AvatarFallback>AN</AvatarFallback></Avatar>
            Đầu, thân và chân thẻ dùng chung một lề 16 px.
          </CardContent>
          <CardFooter>
            <Button variant="ghost">Bỏ qua</Button>
            <Button>Tiếp tục</Button>
          </CardFooter>
        </Card>

        <Section title="Hộp thoại và thông báo nổi">
          <div className={row}>
            <Button variant="secondary" onClick={() => setOverlay('modal')}>Mở hộp thoại</Button>
            <Button variant="secondary" onClick={() => setOverlay('drawer')}>Mở ngăn bên</Button>
            <Button variant="danger" onClick={() => setOverlay('confirm')}>Xác nhận xoá</Button>
            {(['success', 'info', 'warning', 'danger'] as const).map((tone) => (
              <Button key={tone} variant="ghost" onClick={() => toast({ tone, message: `Thông báo ${tone}` })}>
                Toast {tone}
              </Button>
            ))}
          </div>
        </Section>

        <Section title="Chọn thùng (kèm kích thước và tồn)">
          <div className="max-w-sm">
            <Select
              label="Thùng thay thế"
              value={boxCode}
              onChange={setBoxCode}
              hint={boxSpecLine(SAMPLE_BOXES.find((b) => b.code === boxCode), true)}
              options={SAMPLE_BOXES.map((b) => boxSelectOption(b, true))}
            />
          </div>
        </Section>

        <Section title="Ảnh bằng chứng (nút X bỏ từng ảnh)">
          <div className={`${row} pt-2`}>
            {photos.map((src, i) => (
              <RemovablePhoto
                key={src}
                src={src}
                alt={`Ảnh mẫu ${String(i + 1)}`}
                imgClassName="size-16 rounded-md object-cover"
                removeLabel={`Bỏ ảnh ${String(i + 1)}`}
                onRemove={() => setPhotos((prev) => prev.filter((_, j) => j !== i))}
              />
            ))}
            {photos.length === 0 ? <p className="text-sm text-ink-muted">Đã bỏ hết ảnh.</p> : null}
          </div>
        </Section>

        <Section title="Cảnh báo trong trang">
          <Alert tone="success" title="Đã lưu">Hồ sơ SKU được cập nhật.</Alert>
          <Alert tone="info">Kế hoạch đang được tính.</Alert>
          {bannerOpen ? (
            <Alert tone="warning" title="Danh mục đã đổi" onClose={() => setBannerOpen(false)}>
              Nên tính lại kế hoạch trước khi đóng.
            </Alert>
          ) : null}
          <Alert tone="danger" title="Không lưu được" actions={<Button size="sm" variant="secondary">Thử lại</Button>}>
            Mất kết nối máy chủ.
          </Alert>
        </Section>

        <Section title="Đang tải và rỗng">
          <div className={row}>
            <Spinner size="sm" />
            <Spinner size="md" />
            <Spinner size="lg" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="w-2/3" />
            <Skeleton />
            <Skeleton className="w-1/2" />
          </div>
          <EmptyState
            icon={<PackageOpen />}
            title="Chưa có nhóm nào chờ đóng"
            description="Nhóm lấy hàng xong sẽ tự xuất hiện ở đây."
            action={<Button variant="secondary" icon={<RefreshCw />}>Tải lại</Button>}
          />
        </Section>
      </div>

      <Modal
        open={overlay === 'modal'}
        onClose={close}
        title="Sửa thùng"
        description="Gõ vào ô rồi bấm Esc để thấy câu hỏi bỏ thay đổi."
        dirty={note !== ''}
        footer={
          <>
            <Button variant="secondary" onClick={close}>Huỷ</Button>
            <Button onClick={close}>Lưu</Button>
          </>
        }
      >
        <FormGrid>
          <Input label="Tên thùng" value={note} onChange={(e) => setNote(e.target.value)} />
          <Select label="Tỉnh / thành" value={city} onChange={setCity} options={CITIES.map((c) => ({ value: c, label: c }))} />
        </FormGrid>
      </Modal>
      <Drawer open={overlay === 'drawer'} onClose={close} title="Chi tiết nhóm">
        <p className="text-sm text-ink-muted">Ngăn bên dùng để xem chi tiết một bản ghi.</p>
      </Drawer>
      <ConfirmDialog
        open={overlay === 'confirm'}
        title="Xoá thùng?"
        description="Thùng bị xoá khỏi danh mục. Không hoàn tác được."
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        danger
        onConfirm={close}
        onCancel={close}
      />
    </div>
  )
}
