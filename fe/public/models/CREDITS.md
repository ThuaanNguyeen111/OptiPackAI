# Nguồn và giấy phép model 3D

Mọi file `.glb` trong thư mục này phải có một dòng ở đây trước khi commit. Model dùng giấy phép CC-BY thì phải hiện dòng ghi công trên giao diện, ở màn có dùng model đó.

Cột "Thông tin trong file" đọc từ phần `asset` của file GLB. Cột "Nguồn" và "Giấy phép" do người thêm file điền. Để trống nghĩa là **chưa xác minh**, chưa được commit.

## Model hướng dẫn đóng gói (màn đóng gói)

| File | Dùng cho | Thông tin trong file | Nguồn | Giấy phép |
| --- | --- | --- | --- | --- |
| `sampleS.glb` | Thùng `CTN-003` (mã cũ `BOX-S`) | Xuất từ Blender (glTF I/O 5.2.41); node `carton_*_box` + 4 nắp `flap_*` | | |
| `sampleM.glb` | Thùng `CTN-009` (mã cũ `BOX-M`) | Như trên | | |
| `sampleL.glb` | Thùng `CTN-011` (mã cũ `BOX-L`) | Như trên | | |
| `sampleLT.glb` | Thùng `CTN-010` (mã cũ `BOX-LT`) | Như trên | | |
| `polo.glb` | Không dùng từ 01/11/2026 (loại `shirt` chuyển sang `somi.glb`) | Xuất từ Blender; có khung xương, clip `PackPolo` khoảng 21 s; kèm node tay, túi zip, túi nilon, băng keo, nhãn (ẩn khi đặt vào thùng). Mesh áo đã giảm xuống khoảng 18 nghìn tam giác | | |
| `tshirt.glb` | `t_shirt` | Dựng lại từ `polo.glb` (bỏ cổ polo, hàng nút, túi ngực; cổ tròn có viền bo); clip `PackTshirt`; cùng cấu trúc `polo.glb` | | |
| `somi.glb` | `productCategory = shirt` | Bản `tshirt.glb` cũ (áo sơ mi dài tay, clip `PackShirt`); mesh áo đã giảm xuống khoảng 18 nghìn tam giác; thêm node `shirt_card` (bìa cứng 210×247 mm sau lưng áo, tự dựng bằng Blender) | | |
| `pants.glb` | `trousers` | Cùng cấu trúc `polo.glb`; clip `PackPants`; mesh đã giảm xuống khoảng 18 nghìn tam giác | | |
| `shorts.glb` | `shorts` | Cùng cấu trúc `polo.glb`; clip `PackShorts`; mesh đã giảm xuống khoảng 18 nghìn tam giác | | |
| `dress.glb` | `dress` | Dựng lại: tấm váy hai lớp gấp bằng khung xương, kèm node `tissue_sheet` (giấy lót); clip `PackDress`; cùng cấu trúc `polo.glb` | | |
| `bomber.glb` | `jacket` | Cùng cấu trúc `polo.glb`; clip `PackBomber`; mesh đã giảm xuống khoảng 18 nghìn tam giác | | |
| `shoepack.glb` | `shoes` | Xuất từ Blender; hộp giày có 2 chiếc (mesh giày đã giảm xuống khoảng 9 nghìn tam giác), giấy, túi chống ẩm; clip `PackShoes` | | |
| `handbag.glb` | `bag` | Tự dựng bằng three.js từ script `fe/scripts/make-handbag-model.mjs` (không dùng asset ngoài), kèm 3 texture PNG nhúng (vân da hạt, vải linen dustbag có huy hiệu, giấy lót nhăn); node `bag_body`, `bag_handle_front`, `bag_handle_back`, `bag_flap`, `stuffing`, `dustbag` (có morph `cinch`); clip `PackBag` 7,5 s: gập 2 quai xách → mở nắp → nhồi giấy lót → đóng nắp khoá xoay mạ vàng → cho vào dustbag ôm dáng → thắt dây rút → đưa về tâm | Tự dựng bằng code (`fe/scripts/make-handbag-model.mjs`), không dùng asset ngoài | |
| `mailer.glb` | Kiện `box.kind = mailer` (túi niêm phong) | Tự dựng bằng Blender, không dùng asset ngoài; node `mailer_body`, `mailer_flap`, `shipping_label`; clip `PackMailer` 7,5 s | Tự dựng bằng Blender, không dùng asset ngoài | |

## Model trang giới thiệu (`Hero3DCanvas`)

