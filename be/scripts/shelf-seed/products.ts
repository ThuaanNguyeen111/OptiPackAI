/**
 * Sản phẩm mẫu lấp kệ (Thuận duyệt 02/01/2027). `rack` = khu, dãy, bên + số kệ; `tiers` = các tầng liền nhau.
 * `price` = giá bán AURELLE (nghìn đồng). Chợ Phiên = 85% làm tròn xuống nghìn, giá nhập gốc = 50%.
 */
export interface ShelfProduct {
  rack: string;
  tiers: number[];
  category: string;
  model: number;
  name: string;
  colors: string[];
  price: number;
  description: string;
}

const ALL = ['DEN', 'BE', 'XANHDUONG', 'XANHLA', 'TRANG', 'VANG', 'DO'];
const p = (
  rack: string, tiers: number[], category: string, model: number, name: string, colors: string[], price: number, description: string,
): ShelfProduct => ({ rack, tiers, category, model, name, colors, price, description });

export const SHELF_PRODUCTS: ShelfProduct[] = [
  // Khu Áo
  p('KA-D1-P2', [1, 2], 'DAM', 31, 'Đầm suông midi cổ tròn tay ngắn', ['DEN', 'BE', 'TRANG', 'DO'], 150, 'Đầm suông dáng midi, cổ tròn, tay ngắn. Dễ mặc đi làm và đi chơi.'),
  p('KA-D1-P2', [3, 4], 'SOMI', 32, 'Áo sơ mi linen dài tay dáng rộng', ['DEN', 'TRANG', 'BE', 'XANHDUONG'], 170, 'Áo sơ mi linen dài tay, dáng rộng thoáng, mặc riêng hoặc khoác ngoài.'),
  p('KA-D1-P3', [1, 2], 'DAM', 33, 'Đầm hoa nhí tay phồng dáng xòe', ['TRANG', 'VANG', 'XANHDUONG', 'DO'], 180, 'Đầm họa tiết hoa nhí, tay phồng, chân váy xòe nhẹ.'),
  p('KA-D1-P3', [3, 4], 'AOTHUN', 34, 'Áo thun cotton cổ tròn dáng regular', ['DEN', 'TRANG', 'BE', 'XANHDUONG'], 90, 'Áo thun cotton cổ tròn, dáng regular, phối được với nhiều kiểu quần.'),
  p('KA-D1-P5', [1, 2], 'AOTHUN', 35, 'Áo thun oversize vai rơi unisex', ['DEN', 'TRANG', 'XANHLA', 'DO'], 110, 'Áo thun oversize vai rơi, nam nữ đều mặc được.'),
  p('KA-D1-P5', [3, 4], 'KHOAC', 36, 'Áo khoác gió có mũ chống nắng', ['DEN', 'BE', 'XANHDUONG', 'XANHLA'], 160, 'Áo khoác gió mỏng nhẹ, có mũ, khóa kéo trước.'),
  p('KA-D1-T1', [1, 2], 'DAM', 37, 'Đầm maxi hai dây dáng dài đi biển', ['DEN', 'TRANG', 'XANHDUONG', 'DO'], 200, 'Đầm maxi hai dây, dáng dài, hợp đi biển và dạo phố.'),
  p('KA-D1-T1', [3, 4], 'KHOAC', 38, 'Áo khoác cardigan len dệt kim cài nút', ['DEN', 'BE', 'TRANG', 'DO'], 150, 'Áo cardigan len dệt kim, cài nút trước, dễ khoác ngoài.'),
  p('KA-D1-T3', [1, 2], 'AOTHUN', 39, 'Áo thun tay lỡ form rộng Hàn Quốc', ['XANHDUONG', 'XANHLA', 'VANG', 'DO'], 100, 'Áo thun tay lỡ, form rộng theo phong cách Hàn Quốc.'),
  p('KA-D1-T3', [3, 4], 'AOTHUN', 40, 'Áo thun baby tee ôm dáng ngắn', ['DEN', 'TRANG', 'BE', 'DO'], 80, 'Áo thun baby tee dáng ngắn, ôm nhẹ, hợp quần lưng cao.'),
  p('KA-D1-T4', [1, 2], 'AOTHUN', 41, 'Áo thun kẻ sọc ngang cổ tròn', ['DEN', 'XANHDUONG', 'XANHLA', 'DO'], 120, 'Áo thun kẻ sọc ngang, cổ tròn, tay ngắn.'),
  p('KA-D1-T4', [3, 4], 'SOMI', 42, 'Áo sơ mi Oxford cổ cài nút', ['DEN', 'TRANG', 'XANHDUONG', 'BE'], 180, 'Áo sơ mi vải Oxford, cổ cài nút, mặc đi làm.'),
  p('KA-D1-T5', [1, 2], 'DAM', 43, 'Đầm sơ mi thắt eo dáng chữ A', ['BE', 'TRANG', 'XANHDUONG', 'XANHLA'], 170, 'Đầm sơ mi cài nút trước, có dây thắt eo, dáng chữ A.'),
  p('KA-D1-T5', [3, 4], 'SOMI', 44, 'Áo sơ mi cổ trụ tay dài tối giản', ['DEN', 'TRANG', 'BE', 'XANHLA'], 140, 'Áo sơ mi cổ trụ, tay dài, kiểu tối giản.'),
  p('KA-D2-P2', [1, 2], 'SOMI', 45, 'Áo sơ mi lụa satin công sở', ['DEN', 'TRANG', 'BE', 'DO'], 160, 'Áo sơ mi lụa satin bề mặt mịn, mặc công sở.'),
  p('KA-D2-P2', [3, 4], 'KHOAC', 46, 'Áo hoodie nỉ khóa kéo có mũ', ['DEN', 'TRANG', 'BE', 'XANHDUONG'], 170, 'Áo hoodie nỉ khóa kéo, có mũ và hai túi trước.'),
  p('KA-D2-T3', [1, 2], 'KHOAC', 47, 'Áo khoác denim form rộng hai túi ngực', ['XANHDUONG', 'XANHLA', 'BE', 'DO'], 180, 'Áo khoác denim form rộng, hai túi ngực có nắp.'),
  p('KA-D2-T3', [3, 4], 'KHOAC', 48, 'Áo khoác dù hai lớp cổ cao', ['DEN', 'XANHDUONG', 'VANG', 'DO'], 140, 'Áo khoác dù hai lớp, cổ cao, khóa kéo trước.'),
  p('KA-D3-T1', [1, 2], 'POLO', 49, 'Áo polo cá sấu bo tay dáng slim', ALL, 110, 'Áo polo vải cá sấu, bo tay, dáng slim.'),
  p('KA-D3-T1', [3, 4], 'SOMI', 50, 'Áo sơ mi đũi cộc tay cổ vest', ['TRANG', 'BE', 'XANHDUONG', 'VANG'], 130, 'Áo sơ mi đũi cộc tay, cổ vest, mặc mát ngày nóng.'),
  // Khu Quần
  p('KB-D1-P1', [1, 2], 'SHORT', 51, 'Quần short denim lưng cao gấu tua rua', ['DEN', 'TRANG', 'XANHDUONG'], 150, 'Quần short denim lưng cao, gấu tua rua.'),
  p('KB-D1-P1', [3, 4], 'QUANDAI', 52, 'Quần tây ống đứng cạp cao công sở', ['DEN', 'BE', 'TRANG', 'XANHDUONG'], 190, 'Quần tây ống đứng, cạp cao, mặc đi làm.'),
  p('KB-D1-P2', [1, 2], 'VAY', 53, 'Chân váy chữ A lưng cao có túi', ['BE', 'DO'], 160, 'Chân váy chữ A lưng cao, có túi.'),
  p('KB-D1-P2', [3, 4], 'VAY', 54, 'Chân váy midi xòe cạp chun', ['DEN', 'BE', 'TRANG', 'XANHDUONG'], 190, 'Chân váy midi xòe, cạp chun co giãn.'),
  p('KB-D1-P5', [1, 2], 'QUANTHUN', 55, 'Quần thun ống suông cạp dây rút', ALL, 100, 'Quần thun ống suông, cạp có dây rút.'),
  p('KB-D1-P5', [3, 4], 'SHORT', 56, 'Quần short thể thao hai lớp cạp chun', ['DEN', 'TRANG', 'XANHDUONG', 'DO'], 90, 'Quần short thể thao hai lớp, cạp chun.'),
  p('KB-D1-T2', [1, 2], 'QUANDAI', 57, 'Quần kaki ống rộng xếp ly', ['BE', 'XANHDUONG', 'XANHLA', 'DO'], 170, 'Quần kaki ống rộng, xếp ly trước.'),
  p('KB-D1-T2', [3, 4], 'SHORT', 58, 'Quần short đũi cạp chun dáng suông', ['DEN', 'BE', 'TRANG', 'XANHLA'], 110, 'Quần short đũi cạp chun, dáng suông thoáng.'),
  p('KB-D2-P2', [1, 2], 'SHORT', 59, 'Quần short tây xếp ly lưng cao', ['DEN', 'BE'], 130, 'Quần short tây lưng cao, xếp ly trước.'),
  p('KB-D2-P2', [3, 4], 'QUANDAI', 60, 'Quần jogger túi hộp bo gấu', ['DEN', 'BE', 'XANHDUONG', 'XANHLA'], 180, 'Quần jogger túi hộp, bo gấu, cạp chun.'),
  p('KB-D2-T1', [1, 2], 'QUANTHUN', 61, 'Quần legging thể thao cạp cao co giãn', ALL, 90, 'Quần legging cạp cao co giãn, hợp tập luyện.'),
  p('KB-D2-T1', [3, 4], 'VAY', 62, 'Chân váy bút chì xẻ tà công sở', ['DEN', 'BE', 'TRANG', 'DO'], 180, 'Chân váy bút chì xẻ tà sau, mặc công sở.'),
  // Khu Giày dép
  p('KC-D1-T2', [1, 2], 'DEP', 63, 'Dép quai ngang đế êm chống trượt', ['DEN', 'BE', 'VANG', 'DO'], 90, 'Dép quai ngang, đế êm có rãnh chống trượt.'),
  p('KC-D1-T2', [3, 4], 'DEP', 64, 'Dép sục clog đế dày thoáng khí', ['DEN', 'BE', 'TRANG', 'XANHDUONG'], 100, 'Dép sục clog đế dày, thân có lỗ thoáng khí.'),
];

