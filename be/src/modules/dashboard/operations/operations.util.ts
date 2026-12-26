import { average, vnDayKey } from '../utils/dashboard-metrics.util';

/**
 * 26/12/2026 — Phép tính của `GET /dashboard/operations` (Tổng quan và trang Báo cáo). Hàm thuần, không đụng DB.
 * Quy tắc Thuận chốt 26/12/2026:
 * - Thùng tái sử dụng tính ĐỦ GIÁ: lúc thu hồi đã cộng lại giá thùng ("Bao bì thu hồi"), lần dùng sau phải trừ lại.
 * - Thời gian lấy hàng: từ lúc bấm "Bắt đầu lấy hàng" tới lần quét cuối.
 */

const MINUTE_MS = 60_000;

/** Làm tròn từng số mà tổng vẫn đúng bằng tổng đã làm tròn: phần dư dồn vào số có phần lẻ lớn nhất. */
export function roundKeepingTotal(values: readonly number[]): number[] {
  const out = values.map(Math.floor);
  let left = Math.round(values.reduce((sum, v) => sum + v, 0)) - out.reduce((sum, v) => sum + v, 0);
  const order = values.map((v, i) => ({ i, part: v - Math.floor(v) })).sort((a, b) => b.part - a.part || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left -= 1;
  }
  return out;
}

// ------------------------------------------------------------ thời gian hoàn thành đơn

export interface OrderTimes {
  placedAt: Date | null;
  packedAt: Date | null;
  /** Lúc tạo vận đơn, chưa phải lúc hãng tới lấy (cùng mốc với `avgDeliveryHours`). */
  shippedAt: Date | null;
  deliveredAt: Date | null;
}

export interface Completion {
  /** Số đơn đủ cả 4 mốc, có thể ít hơn số đơn đã giao. */
  orders: number;
  /** Phút, trung bình. Ba chặng cùng một tập đơn nên cộng lại bằng thời gian từ đặt tới giao. */
  placedToPacked: number;
  packedToShipped: number;
  shippedToDelivered: number;
}

/** Đơn thiếu mốc hoặc mốc sau đứng trước mốc trước (dữ liệu sai) thì bỏ khỏi cả ba chặng. */
export function completionOf(orders: readonly OrderTimes[]): Completion | null {
  const stages = orders.flatMap((o) => {
    if (!o.placedAt || !o.packedAt || !o.shippedAt || !o.deliveredAt) return [];
    const legs = [
      (o.packedAt.getTime() - o.placedAt.getTime()) / MINUTE_MS,
      (o.shippedAt.getTime() - o.packedAt.getTime()) / MINUTE_MS,
      (o.deliveredAt.getTime() - o.shippedAt.getTime()) / MINUTE_MS,
    ] as const;
    return legs.some((v) => v < 0) ? [] : [legs];
  });
  if (stages.length === 0) return null;
  const mean = (k: 0 | 1 | 2): number => average(stages.map((s) => s[k])) ?? 0;
  return { orders: stages.length, placedToPacked: mean(0), packedToShipped: mean(1), shippedToDelivered: mean(2) };
}

// ------------------------------------------------------------ vật liệu

export type MaterialKind = 'box' | 'mailer' | 'cushioning' | 'bag';

/** Kiện còn hiệu lực của kế hoạch đã đóng xong. */
export interface PackedParcel {
  planId: string;
  parcelNo: number;
  box: { code: string; name: string; kind: 'box' | 'mailer'; priceVnd: number };
  materials: { code: string | null; name: string; costVnd: number }[];
  materialsCostVnd: number;
  /** Rỗng với kiện niêm phong trước 26/12/2026: túi vẫn đếm số lượng, không có tiền. */
  zipBags: { code: string; name: string; costVnd: number }[];
}

export interface MaterialMovement {
  code: string;
  planId: string;
  parcelNo: number | null;
  reused: boolean;
  units: number;
  savedVnd: number;
}

export interface MaterialUsage {
  code: string;
  name: string;
  kind: MaterialKind;
  /** = fresh + reused. */
  used: number;
  fresh: number;
  reused: number;
  /** null: chỉ có túi zip của các kiện chưa ghi giá túi, không nằm trong tiền bao bì. */
  costVnd: number | null;
  savedVnd: number;
}

/** Dòng gom phần tiền vật tư không gắn được với một mã (kế hoạch cũ). */
export const UNKNOWN_MATERIAL = { code: '', name: 'Vật tư chưa rõ mã' } as const;

/**
 * Tiền lấy từ kiện (đúng công thức của `packagingCostVnd`), số lượng lấy từ sổ vật liệu. Cộng `costVnd` mọi loại
 * bằng đúng `packagingCostVnd`. Kế hoạch cũ không có dòng sổ thì vẫn có tiền, chỉ thiếu số lượng.
 */
