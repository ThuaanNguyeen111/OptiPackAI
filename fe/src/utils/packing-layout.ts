import type {
  BottomPad,
  GuideProcedureStep,
  PackingItemProfile,
  PackingMm,
  PackingPlacement,
  PackingPlan,
  PackingPlanParcel,
} from '../types/packing-plan'
import { resolveItemModel } from '../components/packing/product-models'

/**
 * Hàm thuần cho cảnh 3D hướng dẫn đóng gói.
 * BE: x = dài (trái → phải), y = rộng (người đóng → phía sau), z = hướng lên; mm.
 * three: y hướng lên; mét. Gốc = tâm đáy LÒNG thùng.
 */

/** Đơn vị cảnh 3D (mét) trên 1 mm — hằng số đổi mm → cảnh DUY NHẤT (AOFP-358); kế hoạch luôn là mm. */
export const MM = 0.001

export type Vec3 = [number, number, number]

export type SceneMode = 'no-plan' | 'computing' | 'failed' | 'list' | 'scene'

export function selectParcel(
  plan: PackingPlan | null,
  parcelNo: number | null | undefined,
): PackingPlanParcel | undefined {
  if (!plan) return undefined
  return plan.parcels.find((p) => p.parcelNo === parcelNo) ?? plan.parcels[0]
}

/**
 * Chỉ dựng cảnh khi có kế hoạch, kiện không phải nhập tay và có ít nhất 1 món.
 * Kiện nhập tay: mọi món ở 0,0,0 — vẽ ra sẽ trông như một cách xếp thật.
 */
export function sceneMode(plan: PackingPlan | null, parcel: PackingPlanParcel | undefined): SceneMode {
  if (!plan) return 'no-plan'
  if (plan.status === 'computing') return 'computing'
  if (plan.status === 'failed') return 'failed'
  if (!parcel) return 'list'
  const placements = parcel.placements ?? []
  if (parcel.manualLayout === true || placements.length === 0) return 'list'
  if (!parcel.box.innerMm) return 'list'
  return 'scene'
}

/** Lòng thùng; dữ liệu cũ thiếu innerMm thì lấy kích thước ngoài trừ 6 mm. */
export function innerOf(parcel: PackingPlanParcel): PackingMm {
  if (parcel.box.innerMm) return parcel.box.innerMm
  const o = parcel.box.outerMm
  return {
    lengthMm: Math.max(1, o.lengthMm - 6),
    widthMm: Math.max(1, o.widthMm - 6),
    heightMm: Math.max(1, o.heightMm - 6),
  }
}

/** Kích thước lòng / ngoài thùng ở hệ three (m): [dài, cao, rộng]. */
export function boxSize(mm: PackingMm): Vec3 {
  return [mm.lengthMm * MM, mm.heightMm * MM, mm.widthMm * MM]
}

/** Khối chiếm chỗ của 1 món trong hệ three, gốc = tâm đáy lòng thùng. */
export function placementToThree(
  p: PackingPlacement,
  inner: PackingMm,
): { size: Vec3; center: Vec3 } {
  return {
    size: [p.dx * MM, p.dz * MM, p.dy * MM],
    center: [
      (p.x + p.dx / 2 - inner.lengthMm / 2) * MM,
      (p.z + p.dz / 2) * MM,
      (p.y + p.dy / 2 - inner.widthMm / 2) * MM,
    ],
  }
}

export function profileFor(
  profiles: PackingItemProfile[] | undefined,
  sku: string,
): PackingItemProfile | undefined {
  return profiles?.find((p) => p.sku === sku)
}

export function sortedPlacements(parcel: PackingPlanParcel): PackingPlacement[] {
  return [...(parcel.placements ?? [])].sort((a, b) => a.step - b.step)
}

