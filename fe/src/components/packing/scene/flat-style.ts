import {
  Color,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  SkinnedMesh,
  type BufferGeometry,
  type Material,
  type MeshPhysicalMaterial,
  type Object3D,
} from 'three'
import { categoryColor } from '../product-models'

/**
 * Đổi mô hình 3D sang phong cách hình minh hoạ: màu phẳng, không bóng, viền nét mảnh ở cạnh gãy.
 * Dáng và hoạt ảnh của file giữ nguyên. File có sẵn đổi sang bảng màu chung theo tên vật liệu;
 * file tải lên giữ màu và ảnh vân của file.
 */

const INK = '#152d35'

const PALETTE: Record<string, string> = {
  // Quần áo (thư viện mô hình)
  shirt_body: categoryColor('shirt'),
  polo_body: categoryColor('shirt'),
  tshirt_body: categoryColor('t_shirt'),
  pants_fabric: categoryColor('trousers'),
  shorts_fabric: categoryColor('shorts'),
  dress_navy: categoryColor('dress'),
  bomber_body: categoryColor('jacket'),
  shirt_seam: '#cdb88f',
  polo_seam: '#cdb88f',
  tshirt_seam: '#c9d6cf',
  tshirt_collar: '#9fb6ad',
  pants_seam: '#3b5873',
  shorts_seam: '#a8842e',
  dress_seam: '#97402e',
  bomber_rib: '#265149',
  zip_track_m: '#8fbcc4',
  zip_slider_m: '#3b7c8a',
  // Túi xách
  bag_leather: categoryColor('bag'),
  bag_leather_trim: '#945b38',
  bag_leather_dark: '#6c4024',
  bag_lining: '#cc8f68',
  bag_hardware: '#e2be62',
  bag_hardware_dark: '#a37e32',
  bag_stitch: '#f4e8ce',
  bag_edge_paint: '#4a2917',
  dustbag_cloth: '#f1e3c6',
  dustbag_cord: '#b9824a',
  dustbag_tassel: '#8d5b32',
  stuffing_paper: '#f8faf9',
  // Giày + hộp giày
  cardboard_box: categoryColor('shoes'),
  card: '#f1e3c6',
  sole_white: '#f4f7f5',
  upper_navy: '#c8604a',
  padding_navy: '#b14f3b',
  patch_navy: '#97402e',
  lace_navy: '#f1e3c6',
  lining_dark: '#97402e',
  stripe_silver: '#f1e3c6',
  // Kính + hộp kính
  case_shell: '#5d7f9e',
  case_trim: '#dbe5df',
  case_lining: '#f1e3c6',
  glasses_frame: '#7a5230',
  glasses_temple: '#7a5230',
  glasses_hinge: '#e2b07a',
  glasses_lens: '#8fbcc4',
  // Phụ kiện
  belt_leather: '#8a5a38',
  belt_buckle: '#d9c48a',
  bucket_body: '#d9b04c',
  bucket_band: '#8a5a38',
  cap_crown: '#c8604a',
  cap_brim: '#b14f3b',
  cap_stitch: '#f1e3c6',
  cap_strap: '#97402e',
  cap_button: '#f1e3c6',
  sandal_sole_l: '#e2b07a',
  sandal_sole_r: '#e2b07a',
  sandal_strap_l: '#c8604a',
  sandal_strap_r: '#c8604a',
  scarf_layers: '#c8604a',
  scarf_folds: '#b14f3b',
  sock_roll_0: '#5d7f9e',
  sock_roll_1: '#f1e3c6',
  sock_cuff_0: '#3b5873',
  sock_cuff_1: '#cdb88f',
  wallet_body: categoryColor('bag'),
  wallet_stitch: '#f1e3c6',
  // Túi niêm phong
  pe_white: '#f4f7f5',
  pe_black: '#4a6b70',
  pe_glue: '#c9d6cf',
  label_paper: '#fffdf6',
  // Vật liệu chống sốc
  pillow_plastic: '#b9dbe2',
  pillow_valve: '#8fbcc4',
  bubble_air: '#cfe6ea',
  bubble_film: '#b9dbe2',
  kraft_flute: '#a8834f',
  kraft_card: '#c9a477',
  kraft_paper: '#cfa873',
  foam_eps: '#f4f7f5',
  label_red: '#c8604a',
  label_white: '#fffdf6',
  tape_body: '#e3c48f',
  tape_core: '#b8925f',
  tissue: '#fff8e8',
}

/** Bỏ đuôi `.001` Blender tự thêm. */
export function paletteColor(materialName: string): string | null {
  return PALETTE[materialName.replace(/\.\d+$/, '')] ?? null
}

export function flatMaterial(source: Material): Material {
  const m = source as MeshPhysicalMaterial
  if (!m.color) return source.clone()
  const palette = paletteColor(m.name)
  // Kính dùng transmission: cảnh phẳng không khúc xạ, vẽ thành màu trong mờ.
  const glass = (m.transmission ?? 0) > 0
  const shared = {
    name: m.name,
    color: palette ? new Color(palette) : m.color.clone(),
    map: m.map ?? null,
    alphaMap: m.alphaMap ?? null,
    alphaTest: m.alphaTest,
    side: m.side,
    vertexColors: m.vertexColors,
    transparent: m.transparent || glass,
    opacity: glass ? Math.min(m.opacity, 0.45) : m.opacity,
    depthWrite: m.depthWrite,
  }
  return new MeshLambertMaterial(shared)
}

const EDGE_ANGLE = 32
/** Lưới quá dày: bỏ viền thay vì treo trình duyệt. */
const EDGE_MAX_VERTICES = 60_000
/** Nhiều nét hơn mức này (bong bóng xốp, dây giày, khía băng keo) thì thành mảng đen: không vẽ viền. */
const EDGE_MAX_LINES = 240
const edgeCache = new WeakMap<BufferGeometry, EdgesGeometry | null>()
const edgeMaterial = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.38 })

function edgesOf(geometry: BufferGeometry): EdgesGeometry | null {
  const hit = edgeCache.get(geometry)
  if (hit !== undefined) return hit
  const made = new EdgesGeometry(geometry, EDGE_ANGLE)
  const kept = made.attributes.position.count / 2 <= EDGE_MAX_LINES ? made : null
  if (!kept) made.dispose()
  edgeCache.set(geometry, kept)
  return kept
}

/**
 * Áp cho bản clone của file, không sửa vật liệu trong cache của useGLTF.
 * `edges: false` cho lưới sắp bị shader gập uốn: nét viền không uốn theo được.
 */
export function illustrate<T extends Object3D>(root: T, { edges = true } = {}): T {
  const done = new Map<Material, Material>()
  const convert = (m: Material): Material => {
    const made = done.get(m) ?? flatMaterial(m)
    done.set(m, made)
    return made
  }
  const meshes: Mesh[] = []
  root.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o)
  })
  for (const mesh of meshes) {
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material)
    const geometry = mesh.geometry as BufferGeometry
    const still = !(mesh instanceof SkinnedMesh) && Object.keys(geometry.morphAttributes).length === 0
    // Màng trong suốt (gối hơi, túi bọc) cong mềm: cạnh gãy của lưới không phải nét thật.
    const film = [mesh.material].flat().some((m: Material) => m.transparent)
    if (!edges || !still || film || (geometry.attributes.position?.count ?? Infinity) > EDGE_MAX_VERTICES) continue
    const lines = edgesOf(geometry)
    if (lines) mesh.add(new LineSegments(lines, edgeMaterial))
  }
  return root
}