| File | Nguồn | Giấy phép |
| --- | --- | --- |
| `shirt.glb` | | |
| `trousers.glb` | | |
| `backpack.glb` | | |
| `hat.glb` | | |
| `glasses.glb` | | |

Không ghi đè các file này bằng model của màn đóng gói. Trang giới thiệu dùng tỉ lệ co chỉnh riêng cho từng file trong `fe/src/utils/packing-scene.ts`.

## Model vật tư đóng gói (`materials/`)

Tự dựng bằng Blender 5.2 từ script `fe/blender/make_packing_materials.py`, không dùng asset ngoài. Đơn vị mét, trục Y hướng lên, đáy nằm ở y = 0. Chạy lại script để dựng lại 8 file vật tư. `materials/accessory_case.glb` (kính + hộp kính) dựng riêng bằng Blender, không có script — xem dòng cuối bảng.

| File | Dùng cho (`materials[].type` của BE) | Kích thước thật | Ghi chú |
| --- | --- | --- | --- |
| `materials/bubble_wrap.glb` | `bubble_wrap` — xốp hơi bọc hàng | 300 × 200 mm | Màng trong có bong bóng; vật liệu trong suốt |
| `materials/air_pillow.glb` | `air_pillow` — gối hơi lấp trống | 120 × 80 × 26 mm | 3 khoang phồng, có van; vật liệu trong suốt |
| `materials/fragile_label.glb` | `fragile_tape` — tem cảnh báo hàng dễ vỡ | 80 × 50 mm | Tem đỏ, ly vỡ, chữ FRAGILE / HANDLE WITH CARE; nằm phẳng, mặt hướng lên |
| `materials/foam_corner.glb` | `foam_corner` — góc xốp | 50 × 50 × 50 mm | 3 vách dày 8 mm, mở ở góc trong |
| `materials/corrugated_divider.glb` | `corrugated_divider` — vách ngăn carton sóng | 300 × 200 × 4 mm | Lộ lớp sóng ở một dải mép |
| `materials/kraft_paper.glb` | `kraft_paper` — giấy kraft vò độn | đường kính khoảng 100 mm | Bóng giấy vò |
| `materials/tissue_paper.glb` | `tissue_paper` — giấy lót | 250 × 180 mm | Chồng 3 tờ gợn sóng |
| `materials/tape_roll.glb` | Băng keo dán thùng (không có trong danh mục vật tư) | ⌀ 76 × 48 mm | Cuộn băng keo, lõi giấy |
| `materials/accessory_case.glb` | `productCategory = accessory` (kính + hộp kính) | Hộp 165 × 62 × 58 mm | Tự dựng bằng Blender 5.2, không dùng asset ngoài; không giữ script dựng, muốn sửa thì mở file `.glb` trong Blender. Có kính (gọng, 2 tròng, càng gập được) và hộp cứng (thân, nắp bản lề, khoá gài). Clip `PackGlasses` 7,2 s: mở nắp → gập càng → nhấc kính nằm ngang → hạ vào hộp → đóng nắp. Sau đó bọc xốp hơi + dán băng keo trước khi đặt vào thùng. Cuối clip kính nằm trong hộp đóng kín |

## Khung phụ kiện cụ thể (`accessories/`, 01/12/2026)

Tự dựng bằng three.js từ script `fe/scripts/make-accessory-models.mjs`, không dùng asset ngoài, không có clip. Đơn vị mét, trục Y hướng lên, đáy ở y = 0. Chạy `node fe/scripts/make-accessory-models.mjs` để dựng lại. Nạp vào thư viện bằng `be/scripts/seed-accessory-models.ts`; AI "Dựng từ mô tả" chọn theo `be/src/modules/product-models/accessory-frames.ts`.

| File | Khung | Khối bao |
| --- | --- | --- |
| `accessories/cap.glb` | Mũ lưỡi trai | 198 × 125 × 286 mm |
| `accessories/bucket_hat.glb` | Mũ vành / bucket | 310 × 96 × 310 mm |
| `accessories/sandals.glb` | Dép / sandal (2 chiếc) | 228 × 72 × 278 mm |
| `accessories/wallet.glb` | Ví / bóp | 121 × 23 × 96 mm |
| `accessories/belt.glb` | Thắt lưng (cuộn) | 119 × 38 × 111 mm |
| `accessories/scarf.glb` | Khăn (gấp) | 206 × 27 × 143 mm |
| `accessories/socks.glb` | Tất / vớ (2 đôi cuộn) | 102 × 45 × 111 mm |
