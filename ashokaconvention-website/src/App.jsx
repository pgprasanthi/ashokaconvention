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

export default function App() {
  const [currentPage, setCurrentPage] = useState('welcome')
  const [headerScrolled, setHeaderScrolled] = useState(false)
  const { user, isAdmin, isStaff } = useAuth()

  useEffect(() => {
    const onScroll = () => setHeaderScrolled(window.scrollY > 60)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    setTimeout(() => {
      const el = document.getElementById('page-content')
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }

  return (
    <div className="app">
      <Header onPageChange={handlePageChange} currentPage={currentPage} scrolled={headerScrolled} />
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
