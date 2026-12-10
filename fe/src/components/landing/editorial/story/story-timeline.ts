import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { ITEMS, project, type P3 } from '../iso'
import {
  BIKE,
  DOOR,
  doorQuad,
  DRIVE,
  findItem,
  flapPoints,
  LANE,
  ON_BIKE,
  ON_STEP,
  PICK_ORDER,
  shelfPosition,
  SHOTS,
  SLIDE_OUT,
  tapePoints,
  type Flap,
  type Shot,
} from './world'

gsap.registerPlugin(ScrollTrigger)

const NIGHT = '#152d35'
const INDOORS = '#1f434e'
const BEFORE_DAWN = '#376872'
const DAWN = '#b4d6c9'
const DAY = '#d4ecdd'
const PAPER = '#f8faf9'

/**
 * Mốc của từng chương trên trục thời gian. `start`: chỗ nhảy tới khi bấm thanh chương.
 * `still`: khung hình đứng yên cho người tắt chuyển động.
 */
export const CHAPTER_TIMES = [
  { start: 0, still: 0 },
  { start: 2, still: 2.05 },
  { start: 4.5, still: 4.7 },
  { start: 6.3, still: 7.7 },
  { start: 10.1, still: 12.2 },
  { start: 13, still: 14.6 },
  { start: 15.2, still: 16.1 },
  { start: 19.5, still: 20.2 },
  { start: 22, still: 22.3 }, // tờ nhãn trắng, nền của phần Tính năng
]
/** Lúc thanh chương "Tới nơi" vừa đầy: thùng đã tới cửa, trước khi chuyển sang tờ nhãn. */
export const ARRIVED_AT = 20.7
/** Đoạn sau 22 là lúc phần Tính năng trượt lên trên tờ nhãn (xem .ed-on-label). */
export const STORY_LENGTH = 24

export function chapterAt(time: number): number {
  return CHAPTER_TIMES.findLastIndex((chapter) => time >= chapter.start - 0.35 || chapter.start === 0)
}

/** Dời một vật theo toạ độ kho (mm) thay vì toạ độ màn hình. */
const move = (by: P3): { x: number; y: number } => project(by)
const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

