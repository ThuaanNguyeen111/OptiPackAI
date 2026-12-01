import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchMyProfile } from '../../api/users.api'
import { useAuth } from '../../context/use-auth'
import { Avatar, AvatarFallback, AvatarImage } from '../ui/Avatar'

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase()
}

function isLikelyImageUrl(value: string | undefined): boolean {
  if (!value) return false
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function LandingUserAvatar({
  onNavigate,
  showName = false,
}: {
  onNavigate?: () => void
  showName?: boolean
}) {
  const { session, ready } = useAuth()
  // Hồ sơ gắn với phiên đã tải nó, nên đổi phiên thì không còn hiện tên cũ.
  const token = session?.accessToken
  const [loaded, setLoaded] = useState<{ token: string; name: string; avatar?: string } | null>(null)
  const current = loaded && loaded.token === token ? loaded : null
  const name = current?.name ?? ''
  const avatarUrl = current?.avatar

  useEffect(() => {
    if (!token) return
    let cancelled = false
    void fetchMyProfile()
      .then((profile) => {
        if (!cancelled) setLoaded({ token, name: profile.name, avatar: profile.avatar })
      })
      .catch(() => {
        if (!cancelled) setLoaded(null)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  if (!ready || !session) return null

  const initials = initialsFromName(name)
  const label = name || 'Hồ sơ'
  const photo = isLikelyImageUrl(avatarUrl) ? avatarUrl : undefined

  return (
    <Link
      to="/app/profile"
      className={showName ? 'landing-avatar-row' : 'landing-avatar-link'}
      title={label}
      aria-label={label}
      onClick={onNavigate}
    >
      <Avatar className="landing-avatar">
        {photo ? <AvatarImage src={photo} alt="" /> : null}
        <AvatarFallback className="landing-avatar-fallback">{initials}</AvatarFallback>
      </Avatar>
      {showName ? (
        <span className="min-w-0 truncate text-sm font-medium text-[var(--ui-ink)]">
          {label}
        </span>
      ) : null}
    </Link>
  )
}