export function materialsOf(
  parcels: readonly PackedParcel[],
  movements: readonly MaterialMovement[],
  catalog: ReadonlyMap<string, { name: string; kind: MaterialKind }>,
): MaterialUsage[] {
  const rows = new Map<string, MaterialUsage & { cost: number }>();
  const rowOf = (code: string, fallback: { name: string; kind: MaterialKind }): MaterialUsage & { cost: number } => {
    const found = rows.get(code);
    if (found) return found;
    const known = catalog.get(code) ?? fallback;
    const row = { code, name: known.name, kind: known.kind, used: 0, fresh: 0, reused: 0, costVnd: 0, savedVnd: 0, cost: 0 };
    rows.set(code, row);
    return row;
  };
  const live = new Set<string>();
  const pricedBags = new Set<string>();
  for (const p of parcels) {
    live.add(`${p.planId}:${String(p.parcelNo)}`);
    rowOf(p.box.code, p.box).cost += p.box.priceVnd;
    let named = 0;
    let last: { cost: number } | null = null;
    for (const m of p.materials) {
      if (!m.code) continue;
      last = rowOf(m.code, { name: m.name, kind: 'cushioning' });
      last.cost += m.costVnd;
      named += m.costVnd;
    }
    const rest = p.materialsCostVnd - named;
    if (last && Math.abs(rest) <= 0.5) last.cost += rest; // phần làm tròn của kiện
    else if (Math.abs(rest) >= 0.5) rowOf(UNKNOWN_MATERIAL.code, { name: UNKNOWN_MATERIAL.name, kind: 'cushioning' }).cost += rest;
    for (const bag of p.zipBags) {
      rowOf(bag.code, { name: bag.name, kind: 'bag' }).cost += bag.costVnd;
      pricedBags.add(bag.code);
    }
  }
  for (const m of movements) {
    // Kiện đã tháo (đơn hủy) thì vật liệu được thu hồi, không tính là đã dùng.
    if (m.parcelNo !== null && !live.has(`${m.planId}:${String(m.parcelNo)}`)) continue;
    const row = rowOf(m.code, { name: m.code, kind: 'cushioning' });
    row[m.reused ? 'reused' : 'fresh'] += m.units;
    row.used += m.units;
    row.savedVnd += m.savedVnd;
  }
  const list = [...rows.values()];
  const costs = roundKeepingTotal(list.map((r) => r.cost));
  return list
    .map((r, i): MaterialUsage => ({
      code: r.code, name: r.name, kind: r.kind, used: r.used, fresh: r.fresh, reused: r.reused,
      costVnd: r.kind === 'bag' && !pricedBags.has(r.code) ? null : (costs[i] ?? 0), savedVnd: Math.round(r.savedVnd),
    }))
    .sort((a, b) => b.used - a.used || (b.costVnd ?? 0) - (a.costVnd ?? 0) || a.code.localeCompare(b.code));
}

// ------------------------------------------------------------ năng suất kho

/** Một dòng sổ kho `pick` (delta âm) hoặc `pick_cancel`. */
export interface PickMovement {
  groupId: string;
  type: 'pick' | 'pick_cancel';
  /** null = hệ thống tự làm hoặc không rõ người. */
  actorId: string | null;
  units: number;
  at: Date;
}

export interface PickStart {
  groupId: string;
  restarted: boolean;
  at: Date;
}

export interface PackedPlan {
  packingStartedAt: Date | null;
  packedAt: Date;
  packedBy: string | null;
  parcels: { sealedBy: string | null; sealedAt: Date | null }[];
}

export interface StaffRow {
  /** '' = phần không rõ người. */
  id: string;
  units: number;
  pickGroups: number;
  /** Phút, trung bình mỗi nhóm. Nhóm nhiều người lấy thì tính cho người quét lần cuối. */
  pickMinutes: number | null;
  pickDays: number;
  parcels: number;
  packGroups: number;
  packMinutes: number | null;
  packDays: number;
}

const groupBy = <T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(key(row));
    if (list) list.push(row);
    else out.set(key(row), [row]);
  }
  return out;
};

const latest = (times: readonly Date[]): Date | null => times.reduce<Date | null>((best, t) => (!best || t > best ? t : best), null);