/**
 * prepare: thùng + vật tư. fold: gấp áo (clip có sẵn). halfFold: gập đôi thêm (placement.folded).
 * zip: cho vào túi zip + kéo khoá (clip). zipFold: gập túi. bagPrep: túi xách vào túi chống bụi (clip).
 * shoeBox: đóng giày vào hộp (clip). caseIn: cho kính vào hộp kính, đóng nắp (clip).
 * place: đặt vào thùng / lên chồng hàng. slip: đặt phiếu đóng gói của từng đơn (kiện gộp).
 * fill: chèn vật liệu lấp trống (gối hơi, giấy) — làm xong mới đặt phiếu rồi gập nắp.
 * close: gập nắp thùng.
 * Túi niêm phong (PACKAGING_STANDARD mục 10) thay close bằng bagIn → seal → label.
 * note: bước thao tác của quy trình mẫu không có hoạt ảnh riêng (đếm món, dán tem thùng, bước kho tự thêm).
 */
export type PackStepKind =
  | 'prepare'
  | 'fold'
  | 'halfFold'
  | 'zip'
  | 'zipFold'
  | 'bagPrep'
  | 'shoeBox'
  | 'caseIn'
  | 'wrap'
  | 'tape'
  | 'place'
  | 'fill'
  | 'slip'
  | 'close'
  | 'bagIn'
  | 'seal'
  | 'label'
  | 'note'
  // AOFP-881 — lót đáy thùng trước khi đặt món.
  | 'pad'
  | 'count'

export type PackStep = {
  kind: PackStepKind
  /** Vị trí trong `sortedPlacements`; null cho prepare / close. */
  item: number | null
  /** AOFP-772 — bước thao tác lấy từ quy trình mẫu: câu và lưu ý đã lưu, hiện nguyên văn. */
  procedure?: GuideProcedureStep
  /** AOFP-881 — lớp lót của bước `pad` (để câu hướng dẫn ghi đúng vật tư và số lớp). */
  pad?: BottomPad
}

export type PackStepOptions = {
  /** Món cần bọc xốp hơi + dán băng keo trước khi đặt vào thùng (phụ kiện dễ vỡ). */
  wrapItem?: (profile: PackingItemProfile | undefined) => boolean
  /** Kiện là túi niêm phong. */
  mailer?: boolean
  /** Thùng có vật liệu chèn: chèn xong xuôi rồi mới đặt phiếu đơn hàng và gập nắp. */
  fill?: boolean
  /** AOFP-772 — quy trình mẫu chụp trong hướng dẫn của kiện; không có thì dùng thứ tự cố định cũ. */
  procedure?: GuideProcedureStep[]
  /** AOFP-881 — kiện có lót đáy: bước lót đứng ngay sau bước chuẩn bị, trước mọi món. */
  pad?: BottomPad | null
}

/** Bước của quy trình mẫu có hoạt ảnh riêng trong cảnh 3D; còn lại đứng yên (`note`). */
const ANIMATED: Record<'carton' | 'mailer', readonly PackStepKind[]> = {
  carton: ['fill', 'slip', 'count', 'close', 'label'],
  mailer: ['slip', 'count', 'bagIn', 'seal', 'label'],
}

export const PLACEMENTS_CODE = 'placements'

export function buildPackSteps(
  placements: PackingPlacement[],
  profiles: PackingItemProfile[] | undefined,
  options: PackStepOptions = {},
): PackStep[] {
  const steps: PackStep[] = [{ kind: 'prepare', item: null }]
  if (options.pad && !options.mailer) steps.push({ kind: 'pad', item: null, pad: options.pad })
  const placeItems = (): void => placements.forEach((p, item) => {
    const profile = profileFor(profiles, p.sku)
    const model = resolveItemModel(profile)
    if (model?.kind === 'garment') steps.push({ kind: 'fold', item })
    if (model?.prepStep) steps.push({ kind: model.prepStep, item })
    if (profile?.zipBagCode) {
      steps.push({ kind: 'zip', item })
      if (profile.zipBagFolded) steps.push({ kind: 'zipFold', item })
    }
    // Gập đôi thêm làm trên cả gói đã vào túi zip — cùng thứ tự với hướng dẫn chữ của BE.
    if (p.folded) for (let i = 0; i < (p.foldCount ?? 1); i++) steps.push({ kind: 'halfFold', item })
    if (options.wrapItem?.(profile)) steps.push({ kind: 'wrap', item }, { kind: 'tape', item })
    steps.push({ kind: 'place', item })
  })
  if (options.procedure?.length) {
    const animated = ANIMATED[options.mailer ? 'mailer' : 'carton']
    for (const procedure of options.procedure) {
      if (procedure.code === PLACEMENTS_CODE) placeItems()
      // Bước chèn chỉ có khi kiện thật sự có vật liệu chèn (AOFP-349).
      else if (procedure.code !== 'fill' || options.fill)
        steps.push({ kind: animated.find((k) => k === procedure.code) ?? 'note', item: null, procedure })
    }
    return steps
  }
  placeItems()
  if (options.fill && !options.mailer) steps.push({ kind: 'fill', item: null })
  // AOFP-474 — mọi kiện: in phiếu đơn hàng (mỗi đơn trong kiện 1 tờ), đặt lên trên hàng rồi mới đóng.
  steps.push({ kind: 'slip', item: null })
  if (options.mailer) {
    steps.push({ kind: 'bagIn', item: null }, { kind: 'seal', item: null }, { kind: 'label', item: null })
  } else {
    steps.push({ kind: 'close', item: null })
  }
  return steps
}

