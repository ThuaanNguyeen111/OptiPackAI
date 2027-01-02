import type { HelpContent } from '../ui/HelpTip'

type WarehouseHelpKey =
  | 'unitCost'
  | 'counted'
  | 'binFill'
  | 'keepExtra'
  | 'slipLine'
  | 'receiptTotal'
  | 'receivedAt'
  | 'lotCode'
  | 'afterReceive'
  | 'previousCost'
  | 'lotCost'
  | 'binCost'
  | 'leftOverReceived'
  | 'lotSource'
  | 'followsSourceLot'
  | 'binStatus'
  | 'binFit'
  | 'binWaiting'
  | 'binSuggest'
  | 'binQuantity'
  | 'binOver'
  | 'binPlan'
  | 'binStorage'
  | 'binSpace'

/*
 * Lời giải thích ở các màn nhập kho. Mỗi mục: số này là gì, tính thế nào, một ví dụ bằng số, tối đa 3 câu.
 * Số trong ví dụ là số bịa cho dễ hiểu, không lấy giá thật: Nhân viên kho không được xem giá của lần nhập trước.
 */
const VI: Record<WarehouseHelpKey, HelpContent> = {
  unitCost: {
    title: 'Giá nhập 1 cái',
    text: 'Số tiền trả nhà cung cấp cho một cái, lấy ở cột đơn giá trên phiếu. Hệ thống dùng giá này để tính tiền lời.',
    example: 'Ví dụ: 10 cái hết 900.000 đ thì nhập 90.000 đ.',
  },
  counted: {
    title: 'Số đếm',
    text: 'Số cái thực nhận vào ô này. AI điền sẵn theo phiếu, bạn đếm lại và sửa nếu khác.',
    example: 'Ví dụ: phiếu ghi 50 cái, đếm được 48 thì nhập 48.',
  },
  binFill: {
    title: 'Số hàng trong ô',
    text: 'Đọc theo thứ tự: đang có → sau khi nhập / sức chứa của ô. Phần không vừa ô sẽ vào Khu lưu trữ.',
    example: 'Ví dụ: 11 → 20/20 là ô đang có 11 cái, nhập xong đủ 20 cái là đầy.',
  },
  keepExtra: {
    title: 'Giữ phần dư trong ô',
    text: 'Ô đầy thì phần dư vào Khu lưu trữ. Tích chọn thì ô giữ thêm tối đa 30% sức chứa.',
    example: 'Ví dụ: ô chứa 20 cái sẽ giữ tới 26 cái, còn lại vào Khu lưu trữ.',
  },
  slipLine: {
    title: 'Dòng trên phiếu',
    text: 'Chọn dòng của nhà cung cấp ứng với mã này. Hệ thống so số đếm với số ghi ở dòng đó.',
    example: 'Ví dụ: dòng 2 ghi 50 cái mà đếm được 48 thì báo thiếu 2.',
  },
  receiptTotal: {
    title: 'Tổng tiền hàng',
    text: 'Lấy số đếm nhân giá nhập 1 cái của từng dòng rồi cộng lại. Dòng chưa có giá thì chưa được cộng.',
    example: 'Ví dụ: 10 × 90.000 đ + 5 × 100.000 đ = 1.400.000 đ.',
  },
  receivedAt: {
    title: 'Ngày nhập',
    text: 'Ngày hàng thật sự về kho, để trống thì lấy lúc lưu. Khi lấy hàng, lô nhập trước được lấy trước.',
    example: 'Ví dụ: lô ngày 05/12 được lấy trước lô ngày 10/12.',
  },
  lotCode: {
    title: 'Mã lô',
    text: 'Tên chung của hàng về cùng một lần, dùng để tìm lại hàng và giá nhập. Để trống thì hệ thống tự đặt.',
    example: 'Ví dụ: 50 áo về ngày 10/12 cùng mang mã LO-2026-12-A.',
  },
  afterReceive: {
    title: 'Tồn sau nhập',
    text: 'Số đang có của mã này cộng số vừa nhập. Số sau dấu / là sức chứa của ô.',
    example: 'Ví dụ: đang có 11, nhập thêm 5, ô chứa 20 thì hiện 16 / 20.',
  },
  previousCost: {
    title: 'Giá lần trước',
    text: 'Giá nhập 1 cái ở lần nhập gần nhất của mã này, tính theo ngày nhập. Không lấy giá ước tính, phiếu đã hủy và hàng khách trả.',
    example: 'Ví dụ: ngày 10/12 nhập giá 40.000 đ thì lần này số bên trái là 40.000 đ.',
  },
  lotCost: {
    title: 'Giá nhập 1 cái',
    text: 'Số tiền trả nhà cung cấp cho một cái của lô này. Có chữ (ước tính) là lô cũ chưa có giá thật, tạm tính bằng một nửa giá bán.',
    example: 'Ví dụ: giá bán 180.000 đ thì giá ước tính là 90.000 đ.',
  },
  binCost: {
    title: 'Giá nhập trong ô',
    text: 'Giá nhập 1 cái của hàng đang nằm trong ô. Nhập nhiều lần khác giá thì hiện giá thấp nhất và cao nhất; bấm vào để xem từng mức.',
    example: 'Ví dụ: còn 12 cái giá 40.000 đ và 35 cái giá 42.000 đ thì hiện 40.000 – 42.000 đ.',
  },
  leftOverReceived: {
    title: 'Còn / nhập',
    text: 'Số trước là số cái còn trong ô, số sau là số cái lúc lô vào ô. Lấy hàng hoặc chuyển ô thì số còn giảm.',
    example: 'Ví dụ: 12/50 là vào ô 50 cái, nay còn 12 cái.',
  },
  lotSource: {
    title: 'Nguồn',
    text: 'Hàng của lô đến từ đâu. Chuyển ô là hàng dời từ ô khác, Hàng hoàn là hàng khách trả, Nhập lúc gán ô là số nhập khi gán mã vào ô, Tồn đầu kỳ là hàng có trước khi quản lý theo lô.',
    example: 'Ví dụ: dời 5 cái sang ô mới thì ô mới có lô 5 cái ghi Chuyển ô.',
  },
  followsSourceLot: {
    title: 'Đổi theo lô gốc',
    text: 'Lô này lấy giá từ một lô khác. Sửa giá lô kia thì lô này tự đổi theo.',
    example: 'Ví dụ: lô gốc sửa từ 90.000 đ thành 95.000 đ thì lô này cũng thành 95.000 đ.',
  },
  binStatus: {
    title: 'Tình trạng ô',
    text: 'Ô trống là ô chưa có hàng và chưa gán cho mã nào. Phần tô cao tới đâu thì ô có hàng tới đó, ô đầy được tô kín.',
    example: 'Ví dụ: ô chứa tối đa 20, đang có 10 thì được tô một nửa.',
  },
  binFit: {
    title: 'Ô hợp',
    text: 'Ô trống dành cho đúng loại hàng, hoặc ô của đúng mã này còn chỗ. Ô khác vẫn bấm được để xem lý do không dùng được.',
    example: 'Ví dụ: đang gán Áo thun thì ô trống dành cho Đầm không phải ô hợp.',
  },
  binWaiting: {
    title: 'Đã gán, chưa có hàng',
    text: 'Ô đã dành cho một mã nhưng chưa nhập hàng, hoặc đã bán hết. Nên để dành cho mã đó, vì ô chỉ chứa được một mã.',
    example: 'Ví dụ: ô đã gán cho áo A. Gán thêm áo B rồi nhập áo A trước thì áo B không nhập vào ô này được.',
  },
  binSuggest: {
    title: 'Ô gợi ý',
    text: 'Tối đa 3 ô hợp nên dùng trước, ưu tiên ô nằm cạnh cùng sản phẩm, cùng màu để dễ tìm khi lấy hàng. Bạn vẫn chọn được ô khác.',
    example: 'Ví dụ: size M màu vàng được gợi ý ô cạnh size S màu vàng.',
  },
  binQuantity: {
    title: 'Số lượng trên sức chứa',
    text: 'Số đứng trước là sản phẩm đang có, số đứng sau là mức ô chứa được.',
    example: 'Ví dụ: 15/20 là ô đang có 15 sản phẩm, chứa tối đa 20.',
  },
  binOver: {
    title: 'Vượt sức chứa',
    text: 'Hàng mềm như quần áo, túi Tote, túi Hobo được xếp vượt tối đa 30%. Giày dép và nhóm phụ kiện, gồm cả túi xách, không được vượt.',
    example: 'Ví dụ: ô chứa 20 áo thun được xếp tới 26.',
  },
  binPlan: {
    title: 'Size, màu dự kiến',
    text: 'Size và màu Admin định sẵn cho ô khi tạo kệ. Đây là gợi ý để xếp cho gọn, bạn vẫn để size hoặc màu khác được.',
    example: 'Ví dụ: ô dự kiến cho Đen, M vẫn nhận Trắng, L cùng loại.',
  },
  binStorage: {
    title: 'Khu lưu trữ',
    text: 'Nơi để phần hàng chưa xếp lên kệ. Khu này chứa mọi mã, mỗi mã tối đa 500 sản phẩm.',
    example: 'Ví dụ: nhập 120 áo, ô trên kệ chứa 20 thì 100 áo còn lại nằm ở đây.',
  },
  binSpace: {
    title: 'Thêm ô, thêm kệ hay mở lối',
    text: 'Thêm ô vào tầng còn chỗ là nhanh nhất, mỗi tầng nên đủ 8 ô. Khi các tầng đã đủ thì dựng kệ mới, mỗi bên tối đa 5 kệ, sau đó mới mở lối đi mới.',
    example: 'Ví dụ: tầng đang có 3 ô thì thêm 5 ô trước khi dựng kệ.',
  },
}

