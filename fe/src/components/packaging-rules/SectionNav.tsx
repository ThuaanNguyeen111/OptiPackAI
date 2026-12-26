import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';

export type NavSection = { id: string; label: string; children?: { id: string; label: string }[] };

/** Vạch đọc: khối nào có mép trên đã qua vạch này (tính từ đỉnh vùng cuộn) thì là khối đang xem. */
const READ_LINE_PX = 96;

function scrollToId(id: string) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Mục lục trong trang cài đặt dài. Hẹp: thanh ngang dính đầu vùng cuộn; đủ rộng (container ≥ 70rem, đặt ở trang): cột dính bên phải,
 * kèm các mục con. Mục đang xem tính theo vị trí cuộn của <main> gần nhất; mục chưa dựng xong (đang tải) thì bỏ qua.
 */
export function SectionNav({
  sections,
  label,
  className,
}: {
  sections: NavSection[];
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const ids = sections.flatMap((s) => [s.id, ...(s.children ?? []).map((c) => c.id)]);
  const idKey = ids.join('|');
  const [active, setActive] = useState(ids[0] ?? '');

  useEffect(() => {
    const scroller = ref.current?.closest('main');
    if (!scroller) return;
    const list = idKey.split('|');
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = scroller.getBoundingClientRect().top + READ_LINE_PX;
      const present = list.filter((id) => document.getElementById(id));
      let current = present[0] ?? '';
      for (const id of present)
        if ((document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= line)
          current = id;
      // Chạm đáy: khối cuối thường thấp, mép trên không bao giờ lên tới vạch.
      if (
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4
      )
        current = present.at(-1) ?? current;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    // Mở trang kèm #khối (đường dẫn sâu): trình duyệt đã bỏ lỡ vì lúc đó trang chưa dựng.
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (list.includes(hash)) document.getElementById(hash)?.scrollIntoView({ block: 'start' });
    update();
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [idKey]);

  // Thanh ngang: mục đang xem luôn nằm trong tầm nhìn. Tự đặt scrollLeft, không gọi scrollIntoView kẻo kéo cả trang.
  useEffect(() => {
    const link = ref.current?.querySelector<HTMLElement>('ul > li > [aria-current]');
    const list = link?.closest('ul');
    if (link && list && list.scrollWidth > list.clientWidth)
      list.scrollTo({ left: link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2 });
  }, [active]);

  function go(event: React.MouseEvent, id: string) {
    event.preventDefault();
    window.history.replaceState(null, '', `#${id}`);
    scrollToId(id);
    setActive(id);
  }

  return (
    <nav
      ref={ref}
      aria-label={label}
      className={cn(
        // -top-6: <main> có py-6 và vị trí dính tính từ mép trong phần đệm, nên lùi lại cho thanh sát đỉnh
        'sticky -top-6 z-10 -mx-4 min-w-0 border-b border-line bg-surface-sunken px-4 sm:-mx-6 sm:px-6',
        '@min-[70rem]:top-0 @min-[70rem]:mx-0 @min-[70rem]:self-start @min-[70rem]:border-b-0 @min-[70rem]:bg-transparent @min-[70rem]:px-0',
        className,
      )}
    >
      <p className="hidden pb-2 text-xs font-semibold text-ink-subtle @min-[70rem]:block">
        {label}
      </p>
      <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none] @min-[70rem]:flex-col @min-[70rem]:gap-0 @min-[70rem]:overflow-visible @min-[70rem]:border-l @min-[70rem]:border-line">
        {sections.map((s) => {
          const here = active === s.id || (s.children ?? []).some((c) => c.id === active);
          return (
            <li key={s.id} className="shrink-0">
              <a
                href={`#${s.id}`}
                aria-current={here ? 'location' : undefined}
                onClick={(e) => go(e, s.id)}
                className={cn(
                  'block border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                  '@min-[70rem]:-ml-px @min-[70rem]:border-b-0 @min-[70rem]:border-l @min-[70rem]:py-1.5 @min-[70rem]:whitespace-normal',
                  here
                    ? 'border-primary font-semibold text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink',
                )}
              >
                {s.label}
              </a>
              {s.children ? (
                <ul className="hidden @min-[70rem]:block">
                  {s.children.map((c) => (
                    <li key={c.id}>
                      <a
                        href={`#${c.id}`}
                        aria-current={active === c.id ? 'location' : undefined}
                        onClick={(e) => go(e, c.id)}
                        className={cn(
                          '-ml-px block border-l py-1 pr-3 pl-6 text-xs transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                          active === c.id
                            ? 'border-primary font-semibold text-ink'
                            : 'border-transparent text-ink-muted hover:text-ink',
                        )}
                      >
                        {c.label}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