export function createStory(
  section: HTMLElement,
  stage: HTMLElement,
  reduceMotion: boolean,
  onChapter: (index: number) => void,
): () => void {
  const $ = (selector: string): Element[] => gsap.utils.toArray<Element>(selector, stage)
  const camera = stage.querySelector('.s-camera')!
  const scene = stage.querySelector('.st-scene')!

  /* Phần không phải dời/mờ đơn thuần: máy quay và các mặt phải tính lại toạ độ. */
  const cam: Shot = { ...SHOTS.carton }
  const pose = { left: 143, back: 143, right: 200, front: 200, tape: 0, door: 0 }
  const flaps = (['left', 'back', 'right', 'front'] as Flap[]).map((side) => ({
    side,
    nodes: $(`.s-flap-${side}`),
  }))
  const tape = stage.querySelector('.s-tape')!
  const door: { node: Element; quad: [number, number, number, number] }[] = [
    { node: stage.querySelector('.s-door')!, quad: [0, 1, 14, DOOR.height] },
    { node: stage.querySelector('.s-door-panel-top')!, quad: [0.16, 0.84, 260, 430] },
    { node: stage.querySelector('.s-door-panel-bottom')!, quad: [0.16, 0.84, 54, 210] },
    { node: stage.querySelector('.s-door-knob')!, quad: [0.88, 0.94, 222, 250] },
  ]

  // Đọc kích thước sân khấu trong draw() (mỗi khung hình) ép trình duyệt tính lại layout cả cảnh SVG:
  // chỉ đo lúc mở trang và khi ScrollTrigger refresh (nó tự refresh khi đổi cỡ cửa sổ).
  let w = 0
  let h = 0
  const measure = (): void => {
    w = stage.clientWidth
    h = stage.clientHeight
  }
  measure()

  // Ghi lại thuộc tính không đổi vẫn làm trình duyệt vẽ lại cả SVG, nên bỏ qua khi giá trị như cũ.
  const written = new WeakMap<Element, string>()
  const write = (node: Element, name: string, value: string): void => {
    if (written.get(node) === value) return
    written.set(node, value)
    node.setAttribute(name, value)
  }

  function draw(): void {
    const wide = w >= 1024
    const scale = wide
      ? Math.min((w * 0.56) / cam.w, (h * 0.82) / cam.h)
      : Math.min((w * 0.94) / cam.w, (h * 0.5) / cam.h)
    const cx = w * (wide ? 0.71 : 0.5)
    const cy = h * (wide ? 0.48 : 0.31)
    write(camera, 'transform', `translate(${cx} ${cy}) scale(${scale}) translate(${-cam.x} ${-cam.y})`)
    for (const { side, nodes } of flaps) {
      const points = flapPoints(side, pose[side])
      nodes.forEach((node) => write(node, 'points', points))
    }
    write(tape, 'points', tapePoints(pose.tape))
    for (const { node, quad } of door) write(node, 'points', doorQuad(pose.door, ...quad))
  }

  /* ——— Trạng thái lúc mở trang ——— */
  // autoAlpha ẩn hẳn cảnh chưa tới, trình duyệt khỏi phải vẽ.
  gsap.set($('.s-rack, .s-phone, .s-bike, .s-street, .s-house, .s-station, .s-floor'), { autoAlpha: 0 })
  gsap.set($('.s-slip-a, .s-slip-b, .s-board'), { opacity: 0 })
  gsap.set($('.s-page-b'), { x: 134 })
  gsap.set($('.s-slip-a'), move([-640, -90, 0]))
  gsap.set($('.s-slip-b'), move([-640, 90, 0]))
  gsap.set($('.st-chapter:not([data-chapter="0"])'), { opacity: 0, y: 24 })
  gsap.set($('.st-chapter:not([data-chapter="0"]) .st-action'), { autoAlpha: 0 })

  const tl = gsap.timeline({
    paused: true,
    defaults: { duration: 0.5, ease: 'power2.inOut' },
    onUpdate: draw,
  })

  const look = (shot: Shot, at: number, duration: number, ease = 'power2.inOut'): void => {
    tl.to(cam, { ...shot, duration, ease }, at)
  }
  const say = (chapter: number, from: number, until: number): void => {
    const text = $(`.st-chapter[data-chapter="${chapter}"]`)
    const actions = $(`.st-chapter[data-chapter="${chapter}"] .st-action`)
    if (chapter > 0) {
      tl.to(text, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, from)
      if (actions.length) tl.to(actions, { autoAlpha: 1, duration: 0.35 }, from)
    }
    tl.to(text, { opacity: 0, y: -24, duration: 0.3, ease: 'power2.in' }, until)
    if (actions.length) tl.to(actions, { autoAlpha: 0, duration: 0.3 }, until)
  }
  const sky = (color: string, text: string, at: number, duration: number): void => {
    tl.to(stage, { backgroundColor: color, duration, ease: 'none' }, at)
    tl.to($('.st-chapters'), { color: text, duration, ease: 'none' }, at)
  }
  /** Kéo sợi dây tới hoành độ x của bản đồ. Dây dài 1000 đơn vị vì GSAP làm tròn px. */
  const pullTwine = (x: number, at: number, duration: number, ease = 'power1.inOut'): void => {
    const done = (x - LANE.from) / (LANE.to - LANE.from)
    tl.to($('.s-twine-lane'), { strokeDashoffset: LANE.tail - 1000 * done, duration, ease }, at)
  }

  /* ——— Mở đầu: tua ngược về lúc chưa có đơn ——— */
  say(0, 0, 0.35)
  tl.set($('.st-hit'), { display: 'none' }, 0.2)
  ;[...ITEMS].reverse().forEach((item, i) => {
    tl.to($(`.s-item-${item.id}`), { ...move([0, 0, 620]), opacity: 0, duration: 0.6, ease: 'power2.in' }, 0.35 + i * 0.07)
  })
  sky(NIGHT, '#ffffff', 0.6, 0.7)
  look(SHOTS.phone, 0.75, 1.2)
  tl.to($('.s-phone'), { autoAlpha: 1, duration: 0.2 }, 1.1)
  tl.to($('.s-steam'), { strokeDashoffset: -1000, duration: 2.2, ease: 'none', stagger: 0.25 }, 1.4)

  /* ——— 1. Đặt một đơn, rồi đặt thêm ——— */
  say(1, 1.65, 3.5)
  const order = (id: 'a' | 'b', at: number): void => {
    tl.to($(`.s-press-${id}`), { scale: 0.92, transformOrigin: '50% 50%', duration: 0.1 }, at)
    tl.to($(`.s-done-${id}`), { opacity: 1, duration: 0.03 }, at + 0.1)
    tl.to($(`.s-slip-${id}`), { opacity: 1, duration: 0.2 }, at + 0.2)
    tl.to($(`.s-twine-${id}`), { strokeDashoffset: 0, duration: 1.1 }, at + 0.25)
  }
  order('a', 2.25)
  tl.to($('.s-page-a'), { x: -134, duration: 0.25 }, 2.65)
  tl.to($('.s-page-b'), { x: 0, duration: 0.25 }, 2.65)
  order('b', 3)

  /* ——— 2. Hai phiếu nhập thành một ——— */
  look(SHOTS.merge, 3.2, 1.1)
  tl.to($('.s-slip-a'), { ...move([-200, -90, 0]), duration: 0.6, ease: 'power1.in' }, 3.3)
  tl.to($('.s-slip-b'), { ...move([-200, 90, 0]), duration: 0.6, ease: 'power1.in' }, 3.3)
  tl.to($('.s-slip-a, .s-slip-b'), { x: 0, y: 0, duration: 0.6, ease: 'power3.out' }, 3.9)
  tl.to($('.s-board'), { opacity: 1, duration: 0.25 }, 4.35)
  // Rút phần dây đã đi qua để không cắt ngang chữ.
  tl.to($('.s-twine-a, .s-twine-b'), { strokeDashoffset: -620, duration: 0.5 }, 4.1)
  say(2, 4.1, 5.2)

  /* ——— 3. Lấy từng món khỏi kệ ——— */
  sky(INDOORS, '#ffffff', 5.3, 0.6)
  tl.to($('.s-rack, .s-floor'), { autoAlpha: 1, duration: 0.3 }, 4.7)
  look(SHOTS.rack, 5.2, 1.1)
  tl.to($('.s-clipboard'), { ...move([560, 230, 0]), duration: 1.1 }, 5.2)
  tl.to($('.s-phone, .s-twine-a, .s-twine-b'), { autoAlpha: 0, duration: 0.3 }, 6)
  pullTwine(-700, 5.2, 1.2)
  say(3, 5.95, 9.2)
  PICK_ORDER.forEach((id, i) => {
    const item = findItem(id)
    const out = sub(add(shelfPosition(item), [0, SLIDE_OUT, 0]), item.at)
    const at = 6.4 + i * 0.42
    const moving = $(`.s-item-${id}`)
    const scan = $(`.s-scan-${id}`)
    tl.to($(`.s-stock-${id}`), { ...move([0, SLIDE_OUT, 0]), duration: 0.3 }, at)
    // Món trên kệ và món bay về thùng là hai bản vẽ trùng khít: đổi bản đúng lúc ra khỏi kệ.
    tl.set(moving, { ...move(out), opacity: 1 }, at + 0.3)
    tl.set($(`.s-stock-${id}`), { opacity: 0 }, at + 0.3)
    tl.set(scan, { opacity: 1 }, at + 0.3)
    tl.to(scan, { ...move([item.size[0] - 26, 0, 0]), duration: 0.2, ease: 'none' }, at + 0.3)
    tl.set(scan, { opacity: 0 }, at + 0.5)
    tl.to($(`.s-tick-${id}`), { strokeDashoffset: 0, duration: 0.15 }, at + 0.42)
    const hover: P3 = [0, 0, 250 + ITEMS.indexOf(item) * 62]
    tl.to(moving, { ...move(hover), duration: 0.6, ease: 'power2.in' }, at + 0.52)
  })

  /* ——— 4. Hạ từng món vào đúng chỗ ——— */
  look(SHOTS.exploded, 9.2, 0.9)
  pullTwine(-40, 9.1, 0.9)
  tl.to($('.s-rack, .s-clipboard'), { autoAlpha: 0, duration: 0.4 }, 9.5)
  tl.to($('.s-station'), { autoAlpha: 1, duration: 0.3 }, 9.2)
  tl.to($('.s-carton-shadow'), { opacity: 0, duration: 0.3 }, 9.2)
  say(4, 9.8, 12.4)
  ITEMS.forEach((item, i) => {
    const landing = 10.65 + i * 0.28
    tl.to($(`.s-item-${item.id}`), { x: 0, y: 0, duration: 0.45, ease: 'power3.in' }, landing - 0.45)
    // Thùng nhún nhẹ khi món chạm đáy.
    tl.to($('.s-carton > .s-bob'), { y: 3, duration: 0.05, ease: 'power2.out' }, landing)
    tl.to($('.s-carton > .s-bob'), { y: 0, duration: 0.12, ease: 'power2.inOut' }, landing + 0.05)
  })
  look(SHOTS.carton, 11.1, 1.2)
  pullTwine(250, 11.1, 0.9)

  /* ——— 5. Gập nắp, dán băng keo, dán nhãn ——— */
  say(5, 12.7, 14.8)
  tl.set($('.s-flaps-open'), { opacity: 0 }, 12.6)
  tl.to($('.s-walls'), { opacity: 1, duration: 0.3 }, 12.5)
  tl.set($('.s-flaps-closing'), { opacity: 1 }, 12.6)
  tl.to(pose, { left: 0, right: 0, duration: 0.5 }, 12.85)
  tl.to(pose, { back: 0, front: 0, duration: 0.5 }, 13.2)
  // Nắp đã đóng kín: các món bị che hết nhưng vẫn tốn GPU vẽ lại mỗi khung (gần nửa thời gian khung), nên ẩn hẳn.
  tl.set($(ITEMS.map((item) => `.s-item-${item.id}`).join(',')), { visibility: 'hidden' }, 13.7)
  tl.to(pose, { tape: 2, duration: 0.5 }, 13.75)
  tl.fromTo(
    $('.s-label'),
    { opacity: 0, ...move([0, 90, 30]) },
    { opacity: 1, x: 0, y: 0, duration: 0.3, ease: 'power3.in', immediateRender: false },
    14.2,
  )

  tl.to($('.s-weight-ok'), { opacity: 1, duration: 0.1 }, 14.45)

  /* ——— 6. Buộc lên baga xe máy, trời sáng dần ——— */
  sky(NIGHT, '#ffffff', 14.7, 0.4)
  look(SHOTS.loading, 14.7, 0.8)
  tl.to($('.s-bike, .s-street'), { autoAlpha: 1, duration: 0.35 }, 14.8)
  tl.to($('.s-station, .s-floor'), { autoAlpha: 0, duration: 0.3 }, 14.8)
  tl.to($('.s-carton-shadow'), { opacity: 1, duration: 0.3 }, 14.8)
  tl.to($('.s-carton-shadow'), { opacity: 0, duration: 0.3 }, 15.4)
  say(6, 15, 16.5)
  const carton = $('.s-carton')
  tl.to(carton, { ...move([0, 0, 170]), duration: 0.3, ease: 'power2.out' }, 15.4)
  tl.to(carton, { ...move(add(ON_BIKE, [0, 0, 92])), duration: 0.4 }, 15.65)
  tl.to(carton, { ...move(ON_BIKE), duration: 0.2, ease: 'power2.in' }, 16.05)

  const driving = { duration: 2.1, ease: 'power2.inOut' }
  tl.to($('.s-bike'), { ...move([DRIVE, 0, 0]), ...driving }, 16.4)
  tl.to(carton, { ...move(add(ON_BIKE, [DRIVE, 0, 0])), ...driving }, 16.4)
  tl.to($('.s-wheel'), { rotation: (DRIVE / BIKE.wheel) * (180 / Math.PI), svgOrigin: '0 0', ...driving }, 16.4)
  tl.to($('.s-bob'), { y: -3, duration: 0.09, ease: 'sine.inOut', repeat: 19, yoyo: true }, 16.6)
  look(SHOTS.arriving, 16.4, driving.duration)
  tl.to($('.s-night'), { opacity: 0, duration: 0.8, ease: 'none' }, 17)
  tl.to($('.s-twine-lane'), { opacity: 0, duration: 0.2 }, 14.8)
  tl.to($('.s-twine-lane'), { opacity: 1, duration: 0.2 }, 16.7)
  pullTwine(LANE.to, 16.1, 1.9)
  sky(BEFORE_DAWN, '#ffffff', 16.6, 0.6)
  sky(DAWN, NIGHT, 17.2, 0.4)
  sky(DAY, NIGHT, 17.6, 0.7)
  tl.to($('.s-twine-lane'), { opacity: 0, duration: 0.3 }, 18.3)
  tl.to($('.s-house'), { autoAlpha: 1, duration: 0.3 }, 16.8)

  /* ——— 7. Tới cửa nhà ——— */
  look(SHOTS.home, 18.5, 0.8)
  tl.to(carton, { ...move(add(ON_BIKE, [DRIVE, 0, 130])), duration: 0.25, ease: 'power2.out' }, 18.5)
  tl.to($('.s-bike'), { ...move([DRIVE + 1900, 0, 0]), duration: 0.9, ease: 'power2.in' }, 18.6)
  tl.to($('.s-bike'), { autoAlpha: 0, duration: 0.2 }, 19.3)
  tl.set($('.s-carton-shadow'), move(ON_STEP), 18.9)
  tl.to($('.s-carton-shadow'), { opacity: 1, duration: 0.25, ease: 'power2.in' }, 19.45)
  tl.to(carton, { ...move(add(ON_STEP, [0, 0, 120])), duration: 0.45 }, 19)
  tl.to(carton, { ...move(ON_STEP), duration: 0.25, ease: 'power2.in' }, 19.45)
  say(7, 19.1, 20.7)
  tl.to(pose, { door: 105, duration: 0.6 }, 19.6)
  tl.to($('.s-spill'), { opacity: 0.75, duration: 0.5 }, 19.7)

  /* ——— Lao vào tờ nhãn: nhãn phủ kín màn hình và thành nền của phần Tính năng ——— */
  look(SHOTS.label, 20.7, 1.4, 'expo.inOut')
  tl.to($('.s-label-print'), { opacity: 0, duration: 0.5 }, 21)
  tl.to($('.st-chapters'), { autoAlpha: 0, duration: 0.3 }, 20.8)
  tl.set($('.s-street, .s-house'), { autoAlpha: 0 }, 21.75)
  tl.set(stage, { backgroundColor: PAPER }, 22.1)
  tl.set($('.s-camera'), { opacity: 0 }, 22.2)
  tl.set({}, {}, STORY_LENGTH)

  /* ——— Thanh chương đầy dần theo từng chặng ——— */
  $('.st-fill').forEach((bar, i) => {
    const from = CHAPTER_TIMES[i + 1]!.start - 0.35
    const until = i === 6 ? ARRIVED_AT : CHAPTER_TIMES[i + 2]!.start - 0.35
    tl.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: until - from, ease: 'none' }, from)
  })

  /* ——— Gắn với thanh cuộn ——— */
  let current = -1
  const trigger = ScrollTrigger.create({
    trigger: section,
    start: () => `top ${parseFloat(getComputedStyle(stage).top)}px`,
    end: 'bottom bottom',
    ...(reduceMotion ? {} : { animation: tl, scrub: 0.7 }),
    onUpdate: (self) => follow(self.progress),
    onRefresh: (self) => {
      follow(self.progress)
      measure()
      draw()
    },
  })

  function follow(progress: number): void {
    const index = chapterAt(progress * STORY_LENGTH)
    if (index === current) return
    current = index
    onChapter(index)
    // Tắt chuyển động: không có máy quay bay, chỉ đổi khung hình theo chương.
    if (reduceMotion) {
      tl.time(CHAPTER_TIMES[index]!.still)
      gsap.fromTo(scene, { opacity: 0 }, { opacity: 1, duration: 0.25 })
    }
  }

  follow(trigger.progress)
  draw()
  return () => trigger.kill()
}
