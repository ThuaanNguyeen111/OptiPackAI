import { fail, runScript, start, storeTable } from './shelf-seed/common';

/**
 * 02/01/2027 — chép ảnh từ AURELLE sang Chợ Phiên cho sản phẩm Chợ Phiên chưa có ảnh (cùng danh mục + số mẫu SKU).
 * Chỉ chép đường dẫn: `/storefront/images/:id` tìm ảnh ở mọi web nên 2 web dùng chung file. Không đổi trạng thái bán.
 * `--mo-ban` = sản phẩm nào AURELLE đang bán thì mở bán luôn bên Chợ Phiên.
 *   npx ts-node --transpile-only -r tsconfig-paths/register -r dotenv/config scripts/copy-images-to-chophien.ts [--mo-ban] [--apply]
 */
start(runScript(async (c, apply, args) => {
  const publish = args.includes('--mo-ban');
  const from = storeTable(c, 'aurelle');
  const to = storeTable(c, 'chophien');
  const targets = await to('storefront_products').find({ deleted_at: null, sku_category_code: { $ne: null } }).toArray();
  let copied = 0;
  let opened = 0;
  const waiting: string[] = [];
  for (const product of targets) {
    const source = await from('storefront_products').findOne({ sku_category_code: product.sku_category_code, sku_model_no: product.sku_model_no, deleted_at: null });
    if (!source) continue;
    const needImage = !product.thumbnail_url;
    if (needImage && !source.thumbnail_url) { waiting.push(String(product.name)); continue; }
    const open = publish && product.status === 'draft' && source.status === 'active';
    if (!needImage && !open) continue;
    console.log(`${String(product.name)}${needImage ? ' · chép ảnh' : ''}${open ? ' · mở bán' : ''}`);
    if (needImage) copied += 1;
    if (open) opened += 1;
    if (!apply) continue;
    const now = new Date();
    await to('storefront_products').updateOne({ _id: product._id }, {
      $set: { ...(needImage ? { thumbnail_url: source.thumbnail_url, gallery_images: source.gallery_images } : {}), ...(open ? { status: 'active' } : {}), updated_at: now },
    });
    if (!needImage) continue;
    for (const variant of await from('storefront_product_variants').find({ product_id: source._id, image_url: { $nin: [null, ''] } }).toArray()) {
      await to('storefront_product_variants').updateOne({ product_id: product._id, sku: variant.sku }, { $set: { image_url: variant.image_url, updated_at: now } });
    }
  }
  if (targets.length === 0) fail('Chợ Phiên chưa có sản phẩm nào.');
  console.log(`\nChép ảnh: ${String(copied)} sản phẩm. Mở bán: ${String(opened)}.`);
  if (waiting.length > 0) console.log(`Chưa có ảnh bên AURELLE (${String(waiting.length)}): ${waiting.join(', ')}`);
}, ['--mo-ban']));