const EN: Record<WarehouseHelpKey, HelpContent> = {
  unitCost: {
    title: 'Unit cost',
    text: 'What you pay the supplier for one item, from the unit price column on the slip. It is used to work out profit.',
    example: 'Example: 10 items cost 900.000 đ, so enter 90.000 đ.',
  },
  counted: {
    title: 'Counted',
    text: 'Items actually received into this bin. AI fills it from the slip; recount and correct it if it differs.',
    example: 'Example: the slip says 50 and you count 48, so enter 48.',
  },
  binFill: {
    title: 'Items in the bin',
    text: 'Read it as: now → after receiving / bin capacity. Whatever does not fit goes to storage.',
    example: 'Example: 11 → 20/20 means 11 now and full at 20 after receiving.',
  },
  keepExtra: {
    title: 'Keep the extra in the bin',
    text: 'When the bin is full, the extra goes to storage. Tick this to let the bin hold up to 30% more.',
    example: 'Example: a bin for 20 keeps up to 26, the rest goes to storage.',
  },
  slipLine: {
    title: 'Slip line',
    text: 'Pick the supplier line for this SKU. Your count is compared with the quantity on that line.',
    example: 'Example: line 2 says 50 and you count 48, so 2 are reported missing.',
  },
  receiptTotal: {
    title: 'Total cost',
    text: 'Count times unit cost of each line, added up. Lines without a price are left out.',
    example: 'Example: 10 × 90.000 đ + 5 × 100.000 đ = 1.400.000 đ.',
  },
  receivedAt: {
    title: 'Received at',
    text: 'The day the goods really arrived; blank means now. Older lots are picked first.',
    example: 'Example: the 5 Dec lot is picked before the 10 Dec lot.',
  },
  lotCode: {
    title: 'Lot code',
    text: 'One name for goods that arrived together, used to find them and their cost later. Leave blank to have one generated.',
    example: 'Example: 50 shirts that arrived on 10 Dec share LO-2026-12-A.',
  },
  afterReceive: {
    title: 'After receiving',
    text: 'Current stock of this SKU plus what you are adding. The number after / is the bin capacity.',
    example: 'Example: 11 now, adding 5, capacity 20 shows 16 / 20.',
  },
  previousCost: {
    title: 'Last price',
    text: 'Unit cost at the latest receipt of this SKU, by received date. Estimates, cancelled receipts and customer returns are ignored.',
    example: 'Example: received at 40.000 đ on 10 Dec, so the left number is 40.000 đ.',
  },
  lotCost: {
    title: 'Unit cost',
    text: 'What was paid to the supplier for one item of this lot. (estimated) marks an old lot without a real price, taken as half the selling price.',
    example: 'Example: selling price 180.000 đ gives an estimate of 90.000 đ.',
  },
  binCost: {
    title: 'Costs in the bin',
    text: 'Unit cost of the items now in the bin. With several prices it shows the lowest and highest; press it to see each one.',
    example: 'Example: 12 left at 40.000 đ and 35 at 42.000 đ shows 40.000 – 42.000 đ.',
  },
  leftOverReceived: {
    title: 'Left / in',
    text: 'First the items still in the bin, then the items when the lot came in. Picking or moving lowers the first number.',
    example: 'Example: 12/50 means 50 came in and 12 are left.',
  },
  lotSource: {
    title: 'Source',
    text: 'Where the lot came from. Transfer is moved from another bin, Return came back from a customer, Added on bin assignment was entered when the SKU got its bin, Opening lot existed before lots were tracked.',
    example: 'Example: moving 5 items creates a 5-item Transfer lot in the new bin.',
  },
  followsSourceLot: {
    title: 'Changed with the source lot',
    text: 'This lot takes its price from another lot. Editing that lot updates this one.',
    example: 'Example: the source goes from 90.000 đ to 95.000 đ, so this lot does too.',
  },
  binStatus: {
    title: 'Bin status',
    text: 'An empty bin holds no items and is not assigned to any SKU. The fill rises with the stock, and a full bin is filled completely.',
    example: 'Example: a bin that takes 20 and holds 10 is half filled.',
  },
  binFit: {
    title: 'Matching bin',
    text: 'An empty bin reserved for this product type, or a bin that already holds this SKU and has room. Other bins can still be clicked to see why they cannot be used.',
    example: 'Example: when assigning T-shirts, an empty bin reserved for dresses is not a match.',
  },
  binWaiting: {
    title: 'Assigned, no stock',
    text: 'The bin is reserved for a SKU that has not arrived yet or has sold out. Keep it for that SKU, because a bin holds only one.',
    example: 'Example: a bin is assigned to shirt A. Assign shirt B too, receive shirt A first, and shirt B can no longer go in.',
  },
  binSuggest: {
    title: 'Suggested bins',
    text: 'Up to 3 matching bins to use first, closest to the same product and color so picking stays easy. You can choose any other bin.',
    example: 'Example: yellow size M is suggested next to yellow size S.',
  },
  binQuantity: {
    title: 'Stock / capacity',
    text: 'The first number is what the bin holds now, the second is how many it can take.',
    example: 'Example: 15/20 means 15 items in a bin that takes 20.',
  },
  binOver: {
    title: 'Over capacity',
    text: 'Soft goods such as clothing, tote bags and hobo bags may exceed capacity by up to 30%. Footwear and accessories, including handbags, may not.',
    example: 'Example: a bin for 20 T-shirts can take up to 26.',
  },
  binPlan: {
    title: 'Planned size and color',
    text: 'The size and color an admin set for the bin when the rack was created. It is a guide for tidy shelves, not a rule.',
    example: 'Example: a bin planned for Black, M still takes White, L of the same type.',
  },
  binStorage: {
    title: 'Storage area',
    text: 'Where stock waits before it goes onto the racks. It takes every SKU, up to 500 items each.',
    example: 'Example: receive 120 shirts, 20 fit the rack bin and the other 100 stay here.',
  },
  binSpace: {
    title: 'Add bins, a rack or an aisle',
    text: 'Adding bins to a tier with room is fastest, and each tier should reach 8 bins. Once tiers are complete, add a rack, up to 5 per side, and only then open a new aisle.',
    example: 'Example: a tier with 3 bins gets 5 more before a new rack is built.',
  },
}

export function warehouseHelp(vi: boolean): Record<WarehouseHelpKey, HelpContent> {
  return vi ? VI : EN
}
