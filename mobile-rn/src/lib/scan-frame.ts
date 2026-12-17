type Bounds = { origin: { x: number; y: number }; size: { width: number; height: number } };

/**
 * Tâm mã có nằm trong khung ngắm không (trục dọc: nhãn các tầng kệ xếp chồng nhau). Kệ dán nhãn sát nhau,
 * camera đọc cả nhãn bên cạnh, mà lượt lấy đã ghi thì không hoàn tác được.
 * Máy không báo vị trí (bounds rỗng) hoặc chưa đo được khung → coi như trong khung, để vẫn quét được.
 */
export function insideFrame(bounds: Bounds | undefined, frame: { top: number; bottom: number } | null): boolean {
  if (!frame || !bounds || !(bounds.size.height > 0)) return true;
  const middle = bounds.origin.y + bounds.size.height / 2;
  return middle >= frame.top && middle <= frame.bottom;
}
