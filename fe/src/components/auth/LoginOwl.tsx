import type { ReactNode } from 'react'

export type LoginOwlMood =
  | 'idle'
  | 'greet'
  | 'watch'
  | 'shy'
  | 'error'
  | 'ok'
  | 'welcome'

type LoginOwlBubbleProps = {
  message: string
  mood: LoginOwlMood
}

export function LoginOwlBubble({ message, mood }: LoginOwlBubbleProps): ReactNode {
  return (
    <div
      id="login-owl-status"
      className={`login-owl-bubble is-${mood}`}
      role="status"
      aria-live="polite"
    >
      <p className="login-owl-bubble-text">{message}</p>
      <span className="login-owl-bubble-tail" aria-hidden />
    </div>
  )
}

type LoginOwlProps = {
  mood: LoginOwlMood
}

/** Cánh vẽ quanh gốc toạ độ; vị trí nghỉ và lúc che mắt đặt ở login-scene.css. */
function Wing({ side }: { side: 'left' | 'right' }): ReactNode {
  return (
    <g className={`login-owl-wing is-${side}`}>
      <ellipse rx="6" ry="10" fill="#0f2228" />
      <path d="M-2.5 2 V7 M0 3 V8.5 M2.5 2 V7" stroke="#3d6069" strokeWidth="1.1" strokeLinecap="round" fill="none" />
    </g>
  )
}

/** Cú nhỏ phía trên ô email — biểu cảm theo mood validate. */
export function LoginOwl({ mood }: LoginOwlProps): ReactNode {
  const eyesShut = mood === 'shy'
  const happy = mood === 'ok' || mood === 'greet' || mood === 'welcome'
  const [leftBrow, rightBrow] =
    mood === 'error'
      ? ['M22 20.5 L29 23', 'M42 20.5 L35 23']
      : happy
        ? ['M22 21.5 Q25.5 18.5 29 20.5', 'M42 21.5 Q38.5 18.5 35 20.5']
        : ['M22 21.5 Q25.5 19.5 29 21', 'M42 21.5 Q38.5 19.5 35 21']
  const look = mood === 'watch' ? { dx: 1.2, dy: 1.2 } : { dx: 0, dy: 0 }

  return (
    <div className={`login-owl is-${mood}`} aria-hidden>
      <svg className="login-owl-svg" viewBox="0 2 64 64" width="48" height="54">
        {/* thân, bụng */}
        <ellipse cx="32" cy="42" rx="22" ry="24" fill="#152d35" />
        <ellipse cx="32" cy="47" rx="14" ry="15" fill="#2a4a54" />
        <g fill="#d4ecdd" opacity="0.35">
          <circle cx="26" cy="50" r="2" />
          <circle cx="38" cy="50" r="2" />
          <circle cx="32" cy="54" r="2" />
        </g>
        {/* tai, đầu, mặt */}
        <path d="M16 18 L12 6 L24 14 Z M48 18 L52 6 L40 14 Z" fill="#152d35" />
        <circle cx="32" cy="26" r="18" fill="#152d35" />
        <ellipse cx="32" cy="28" rx="14" ry="12" fill="#d4ecdd" />
        {eyesShut ? null : (
          <path d={`${leftBrow} ${rightBrow}`} fill="none" stroke="#152d35" strokeWidth="1.6" strokeLinecap="round" />
        )}
        {eyesShut ? (
          <path d="M22 28 Q26 31 30 28 M34 28 Q38 31 42 28" fill="none" stroke="#152d35" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <>
            <circle cx="26" cy="28" r="4.5" fill="#fff" />
            <circle cx="38" cy="28" r="4.5" fill="#fff" />
            <circle cx={26 + look.dx} cy={28 + look.dy} r="2.2" fill="#152d35" />
            <circle cx={38 + look.dx} cy={28 + look.dy} r="2.2" fill="#152d35" />
          </>
        )}
        {/* mỏ */}
        <path d="M29 32 H35 L32 37 Z" fill="#e8a54b" stroke="#e8a54b" strokeWidth="1" strokeLinejoin="round" />
        {/* chân */}
        <path
          d="M22 64 Q24 60.5 26 64 Q28 60.5 30 64 M34 64 Q36 60.5 38 64 Q40 60.5 42 64"
          fill="none"
          stroke="#e8a54b"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* cánh vẽ sau cùng để che được mắt */}
        <Wing side="left" />
        <Wing side="right" />
      </svg>
    </div>
  )
}
