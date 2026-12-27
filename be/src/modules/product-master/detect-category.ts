import { ProductCategory } from '../../common/enums/product-category.enum';

/**
 * Đoán loại hàng từ tên sản phẩm, không có thì từ mã SKU — chỉ để điền sẵn form, kho vẫn xác nhận.
 * Tên có dấu dùng mẫu có dấu: bỏ dấu thì "đậm"/"đảm" lẫn với "đầm", "đẹp" lẫn với "dép".
 */
const RULES: [ProductCategory, withAccents: string, ascii: string][] = [
  [ProductCategory.JACKET, 'áo (?:khoác|hoodie|nỉ|gió|phao)|bomber|hoodie|blazer|cardigan|jacket', 'ao ?khoac|khoac|bomber|hoodie|blazer|cardigan|jacket'],
  [ProductCategory.T_SHIRT, 'áo (?:thun|phông)|t-?shirt', 'ao ?(?:thun|phong)|thun|t ?shirt|tee'],
  [ProductCategory.SHIRT, '(?:áo )?sơ ?mi|(?:áo )?polo', '(?:ao ?)?so ?mi|(?:ao ?)?polo|shirt'],
  [ProductCategory.SHORTS, 'quần (?:\\p{L}+ )?(?:short|đùi|sooc|soóc)|shorts?', 'quan ?(?:short|dui|sooc)|shorts?'],
  [ProductCategory.TROUSERS, 'quần|jeans?', 'quan ?(?:dai|jean|tay|kaki)|quan|jeans?'],
  [ProductCategory.DRESS, 'đầm|váy', 'dam|vay|dress'],
  [ProductCategory.SANDALS, 'dép|sandals?|xăng ?đan', 'dep|sandals?'],
  [ProductCategory.SHOES, 'giày|giầy|sneakers?', 'giay|sneakers?|shoes?'],
  // Đứng trước túi/phụ kiện: "gấu bông đeo túi" vẫn là gấu bông nhờ luật "từ đứng sớm nhất thắng".
  [ProductCategory.PLUSH, 'gấu bông|thú bông|thú nhồi bông|gối ôm', 'gau ?bong|thu ?bong|goi ?om|teddy|plush'],
  [ProductCategory.BAG, 'túi|balo|ba lô', 'tui ?xach|tui|balo|bag'],
  [ProductCategory.ACCESSORY, 'mũ|nón|(?:mắt )?kính|khăn|thắt lưng|dây nịt|ví|tất|vớ', 'mu|non|mat ?kinh|kinh|khan|that ?lung|vi|tat|vo|cap'],
];

/** Từ chỉ loại hàng đứng sớm nhất thắng ("Áo thun phối quần short" là áo thun). */
function earliest(text: string, column: 1 | 2): ProductCategory | null {
  let best: { at: number; category: ProductCategory } | null = null;
  for (const rule of RULES) {
    const at = text.search(new RegExp(`(?<!\\p{L})(?:${rule[column]})(?!\\p{L})`, 'u'));
    if (at >= 0 && (best === null || at < best.at)) best = { at, category: rule[0] };
  }
  return best?.category ?? null;
}

export function detectCategory(productName: string | null | undefined, sellerSku: string): ProductCategory | null {
  const name = (productName ?? '').normalize('NFC').toLowerCase();
  const fromName = /[^\x20-\x7e]/.test(name) ? earliest(name, 1) : earliest(name, 2);
  return fromName ?? earliest(sellerSku.toLowerCase().replace(/[^a-z]+/g, ' '), 2);
}
