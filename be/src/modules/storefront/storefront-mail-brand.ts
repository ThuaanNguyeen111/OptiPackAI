/**
 * 11/12/2026 — khung email theo nhận diện từng website (dùng cho email hỏa tốc thiếu hàng).
 * Lấy đúng màu, chữ và cách trình bày đang dùng trên website:
 *  - AURELLE (storefront/app/globals.css): chữ "AURELLE" kiểu Marcellus, giãn chữ .12em, mực #222, vạch nhấn
 *    #b58b65 (như icon.svg), nền giấy #fbfaf8, nút đen chữ hoa nhỏ giãn chữ, chân trang nâu đen #262522.
 *  - Chợ Phiên (chophien/app/globals.css): con dấu đỏ #c42a32 viền kép, chữ hoa đậm kiểu Barlow Condensed,
 *    nền giấy cuống sổ #f7f3e8, liên trắng #fffdf6, mực #1d1b24, chữ phụ #47445a, nút đen bo 4px chữ hoa.
 * Email không nạp được web font nên ghi font của website trước, rồi font dự phòng giống dáng.
 */
export interface MailBrand {
  code: string;
  name: string;
  paper: string;
  card: string;
  line: string;
  ink: string;
  muted: string;
  accent: string;
  noticeBg: string;
  noticeInk: string;
  bodyFont: string;
  header: string;
  button: (href: string, label: string) => string;
  footer: string;
}

function escape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const AURELLE: MailBrand = {
  code: 'aurelle',
  name: 'AURELLE',
  paper: '#fbfaf8',
  card: '#ffffff',
  line: '#e7e5e1',
  ink: '#222222',
  muted: '#777777',
  accent: '#b58b65',
  noticeBg: '#fbefe6',
  noticeInk: '#6b3a20',
  bodyFont: 'Arial, Helvetica, sans-serif',
  header: `<p style="margin:0;font-family:Marcellus,Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:4px;color:#222222">AURELLE</p>
<div style="width:48px;height:2px;margin:10px auto 0;background:#b58b65;line-height:2px;font-size:0">&nbsp;</div>`,
  button: (href, label) =>
    `<a href="${escape(href)}" style="display:inline-block;padding:14px 25px;background:#222222;border:1px solid #222222;color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase">${escape(label)}</a>`,
  footer: `<td style="padding:22px 24px;background:#262522;color:#bbbbbb;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6">
<span style="font-family:Marcellus,Georgia,serif;font-size:16px;letter-spacing:3px;color:#ffffff">AURELLE</span><br>
Bạn nhận email này vì đã đặt hàng tại AURELLE. Cần hỗ trợ, bạn chỉ cần trả lời email này.</td>`,
};

const CHOPHIEN: MailBrand = {
  code: 'chophien',
  name: 'Chợ Phiên',
  paper: '#f7f3e8',
  card: '#fffdf6',
  line: '#ddd5c2',
  ink: '#1d1b24',
  muted: '#47445a',
  accent: '#c42a32',
  noticeBg: '#fae3e5',
  noticeInk: '#9e1f27',
  bodyFont: "Archivo, Arial, Helvetica, sans-serif",
  header: `<span style="display:inline-block;padding:4px 12px;border:3px double #c42a32;border-radius:4px;color:#c42a32;font-family:'Barlow Condensed','Arial Narrow',Arial,sans-serif;font-weight:800;font-size:26px;line-height:1;letter-spacing:.5px;text-transform:uppercase;transform:rotate(-3deg)">CHỢ PHIÊN</span>`,
  button: (href, label) =>
    `<a href="${escape(href)}" style="display:inline-block;padding:12px 20px;background:#1d1b24;border:2px solid #1d1b24;border-radius:4px;color:#fffdf6;text-decoration:none;font-family:'Barlow Condensed','Arial Narrow',Arial,sans-serif;font-weight:700;font-size:17px;line-height:1;letter-spacing:.5px;text-transform:uppercase">${escape(label)}</a>`,
  footer: `<td style="padding:20px 24px;border-top:1px dashed #b3a98f;color:#47445a;font-family:Archivo,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6">
<span style="color:#c42a32;font-family:'Barlow Condensed','Arial Narrow',Arial,sans-serif;font-weight:800;font-size:15px;text-transform:uppercase">Chợ Phiên</span><br>
Bạn nhận email này vì đã đặt hàng tại Chợ Phiên. Cần hỗ trợ, bạn chỉ cần trả lời email này.</td>`,
};

const BRANDS: Record<string, MailBrand> = { aurelle: AURELLE, chophien: CHOPHIEN };

/** Nhận diện theo mã shop; shop chưa khai báo dùng khung AURELLE nhưng ghi đúng tên shop. */
export function mailBrandFor(storeCode: string, storeName?: string): MailBrand {
  const brand = BRANDS[storeCode.trim().toLowerCase()];
  if (brand) return brand;
  const trimmed = storeName?.trim() ?? '';
  const name = trimmed.length > 0 ? trimmed : storeCode.toUpperCase();
  return {
    ...AURELLE,
    code: storeCode,
    name,
    header: `<p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:4px;color:#222222">${escape(name)}</p>`,
    footer: AURELLE.footer.replace(/AURELLE/g, escape(name)),
  };
}

/** Bọc nội dung (đã escape) vào khung email của shop. `preheader` hiện ở dòng xem trước trong hộp thư. */
export function renderBrandedMail(brand: MailBrand, input: { preheader: string; bodyHtml: string }): string {
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${brand.paper}">
<div style="display:none;max-height:0;overflow:hidden;color:${brand.paper}">${escape(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${brand.paper}">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 22px">${brand.header}</td></tr>
<tr><td style="padding:28px 24px;background:${brand.card};border:1px solid ${brand.line};color:${brand.ink};font-family:${brand.bodyFont};font-size:15px;line-height:1.6">${input.bodyHtml}</td></tr>
<tr>${brand.footer}</tr>
</table>
</td></tr></table>
</body></html>`;
}

export { escape as escapeMailText };