/** Lời mô tả cố định của các thao tác chung (không gắn món) — hoạt ảnh 3D và danh sách bước dùng chung. */
export function actionNote(kind: PackStepKind, vi: boolean): string | null {
  switch (kind) {
    case 'close':
      return vi
        ? 'Gập 2 nắp ngắn rồi 2 nắp dài, dán băng keo.'
        : 'Fold short flaps then long flaps, tape the box.'
    case 'slip':
      return vi ? 'Đặt phiếu đơn hàng (mỗi đơn 1 tờ) lên trên chồng hàng.' : "Place each order's slip on top of the stack."
    case 'bagIn':
      return vi
        ? 'Cho cả chồng hàng vào túi, món lớn và nặng nằm dưới.'
        : 'Slide the whole stack into the mailer, large and heavy items at the bottom.'
    case 'seal':
      return vi
        ? 'Ép bớt không khí, bóc lớp giấy bảo vệ keo, gập nắp dán kín. Không cần băng keo.'
        : 'Press out the air, peel the adhesive strip and seal the flap. No tape needed.'
    case 'label':
      return vi ? 'In tem mã nhóm, dán lên mặt phẳng lớn của túi.' : 'Print the group label and stick it on the large flat side.'
    default:
      return null
  }
}

/** Thao tác của một kiện — nguồn chung cho hoạt ảnh 3D và danh sách bước chữ để hai bên luôn khớp. */
export function packStepsForParcel(
  parcel: PackingPlanParcel,
  profiles: PackingItemProfile[] | undefined,
  options: Omit<PackStepOptions, 'mailer' | 'procedure'> = {},
): { placements: PackingPlacement[]; steps: PackStep[]; mailer: boolean } {
  const placements = sortedPlacements(parcel)
  const mailer = parcel.box.kind === 'mailer'
  return { placements, steps: buildPackSteps(placements, profiles, { ...options, mailer, procedure: parcel.guide?.procedure, pad: parcel.bottomPad }), mailer }
}

/** Món ở vị trí `item` đang ở trạng thái nào khi xem bước `index`. */
export type ItemRole = 'hidden' | 'staged' | 'placing' | 'placed'

export function itemRole(steps: PackStep[], index: number, item: number): ItemRole {
  const current = steps[index]
  if (!current) return 'hidden'
  if (current.item === item) return current.kind === 'place' ? 'placing' : 'staged'
  const placeAt = steps.findIndex((s) => s.kind === 'place' && s.item === item)
  if (placeAt >= 0 && placeAt < index) return 'placed'
  return 'hidden'
}

