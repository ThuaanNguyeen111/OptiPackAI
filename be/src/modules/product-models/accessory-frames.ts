/**
 * Khung phụ kiện cụ thể (01/12/2026) — tách khỏi khung chung "Phụ kiện trong hộp" (kính + hộp kính).
 * File GLB tự dựng bằng fe/scripts/make-accessory-models.mjs, nạp bằng be/scripts/seed-accessory-models.ts.
 * `match` chạy trên câu mô tả / tên sản phẩm tiếng Việt: dùng lookaround chữ Unicode vì \b của JS chỉ hiểu ASCII.
 */
export interface AccessoryFrame {
  name: string;
  path: string;
  match: RegExp;
}

const word = (alternatives: string): RegExp => new RegExp(`(?<!\\p{L})(${alternatives})(?!\\p{L})`, 'iu');

/** Thứ tự là thứ tự ưu tiên: "mũ len", "mũ vành" phải khớp trước khi rơi vào "mũ" chung của mũ lưỡi trai. */
export const ACCESSORY_FRAMES: AccessoryFrame[] = [
  { name: 'Mũ len / beanie', path: '/models/accessories/beanie.glb', match: word('mũ len|nón len|beanie|mũ trùm len|mũ đan') },
  { name: 'Mũ vành / bucket', path: '/models/accessories/bucket_hat.glb', match: word('mũ vành|nón vành|bucket|tai bèo|mũ cói|nón cói|mũ rơm|nón rơm|panama|fedora') },
  { name: 'Mũ lưỡi trai', path: '/models/accessories/cap.glb', match: word('lưỡi trai|snapback|mũ kết|nón kết|mũ|nón') },
  { name: 'Dép / sandal', path: '/models/accessories/sandals.glb', match: word('dép|sandal|guốc|xỏ ngón|tông') },
  { name: 'Ví / bóp', path: '/models/accessories/wallet.glb', match: word('ví|bóp|ví da') },
  { name: 'Thắt lưng (cuộn)', path: '/models/accessories/belt.glb', match: word('thắt lưng|dây nịt|dây lưng|belt') },
  { name: 'Khăn (gấp)', path: '/models/accessories/scarf.glb', match: word('khăn|khăn quàng|khăn choàng') },
  { name: 'Tất / vớ (cuộn)', path: '/models/accessories/socks.glb', match: word('tất|vớ') },
];

/** Khung phụ kiện khớp câu chữ, hoặc null. */
export function accessoryFrameFor(text: string): AccessoryFrame | null {
  return ACCESSORY_FRAMES.find((f) => f.match.test(text)) ?? null;
}
