import { useState, useEffect } from 'react'
import Header from './components/Header'
import AdminPanel from './components/AdminPanel'
import StaffPage from './components/StaffPage'
import GuestLanding from './components/GuestLanding'
import BookingsCalendar from './components/BookingsCalendar'
import WhatsAppReport from './components/WhatsAppReport'
import LeadsInbox from './components/LeadsInbox'
import BroadcastMessage from './components/BroadcastMessage'
import PaymentReminders from './components/PaymentReminders'
import WhatsAppSettings from './components/WhatsAppSettings'
import { useAuth } from './context/AuthContext'

// Matches the ids the static site's signed-in account menu links to
// (/app/#leads etc. - see public/guest.js) and every id
// Header.jsx's role-gated nav can set, so a bad/stale hash falls back to
// 'welcome' instead of silently rendering an empty page.
const VALID_PAGES = [
  'welcome', 'bookings', 'leads', 'broadcast', 'payments',
  'staff', 'admin', 'reports', 'whatsapp-settings'
]

export default function App() {
  const [currentPage, setCurrentPage] = useState(() => {
    const hash = window.location.hash.slice(1)
    return VALID_PAGES.includes(hash) ? hash : 'welcome'
  })
  const { user, isAdmin, isStaff } = useAuth()

  // The hash above only ever decides which page to open on arrival - once
  // read, it's stripped so the address bar settles on a bare /app/ right
  // away, rather than sitting on e.g. #reports (whatever page a deep link
  // happened to open) for the rest of the visit even after navigating
  // elsewhere, since nothing below ever writes the hash again.
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  // Deliberately doesn't touch the URL - matches every other page swap in
  // this app (see public/guest.js), staying on whatever URL was actually
  // loaded. The hash is only ever read once, above, to land on the right
  // page when arriving via a deep link like /app/#leads from the static
  // site's account dropdown - clicking around after that never changes it.
  const handlePageChange = (page) => {
    setCurrentPage(page)
    setTimeout(() => {
      const el = document.getElementById('page-content')
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }

  // The static site's account dropdown links straight to e.g. /app/#leads -
  // the hash is already read into initial state above, but this keeps the
  // page in sync if the hash changes without a full reload too (e.g. the
  // back/forward buttons).
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.slice(1)
      if (VALID_PAGES.includes(hash)) setCurrentPage(hash)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  return (
    <div className="app">
      <Header onPageChange={handlePageChange} currentPage={currentPage} />
      <main>
        <div id="page-content">
          {currentPage === 'welcome' && user && <GuestLanding />}
          {currentPage === 'welcome' && !user && <p className="admin-signin-prompt">Sign in above to continue.</p>}
          {currentPage === 'bookings' && user && <BookingsCalendar />}
          {currentPage === 'leads' && (isAdmin || isStaff) && <LeadsInbox onNavigate={handlePageChange} />}
          {currentPage === 'broadcast' && (isAdmin || isStaff) && <BroadcastMessage />}
          {currentPage === 'payments' && (isAdmin || isStaff) && <PaymentReminders />}
          {currentPage === 'staff' && isStaff && <StaffPage />}
          {currentPage === 'admin' && isAdmin && <AdminPanel onNavigate={handlePageChange} />}
          {currentPage === 'reports' && isAdmin && <WhatsAppReport />}
          {currentPage === 'whatsapp-settings' && isAdmin && <WhatsAppSettings />}
        </div>
      </main>
    </div>
  )
}