/** Dòng lấy hàng của lượt còn hiệu lực: sau lần hủy lượt gần nhất. Xếp theo giờ. */
export function livePicks(movements: readonly PickMovement[]): PickMovement[] {
  const canceledAt = latest(movements.filter((m) => m.type === 'pick_cancel').map((m) => m.at));
  return movements
    .filter((m) => m.type === 'pick' && (!canceledAt || m.at > canceledAt))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Phút lấy hàng của một nhóm; null khi không có giờ bắt đầu và chỉ quét một lần. */
export function pickMinutesOf(picks: readonly PickMovement[], starts: readonly PickStart[]): number | null {
  const first = picks[0];
  const last = picks[picks.length - 1];
  if (!first || !last) return null;
  const before = starts.filter((s) => s.at <= last.at);
  const restarted = before.filter((s) => s.restarted);
  const start = latest((restarted.length > 0 ? restarted : before).map((s) => s.at));
  if (start) return (last.at.getTime() - start.getTime()) / MINUTE_MS;
  return picks.length > 1 ? (last.at.getTime() - first.at.getTime()) / MINUTE_MS : null;
}

export function staffOf(
  movements: readonly PickMovement[],
  starts: readonly PickStart[],
  plans: readonly PackedPlan[],
): { staff: StaffRow[]; pickMinutes: number | null; packMinutes: number | null } {
  interface Tally { units: number; pickGroups: number; pickTimes: number[]; pickDays: Set<string>; parcels: number; packGroups: number; packTimes: number[]; packDays: Set<string> }
  const people = new Map<string, Tally>();
  const person = (id: string | null): Tally => {
    const key = id ?? '';
    const found = people.get(key);
    if (found) return found;
    const row: Tally = { units: 0, pickGroups: 0, pickTimes: [], pickDays: new Set(), parcels: 0, packGroups: 0, packTimes: [], packDays: new Set() };
    people.set(key, row);
    return row;
  };

  const startsOf = groupBy(starts, (s) => s.groupId);
  const pickTimes: number[] = [];
  for (const [groupId, rows] of groupBy(movements, (m) => m.groupId)) {
    const picks = livePicks(rows);
    for (const p of picks) {
      const who = person(p.actorId);
      who.units += p.units;
      who.pickDays.add(vnDayKey(p.at));
    }
    for (const id of new Set(picks.map((p) => p.actorId))) person(id).pickGroups += 1;
    const minutes = pickMinutesOf(picks, startsOf.get(groupId) ?? []);
    if (minutes === null) continue;
    pickTimes.push(minutes);
    person(picks[picks.length - 1]?.actorId ?? null).pickTimes.push(minutes);
  }

  const packTimes: number[] = [];
  for (const plan of plans) {
    const sealed = plan.parcels.map((p) => ({ by: p.sealedBy ?? plan.packedBy, at: p.sealedAt ?? plan.packedAt }));
    for (const s of sealed) {
      const who = person(s.by);
      who.parcels += 1;
      who.packDays.add(vnDayKey(s.at));
    }
    for (const id of new Set(sealed.map((s) => s.by))) person(id).packGroups += 1;
    if (!plan.packingStartedAt) continue;
    const minutes = (plan.packedAt.getTime() - plan.packingStartedAt.getTime()) / MINUTE_MS;
    packTimes.push(minutes);
    const last = sealed.reduce<(typeof sealed)[number] | null>((best, s) => (!best || s.at >= best.at ? s : best), null);
    person(last ? last.by : plan.packedBy).packTimes.push(minutes);
  }

  const staff = [...people].map(([id, t]): StaffRow => ({
    id,
    units: t.units,
    pickGroups: t.pickGroups,
    pickMinutes: average(t.pickTimes),
    pickDays: t.pickDays.size,
    parcels: t.parcels,
    packGroups: t.packGroups,
    packMinutes: average(t.packTimes),
    packDays: t.packDays.size,
  }));
  // Phần không rõ người luôn đứng cuối.
  staff.sort((a, b) => Number(a.id === '') - Number(b.id === '') || b.units + b.parcels - (a.units + a.parcels) || a.id.localeCompare(b.id));
  return { staff, pickMinutes: average(pickTimes), packMinutes: average(packTimes) };
}

// ------------------------------------------------------------ kế hoạch, tiền bao bì theo ngày

/** Mỗi kế hoạch chỉ vào một ô: từ chối đứng trước chỉnh tay. Ba ô cộng lại bằng `plans`. */
export function planOutcomes(plans: readonly { rejected: boolean; adjusted: boolean }[]): { plans: number; followed: number; adjusted: number; rejected: number } {
  const rejected = plans.filter((p) => p.rejected).length;
  const adjusted = plans.filter((p) => !p.rejected && p.adjusted).length;
  return { plans: plans.length, followed: plans.length - rejected - adjusted, adjusted, rejected };
}

/** Tiền bao bì và số đơn theo ngày đóng xong, đủ mọi ngày. Cộng các ngày bằng đúng `packagingCostVnd`. */
export function trendOf(days: readonly string[], packed: readonly { at: Date; costVnd: number; orders: number }[]): { date: string; costVnd: number; orders: number }[] {
  const byDay = groupBy(packed, (p) => vnDayKey(p.at));
  const rows = days.map((date) => {
    const list = byDay.get(date) ?? [];
    return { date, cost: list.reduce((sum, p) => sum + p.costVnd, 0), orders: list.reduce((sum, p) => sum + p.orders, 0) };
  });
  const costs = roundKeepingTotal(rows.map((r) => r.cost));
  return rows.map(({ date, orders }, i) => ({ date, costVnd: costs[i] ?? 0, orders }));
}
