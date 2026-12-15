import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import GoogleSignInButton from './GoogleSignInButton'

// Mirrors the public site's own nav (public/guest.css + public/guest.js)
// exactly, down to the same common page links and the same account-dropdown
// pattern for sign-in/role items - so this never reads as a different app
// with a different menu, only the content below it differs.
const COMMON_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/services/', label: 'Services' },
  { href: '/gallery/', label: 'Gallery' },
  { href: '/feedback/', label: 'Feedback' },
  { href: '/partners/', label: 'Partners' },
  { href: '/contact/', label: 'Contact' }
]

export default function Header({ onPageChange, currentPage }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const accountRef = useRef(null)
  const { user, role, isAdmin, isStaff, logout } = useAuth()

  // Items available specifically because of the signed-in user's role
  const roleItems = [
    ...(role === 'guest' ? [{ id: 'welcome', label: 'Welcome' }] : []),
    ...(user ? [{ id: 'bookings', label: 'Calendar' }] : []),
    ...(isAdmin || isStaff ? [{ id: 'leads', label: 'Leads' }] : []),
    ...(isAdmin || isStaff ? [{ id: 'broadcast', label: 'Broadcast' }] : []),
    ...(isAdmin || isStaff ? [{ id: 'payments', label: 'Payments' }] : []),
    ...(isStaff ? [{ id: 'staff', label: 'Staff' }] : []),
    ...(isAdmin ? [{ id: 'admin', label: 'Admin' }] : []),
    ...(isAdmin ? [{ id: 'reports', label: 'Reports' }] : []),
    ...(isAdmin ? [{ id: 'whatsapp-settings', label: 'WhatsApp Settings' }] : [])
  ]

  // Same close-on-breakpoint-change and Escape-closes behavior as guest.js's
  // own burger. The account dropdown additionally closes on an outside
  // click and on Escape, same as its guest.js counterpart.
  useEffect(() => {
    const mobile = window.matchMedia('(max-width:1120px)')
    const closeMenu = () => setMenuOpen(false)
    mobile.addEventListener('change', closeMenu)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      setMenuOpen(false)
      setAccountOpen(false)
    }
    const onClick = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('click', onClick)
    return () => {
      mobile.removeEventListener('change', closeMenu)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('click', onClick)
    }
  }, [])

  const handleNav = (id) => {
    onPageChange(id)
    setMenuOpen(false)
    setAccountOpen(false)
  }

  return (
    <nav id="app-nav" className={menuOpen ? 'menu-open' : ''} aria-label="Staff navigation">
      <a className="logo" href="/">
        <img src="/tirupati/assets/ashoka-approved-horizontal.svg" width="276" height="60" alt="Ashoka International Convention Centre" />
      </a>

      <button
        type="button"
        id="burger"
        aria-expanded={menuOpen}
        aria-controls="app-links"
        onClick={() => setMenuOpen((o) => !o)}
      >
        {menuOpen ? 'Close' : 'Menu'}
      </button>

      <div className={`links${menuOpen ? ' open' : ''}`} id="app-links">
        {COMMON_LINKS.map((item) => (
          <a key={item.href} href={item.href}>{item.label}</a>
        ))}

        {user ? (
          <div className="account-menu" ref={accountRef}>
            <button
              type="button"
              className="pill line account-trigger"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen((o) => !o)}
            >
              {(user.name || user.email)} ▾
            </button>
            <div className={`account-panel${accountOpen ? ' open' : ''}`}>
              {roleItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={currentPage === item.id ? 'active' : ''}
                  onClick={() => handleNav(item.id)}
                >
                  {item.label}
                </button>
              ))}
              <button type="button" className="account-signout" onClick={logout}>Sign out</button>
            </div>
          </div>
        ) : (
          <GoogleSignInButton />
        )}
      </div>
    </nav>
  )
}
