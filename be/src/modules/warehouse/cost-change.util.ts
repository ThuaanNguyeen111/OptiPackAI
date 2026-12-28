/** Một mã có giá nhập khác lần trước. */
export interface CostChange {
  sku: string;
  previousVnd: number;
  unitCostVnd: number;
}

const LISTED = 5;
const vnd = (n: number): string => n.toLocaleString('vi-VN');

/** "tăng 12,5%" / "giảm 10%"; chênh dưới 0,1% thì chỉ nói tăng hay giảm. */
export function changeRate(change: Pick<CostChange, 'previousVnd' | 'unitCostVnd'>): string {
  const rate = Math.round((Math.abs(change.unitCostVnd - change.previousVnd) / change.previousVnd) * 1000) / 10;
  return `${change.unitCostVnd > change.previousVnd ? 'tăng' : 'giảm'}${rate > 0 ? ` ${rate.toLocaleString('vi-VN')}%` : ''}`;
}

/** Tiêu đề và nội dung thông báo gộp mọi mã đổi giá của một lần nhập. `where`: "Phiếu PN-…" hoặc "Ô KA-…". */
export function costChangeNotice(where: string, changes: readonly CostChange[]): { title: string; message: string } {
  const lines = changes.slice(0, LISTED).map((c) => `${c.sku}: ${vnd(c.previousVnd)} → ${vnd(c.unitCostVnd)} đ (${changeRate(c)})`);
  const more = changes.length - lines.length;
  return {
    title: `${where}: ${String(changes.length)} mã đổi giá nhập`,
    message: `${lines.join('. ')}.${more > 0 ? ` Còn ${String(more)} mã khác, mở phiếu để xem đủ.` : ''}`,
  };
}