/** Tên ngắn của bước thao tác không có hoạt ảnh riêng. */
export function stepLabel(kind: PackStepKind, vi: boolean, mailer = false, code?: string): string {
  switch (kind) {
    case 'note':
      // Bước kho tự thêm: không biết nó vẽ gì, cảnh đứng yên ở đúng trạng thái của kiện lúc đó.
      return code === 'count' ? (vi ? 'Đếm đủ món' : 'Count the items') : vi ? 'Bước của kho' : 'Warehouse step'
    case 'count':
      return vi ? 'Đếm đủ món' : 'Count the items'
    case 'pad':
      return vi ? 'Lót đáy thùng' : 'Line the box bottom'
    case 'prepare':
      if (mailer) return vi ? 'Chuẩn bị túi niêm phong' : 'Prepare the mailer'
      return vi ? 'Chuẩn bị thùng và vật tư' : 'Prepare box and materials'
    case 'fold':
      return vi ? 'Gấp gọn món hàng' : 'Fold the item'
    case 'halfFold':
      if (mailer) return vi ? 'Gập đôi để vừa túi' : 'Fold in half to fit the mailer'
      return vi ? 'Gập đôi để vừa thùng' : 'Fold in half to fit the box'
    case 'zip':
      return vi ? 'Cho vào túi zip, kéo khoá' : 'Put into zip bag and close'
    case 'zipFold':
      return vi ? 'Gập đôi túi zip' : 'Fold the zip bag'
    case 'bagPrep':
      return vi ? 'Nhồi giấy, cho vào túi chống bụi' : 'Stuff and put into the dust bag'
    case 'shoeBox':
      return vi ? 'Đóng hộp giày' : 'Box the shoes'
    case 'caseIn':
      return vi ? 'Cho kính vào hộp kính' : 'Put the glasses into the case'
    case 'wrap':
      return vi ? 'Bọc xốp hơi quanh món' : 'Wrap in bubble wrap'
    case 'tape':
      return vi ? 'Dán băng keo cố định xốp' : 'Tape the wrap closed'
    case 'place':
      if (mailer) return vi ? 'Xếp lên chồng hàng' : 'Add to the stack'
      return vi ? 'Đặt vào thùng' : 'Place into the box'
    case 'fill':
      return vi ? 'Chèn vật liệu chèn' : 'Fill the gaps'
    case 'slip':
      return vi ? 'Đặt phiếu đơn hàng' : 'Add order slips'
    case 'close':
      return vi ? 'Gập nắp thùng' : 'Close the flaps'
    case 'bagIn':
      return vi ? 'Cho chồng hàng vào túi' : 'Slide the stack into the mailer'
    case 'seal':
      return vi ? 'Ép bớt khí, dán nắp' : 'Press out air and seal'
    case 'label':
      return vi ? 'Dán tem mã nhóm' : 'Apply the group label'
  }
}

/** Thời lượng hoạt ảnh của bước (giây) — clip trong file được kéo/nén cho vừa. */
export const STEP_SECONDS: Record<PackStepKind, number> = {
  prepare: 0,
  fold: 3.4,
  halfFold: 1.2,
  zip: 4,
  zipFold: 1.2,
  bagPrep: 5,
  shoeBox: 9,
  caseIn: 8,
  wrap: 5,
  tape: 2.4,
  place: 1.5,
  fill: 1.4,
  slip: 1.8,
  close: 3.4,
  bagIn: 3,
  seal: 2.2,
  label: 1,
  pad: 1.6,
  count: 2.4,
  // Không có hoạt ảnh: dừng đủ lâu để đọc câu.
  note: 1.5,
}

/**
 * AOFP-846 — trạng thái thùng carton ở bước `index`. Sau bước gập nắp thùng vẫn ĐÓNG (bước dán tem, bước kho tự thêm
 * đứng sau nó), không mở lại như khi `close` còn là bước cuối. Tem mã nhóm chỉ dán lên thùng đã đóng.
 */
export function cartonLidAt(steps: PackStep[], index: number): { closing: boolean; closed: boolean; label: 'none' | 'applying' | 'on' } {
  const closeAt = steps.findIndex((s) => s.kind === 'close')
  const closed = closeAt >= 0 && index > closeAt
  const labelAt = steps.findIndex((s, i) => s.kind === 'label' && closeAt >= 0 && i > closeAt)
  return {
    closing: index === closeAt,
    closed,
    label: labelAt < 0 || index < labelAt ? 'none' : index === labelAt ? 'applying' : 'on',
  }
}

/** Bước đếm: số món đã có dấu ở tiến độ 0–1 của bước. Dấu hiện lần lượt, hết bước thì đủ `total` dấu. */
export function countedAt(total: number, progress: number): number {
  return Math.min(total, Math.floor(Math.min(1, Math.max(0, progress)) * (total + 1)))
}

/** Phần thời gian của bước gấp dành cho clip; phần còn lại là lật món lên. */
export const FOLD_CLIP_SHARE = 0.72

