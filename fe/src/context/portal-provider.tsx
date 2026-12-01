import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { PortalContext, type Locale } from './portal-context-value'

const COLLAPSED_KEY = 'optipack-sidebar-collapsed'

export function PortalProvider({ children }: { children: ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')
  // Nhớ lựa chọn thu gọn menu qua lần tải lại trang.
  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, sidebarCollapsed ? '1' : '0')
  }, [sidebarCollapsed])
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [locale, setLocale] = useState<Locale>(() => {
    localStorage.setItem('optipack-locale', 'vi')
    return 'vi'
  })

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((v) => !v)
  }, [])

  const handleSetLocale = useCallback((_l: Locale) => {
    void _l
    setLocale('vi')
    localStorage.setItem('optipack-locale', 'vi')
  }, [])

  const value = useMemo(
    () => ({
      sidebarCollapsed,
      toggleSidebar,
      setSidebarCollapsed,
      locale,
      setLocale: handleSetLocale,
      mobileNavOpen,
      setMobileNavOpen,
    }),
    [
      sidebarCollapsed,
      toggleSidebar,
      locale,
      handleSetLocale,
      mobileNavOpen,
    ],
  )

  return (
    <PortalContext.Provider value={value}>{children}</PortalContext.Provider>
  )
}