/** Đợt 2: 18 kệ mới cho liền số, mỗi kệ 1 sản phẩm đủ 7 màu. */
const full = (rack: string, category: string, model: number, name: string, price: number, description: string): ShelfProduct =>
  p(rack, [1, 2, 3, 4], category, model, name, ALL, price, description);

export const EVEN_RACK_PRODUCTS: ShelfProduct[] = [
  // Khu Áo
  full('KA-D1-T2', 'AOTHUN', 65, 'Áo thun cổ tim tay ngắn', 90, 'Áo thun cổ tim, tay ngắn, mặc hằng ngày.'),
  full('KA-D1-P1', 'SOMI', 66, 'Áo sơ mi trơn dài tay công sở', 150, 'Áo sơ mi trơn dài tay, cổ bẻ, mặc đi làm.'),
  full('KA-D1-P4', 'DAM', 67, 'Đầm suông cổ polo', 160, 'Đầm dáng suông, cổ polo cài nút.'),
  full('KA-D2-T1', 'KHOAC', 68, 'Áo blazer một cúc form rộng', 180, 'Áo blazer một cúc, form rộng, mặc đi làm và đi chơi.'),
  full('KA-D2-T2', 'SOMI', 69, 'Áo sơ mi tay phồng cổ nơ', 150, 'Áo sơ mi tay phồng, cổ thắt nơ.'),
  full('KA-D2-P1', 'AOTHUN', 70, 'Áo thun dài tay cổ tròn trơn', 110, 'Áo thun trơn dài tay, cổ tròn.'),
  full('KA-D2-P3', 'KHOAC', 71, 'Áo khoác bomber dù khóa kéo', 180, 'Áo khoác bomber vải dù, khóa kéo, bo tay và bo gấu.'),
  full('KA-D3-T2', 'DAM', 72, 'Đầm body gân tay dài', 150, 'Đầm body vải gân, tay dài, ôm dáng.'),
  full('KA-D3-T3', 'KHOAC', 73, 'Áo khoác phao mỏng cổ đứng', 200, 'Áo khoác phao mỏng nhẹ, cổ đứng, khóa kéo.'),
  full('KA-D3-P1', 'AOTHUN', 74, 'Áo thun raglan phối màu tay', 110, 'Áo thun raglan, tay phối màu khác thân áo.'),
  full('KA-D3-P2', 'SOMI', 75, 'Áo sơ mi croptop dáng ngắn', 130, 'Áo sơ mi croptop dáng ngắn, hợp quần và váy lưng cao.'),
  full('KA-D3-P3', 'DAM', 76, 'Đầm babydoll tay ngắn', 160, 'Đầm babydoll dáng xòe, tay ngắn.'),
  // Khu Quần
  full('KB-D1-T1', 'QUANDAI', 77, 'Quần baggy cạp cao trơn màu', 160, 'Quần baggy cạp cao, trơn màu, dễ phối áo.'),
  full('KB-D1-T3', 'VAY', 78, 'Chân váy tennis xếp ly', 140, 'Chân váy tennis ngắn, xếp ly đều.'),
  full('KB-D2-T2', 'SHORT', 79, 'Quần short kaki túi hộp', 130, 'Quần short kaki, hai túi hộp bên hông.'),
  full('KB-D2-T3', 'QUANDAI', 80, 'Quần ống loe lưng cao', 170, 'Quần dài ống loe, lưng cao.'),
  full('KB-D2-P1', 'VAY', 81, 'Chân váy xếp tầng dáng dài', 170, 'Chân váy dài nhiều tầng, cạp chun.'),
  full('KB-D2-P3', 'SHORT', 82, 'Quần short giả váy lưng cao', 120, 'Quần short giả váy, lưng cao, dễ vận động.'),
];