export type WorkArea = {
  /** Tâm khu chuẩn bị trên sàn: [x, z], gốc = tâm thùng. */
  center: [number, number]
  /** Cạnh khu chuẩn bị (m). */
  size: number
  /** Độ cao cần vượt qua khi nhấc món vào thùng / túi (m). */
  clearance: number
}

/**
 * Khu chuẩn bị nằm cạnh thùng để áo trải phẳng không xuyên vách và nắp.
 * Thùng: phía +x. Túi niêm phong: vuông góc với hướng túi trượt vào.
 */
export function workAreaFor(outer: PackingMm, inner: PackingMm, mailer: boolean): WorkArea {
  const lengthM = outer.lengthMm * MM
  const widthM = outer.widthMm * MM
  const heightM = outer.heightMm * MM
  const size = Math.max(0.5, Math.max(lengthM, widthM) * 1.2)
  if (mailer) {
    const alongX = inner.lengthMm > inner.widthMm
    const gap = 0.08
    return alongX
      ? { center: [0, widthM / 2 + gap + size / 2], size, clearance: heightM + 0.06 }
      : { center: [lengthM / 2 + gap + size / 2, 0], size, clearance: heightM + 0.06 }
  }
  // Nắp thùng mở choãi ra ngoài: chừa khe và nhấc cao hơn đầu nắp.
  const flap = Math.min(lengthM, widthM) / 2
  const x = lengthM / 2 + flap * 0.55 + 0.06 + size / 2
  return {
    // Nhìn chéo thì +x đi xuống góc phải: lùi khu chuẩn bị về sau để nó nằm ngang hàng với thùng, thùng hiện to hơn.
    center: [x, -x * 0.45],
    size,
    clearance: heightM + flap * 0.7 + 0.05,
  }
}

/** Các góc của thùng (kể cả nắp mở) hoặc túi, cùng khu chuẩn bị: camera phải thấy đủ các điểm này. */
export function sceneCorners(outer: PackingMm, inner: PackingMm, mailer: boolean): Vec3[] {
  const [length, height, width] = boxSize(outer)
  const area = workAreaFor(outer, inner, mailer)
  const corners: Vec3[] = []
  const add = (x0: number, x1: number, z0: number, z1: number, y: number): void => {
    for (const x of [x0, x1]) for (const z of [z0, z1]) corners.push([x, 0, z], [x, y, z])
  }
  add(-length / 2, length / 2, -width / 2, width / 2, height)
  const half = area.size / 2
  add(area.center[0] - half, area.center[0] + half, area.center[1] - half, area.center[1] + half, 0)
  if (mailer) {
    // Túi rộng hơn chồng hàng, nằm phía + của cạnh dài trước khi trượt vào.
    if (inner.lengthMm > inner.widthMm) add(-length / 2, length * 1.5 + 0.14, -width / 2 - 0.02, width / 2 + 0.02, height)
    else add(-length / 2 - 0.02, length / 2 + 0.02, -width / 2, width * 1.5 + 0.14, height)
  } else {
    // Chỉ nắp của hai vách phía xa mở ra trong hình.
    const flap = Math.min(length, width) / 2
    corners.push([-length / 2 - flap * 0.75, height + flap * 0.67, -width / 2], [-length / 2 - flap * 0.75, height + flap * 0.67, width / 2])
    corners.push([-length / 2, height + flap * 0.67, -width / 2 - flap * 0.75], [length / 2, height + flap * 0.67, -width / 2 - flap * 0.75])
  }
  return corners
}

/** Màu theo thứ tự đơn trong kiện gộp, cùng tông với chip người nhận. */
/* eslint-disable no-restricted-syntax -- màu vật liệu của cảnh 3D, phân biệt đơn */
const ORDER_COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#f43f5e', '#14b8a6']

export function orderColor(index: number): string {
  return ORDER_COLORS[index % ORDER_COLORS.length] ?? '#0ea5e9'
}
/* eslint-enable no-restricted-syntax */

/** Có ít nhất một món mang số lớp thì mới có danh sách theo lớp. */
export function hasLayers(parcel: PackingPlanParcel | null | undefined): boolean {
  return parcel?.placements?.some((p) => typeof p.layer === 'number') === true
}
