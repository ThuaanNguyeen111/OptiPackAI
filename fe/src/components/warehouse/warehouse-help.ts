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
}

export function warehouseHelp(vi: boolean): Record<WarehouseHelpKey, HelpContent> {
  return vi ? VI : EN
}
