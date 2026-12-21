import { useMemo, useState } from 'react';
import { RotateCcwSquare, RotateCwSquare } from 'lucide-react';
import type { ArrangementAlternative } from '../../types/packing-plan';
import { Button } from '../ui/Button';
import {
  faces,
  layerHeights,
  paintOrder,
  pointsAttr,
  project,
  rotateBlock,
  rotatedSize,
  type Block,
  type Point,
} from './iso-stack';

type Placement = ArrangementAlternative['placements'][number];
type Shown = Block & { step: number; sku: string; tone: 'current' | 'below' | 'bad' };

const FACE_CLASS: Record<Shown['tone'], { top: string; side: string; edge: string; text: string }> =
  {
    current: {
      top: 'fill-primary-soft',
      side: 'fill-primary',
      edge: 'stroke-primary',
      text: 'fill-ink',
    },
    below: {
      top: 'fill-surface',
      side: 'fill-line-strong',
      edge: 'stroke-line-strong',
      text: 'fill-ink-subtle',
    },
    bad: {
      top: 'fill-danger-soft',
      side: 'fill-danger',
      edge: 'stroke-danger',
      text: 'fill-danger',
    },
  };

const VIEW_NAMES = ['trước-phải', 'sau-phải', 'sau-trái', 'trước-trái'];

/**
 * AOFP-699 — sơ đồ khối 3D của một cách xếp: lòng thùng dạng khung, mỗi món một khối đánh số bước.
 * Chọn "xếp tới tầng N": tầng N đậm màu và đánh số, tầng dưới nhạt làm nền, tầng trên ẩn. Mở sẵn cả thùng. Xoay 90° để nhìn đủ 4 phía.
 */
