// AOFP-532 — Developer Console của Chợ Phiên do sàn giả lập phục vụ (chophien.optipack.io.vn/developer);
// đọc biến lúc chạy để một image dùng được cho máy dev (:4001) lẫn prod.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const target = process.env.DEVELOPER_CONSOLE_URL?.trim() || 'http://localhost:4001/developer';
  return Response.redirect(target, 302);
}