export function IsoStackView({ row }: { row: ArrangementAlternative }) {
  const inner = row.box?.innerMm;
  const blocks = useMemo<(Block & { step: number; sku: string })[]>(
    () =>
      row.placements.map((p: Placement) => ({
        key: p.itemKey,
        x: p.x,
        y: p.y,
        z: p.z,
        dx: p.dx,
        dy: p.dy,
        dz: p.dz,
        step: p.step,
        sku: p.sku,
      })),
    [row.placements],
  );
  const layers = useMemo(() => layerHeights(blocks), [blocks]);
  const [picked, setPicked] = useState<number | null>(null);
  const [quarter, setQuarter] = useState(0);
  if (!inner || blocks.length === 0) return null;

  // Mặc định cả thùng (tầng trên cùng); món sai luôn tô đỏ nên vẫn thấy ngay.
  const layer = picked ?? layers.length - 1;
  const top = layers[layer] ?? 0;
  const bad = new Set(row.failedItemKeys);
  const size = rotatedSize(inner.lengthMm, inner.widthMm, quarter);
  const shown: Shown[] = paintOrder(
    blocks
      .filter((b) => Math.round(b.z) <= top)
      .map((b) => ({
        ...rotateBlock(b, inner.lengthMm, inner.widthMm, quarter),
        tone: bad.has(b.key)
          ? ('bad' as const)
          : Math.round(b.z) === top
            ? ('current' as const)
            : ('below' as const),
      })),
  );

  // Khung hình ôm cả lòng thùng lẫn món lòi ra ngoài (cách xếp sai).
  const H = inner.heightMm;
  const corners: Point[] = [
    ...[0, size.length].flatMap((x) =>
      [0, size.width].flatMap((y) => [project(x, y, 0), project(x, y, H)]),
    ),
    ...shown.flatMap((b) => [...faces(b).top, ...faces(b).right, ...faces(b).front]),
  ];
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const pad = Math.max(size.length, size.width) * 0.06;
  const viewBox = [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) - Math.min(...xs) + pad * 2,
    Math.max(...ys) - Math.min(...ys) + pad * 2,
  ];
  const label = Math.max(Math.min(size.length, size.width) * 0.075, 9);
  const stroke = Math.max(size.length, size.width) * 0.004;

  const [L, W] = [size.length, size.width];
  const P = (x: number, y: number, z: number): string => project(x, y, z).join(',');

  return (
    <figure className="overflow-hidden rounded-lg border border-line bg-surface-sunken">
      <div className="relative">
        <svg
          viewBox={viewBox.join(' ')}
          className="block h-72 w-full"
          role="img"
          aria-label={`Sơ đồ khối ${row.box?.code ?? ''}, xếp tới tầng ${String(layer + 1)}/${String(layers.length)}, nhìn từ ${VIEW_NAMES[((quarter % 4) + 4) % 4] ?? ''}`}
        >
          {/* Đáy và hai vách sau của lòng thùng */}
          <polygon
            points={`${P(0, 0, 0)} ${P(L, 0, 0)} ${P(L, W, 0)} ${P(0, W, 0)}`}
            className="fill-surface stroke-line-strong"
            strokeWidth={stroke}
          />
          <polygon
            points={`${P(0, 0, 0)} ${P(L, 0, 0)} ${P(L, 0, H)} ${P(0, 0, H)}`}
            className="fill-surface-alt stroke-line"
            strokeWidth={stroke}
          />
          <polygon
            points={`${P(0, 0, 0)} ${P(0, W, 0)} ${P(0, W, H)} ${P(0, 0, H)}`}
            className="fill-surface-alt stroke-line"
            strokeWidth={stroke}
          />
          {shown.map((b) => {
            const f = faces(b);
            const c = FACE_CLASS[b.tone];
            const [cx, cy] = project(b.x + b.dx / 2, b.y + b.dy / 2, b.z + b.dz);
            const fits = b.tone !== 'below' && Math.min(b.dx, b.dy) > label * 1.1;
            return (
              <g
                key={b.key}
                strokeWidth={stroke * (b.tone === 'bad' ? 2 : 1)}
                strokeLinejoin="round"
              >
                <title>{`B${String(b.step)} ${b.sku}`}</title>
                <polygon
                  points={pointsAttr(f.front)}
                  className={`${c.side} ${c.edge}`}
                  fillOpacity={b.tone === 'below' ? 0.35 : 0.22}
                />
                <polygon
                  points={pointsAttr(f.right)}
                  className={`${c.side} ${c.edge}`}
                  fillOpacity={b.tone === 'below' ? 0.5 : 0.34}
                />
                <polygon points={pointsAttr(f.top)} className={`${c.top} ${c.edge}`} />
                {fits ? (
                  <text
                    x={cx}
                    y={cy}
                    dominantBaseline="central"
                    textAnchor="middle"
                    fontSize={label}
                    className={`font-semibold ${c.text}`}
                  >
                    {b.step}
                  </text>
                ) : null}
              </g>
            );
          })}
          {/* Mép trước của thùng vẽ sau cùng, nét đứt: thấy giới hạn lòng thùng mà không che hàng */}
          <polyline
            points={`${P(L, 0, 0)} ${P(L, 0, H)} ${P(L, W, H)} ${P(0, W, H)} ${P(0, W, 0)} ${P(L, W, 0)} ${P(L, 0, 0)}`}
            className="fill-none stroke-ink-subtle"
            strokeWidth={stroke}
            strokeDasharray={`${String(stroke * 4)} ${String(stroke * 3)}`}
          />
          <line
            x1={project(L, W, 0)[0]}
            y1={project(L, W, 0)[1]}
            x2={project(L, W, H)[0]}
            y2={project(L, W, H)[1]}
            className="stroke-ink-subtle"
            strokeWidth={stroke}
            strokeDasharray={`${String(stroke * 4)} ${String(stroke * 3)}`}
          />
        </svg>
        <div className="absolute top-2 right-2 flex gap-1">
          <Button
            variant="secondary"
            size="sm"
            iconOnly
            aria-label="Xoay trái 90°"
            title="Xoay trái 90°"
            onClick={() => setQuarter((q) => q - 1)}
          >
            <RotateCcwSquare />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            iconOnly
            aria-label="Xoay phải 90°"
            title="Xoay phải 90°"
            onClick={() => setQuarter((q) => q + 1)}
          >
            <RotateCwSquare />
          </Button>
        </div>
      </div>
      <figcaption className="space-y-1.5 border-t border-line bg-surface px-3 py-2">
        <p className="text-xs text-ink-muted">
          {row.box?.code} · nhìn từ {VIEW_NAMES[((quarter % 4) + 4) % 4]}{' '}
          {layers.length > 1 ? ` · xếp tới tầng ${String(layer + 1)}/${String(layers.length)}` : ''}
        </p>
        {layers.length > 1 && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Xếp tới tầng">
            {layers.map((_, n) => (
              <Button
                key={n}
                size="sm"
                variant={n === layer ? 'primary' : 'ghost'}
                aria-pressed={n === layer}
                aria-label={`Tầng ${String(n + 1)}`}
                onClick={() => setPicked(n)}
                className="h-7 min-w-7 px-1.5 text-xs tabular-nums"
              >
                {n + 1}
              </Button>
            ))}
          </div>
        )}
      </figcaption>
    </figure>
  );
}
