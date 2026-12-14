import { useState, useEffect } from 'react'

// Relative path in production - see AuthContext.jsx for why (same-origin
// cookie via Render's rewrite proxy, avoids third-party cookie blocking).
const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '')

const LOST_REASONS = [
  'Budget mismatch',
  'Chose another venue',
  'Date unavailable',
  'No response from customer',
  'Other'
]

// ISO 3166-1 alpha-2 -> the corresponding flag emoji, built from Unicode's
// regional indicator symbols (no image assets, works wherever emoji do).
function flagEmoji(countryCode) {
  if (!countryCode || countryCode.length !== 2) return ''
  return String.fromCodePoint(...[...countryCode.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)))
}

export default function LeadsInbox({ onNavigate }) {
  const [leads, setLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [lostModalPhone, setLostModalPhone] = useState(null)
  const [lostCategory, setLostCategory] = useState(LOST_REASONS[0])
  const [lostCustomReason, setLostCustomReason] = useState('')

  const [messagesPhone, setMessagesPhone] = useState(null)
  const [messages, setMessages] = useState([])
  const [messagesLoading, setMessagesLoading] = useState(false)

  // Filters by First Message date - blank means no bound on that side, so
  // leaving both empty shows every lead (the default, unfiltered view).
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')
  const [hideExcluded, setHideExcluded] = useState(true)
  const [countryFilter, setCountryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [broadcastOnly, setBroadcastOnly] = useState(false)
  // Built from whichever countries actually show up in the current leads,
  // not a hardcoded world list - leads really are coming from all over, so
  // this grows on its own as new countries show up.
  const countryOptions = [...new Set(leads.map((l) => l.country).filter(Boolean))].sort()
  const filteredLeads = leads.filter((l) => {
    const day = (l.firstMessage || '').slice(0, 10)
    if (dateStart && day < dateStart) return false
    if (dateEnd && day > dateEnd) return false
    if (hideExcluded && l.classification) return false
    if (countryFilter !== 'all' && l.country !== countryFilter) return false
    if (statusFilter === 'open' && (l.converted || l.status === 'lost')) return false
    if (statusFilter === 'won' && !l.converted) return false
    if (statusFilter === 'lost' && (l.converted || l.status !== 'lost')) return false
    if (broadcastOnly && !l.markedForBroadcast) return false
    return true
  })

  // Leads already arrive latest-first from the server (listLeads() orders
  // by first_message desc) - this just slices that already-sorted,
  // already-filtered list into pages.
  const PAGE_SIZE = 20
  const [page, setPage] = useState(1)
  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / PAGE_SIZE))
  const pagedLeads = filteredLeads.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  // A filter change can leave `page` pointing past the end of the new,
  // smaller result set - back to page 1 whenever the filters themselves
  // change (not on every re-render, which would fight the Prev/Next buttons).
  useEffect(() => { setPage(1) }, [dateStart, dateEnd, hideExcluded, countryFilter, statusFilter, broadcastOnly])

  // Persisted server-side (whatsapp_leads.marked_for_broadcast), not local
  // component state - survives navigating away, a page reload, or opening
  // the Broadcast page directly instead of via the button below, since
  // that page reads the same marked set straight from the server too.
  const setBroadcastMark = async (phones, marked) => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/leads/broadcast-mark`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phones, marked })
      })
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to update selection')
      setLeads(await res.json())
    } catch (err) {
      setError(err.message)
    }
  }

  // Selects/deselects every row on the CURRENT page only - a prior
  // selection on another page is left untouched either way, so paging
  // through and checking a few leads per page accumulates a selection
  // instead of each page's checkbox clobbering the last.
  const allVisibleSelected = pagedLeads.length > 0 && pagedLeads.every((l) => l.markedForBroadcast)
  const markedCount = leads.filter((l) => l.markedForBroadcast).length

  const load = async () => {
    setLoading(true)
    try {
      const res = await fetch(`${API_URL}/api/leads`, { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load leads')
      setLeads(await res.json())
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const openMessages = async (phone) => {
    setMessagesPhone(phone)
    setMessagesLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/leads/${encodeURIComponent(phone)}/messages`, { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load messages')
      setMessages(await res.json())
    } catch (err) {
      setError(err.message)
    } finally {
      setMessagesLoading(false)
    }
  }

  const closeMessages = () => {
    setMessagesPhone(null)
    setMessages([])
  }

  const openLostModal = (phone) => {
    setLostModalPhone(phone)
    setLostCategory(LOST_REASONS[0])
    setLostCustomReason('')
  }

  const closeLostModal = () => {
    setLostModalPhone(null)
    setLostCategory(LOST_REASONS[0])
    setLostCustomReason('')
  }

  const confirmMarkNotClosed = async (e) => {
    e.preventDefault()
    const reason = lostCategory === 'Other' ? lostCustomReason.trim() : lostCategory
    if (!reason) return

    setError('')
    try {
      const res = await fetch(`${API_URL}/api/leads/${encodeURIComponent(lostModalPhone)}/lost`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ reason })
      })
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to update lead')
      setLeads(await res.json())
      closeLostModal()
    } catch (err) {
      setError(err.message)
    }
  }

  // Toggles between manually flagging a real enquiry as spam and clearing a
  // classification (whether auto-detected by leadClassifier.js or set here)
  // back to a genuine lead.
  const toggleSpam = async (phone, currentlyClassified) => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/leads/${encodeURIComponent(phone)}/classification`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ classification: currentlyClassified ? '' : 'spam' })
      })
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to update lead')
      setLeads(await res.json())
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="admin-panel">
      <h2>WhatsApp Leads</h2>
      <p>Inquiries that reached out via WhatsApp. Click a phone number to view the conversation.</p>

      {error && <p className="team-error">{error}</p>}

      <div className="booking-toolbar">
        <label className="booking-hall-filter">
          From
          <input type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} />
        </label>
        <label className="booking-hall-filter">
          To
          <input type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} />
        </label>
        {(dateStart || dateEnd) && (
          <button type="button" className="booking-neutral-btn" onClick={() => { setDateStart(''); setDateEnd('') }}>
            Clear dates
          </button>
        )}
        <label className="booking-hall-filter" title="Keyword-detected job seeker/spam messages, not real venue enquiries">
          <input type="checkbox" checked={hideExcluded} onChange={(e) => setHideExcluded(e.target.checked)} />
          {' '}Hide job seekers/spam
        </label>
        <label className="booking-hall-filter">
          Country
          <select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)}>
            <option value="all">All Countries</option>
            {countryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="booking-hall-filter">
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="won">Won</option>
            <option value="lost">Lost</option>
          </select>
        </label>
        <label className="booking-hall-filter">
          <input type="checkbox" checked={broadcastOnly} onChange={(e) => setBroadcastOnly(e.target.checked)} />
          {' '}Selected for broadcast only
        </label>
        {markedCount > 0 && (
          <button type="button" className="booking-save-btn" onClick={() => onNavigate?.('broadcast')}>
            Broadcast to {markedCount} selected →
          </button>
        )}
      </div>

      {loading ? (
        <p>Loading leads…</p>
      ) : (
        <table className="team-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={() => setBroadcastMark(pagedLeads.map((l) => l.phone), !allVisibleSelected)}
                  title="Select all visible leads for broadcast"
                />
              </th>
              <th>Name</th>
              <th>Phone</th>
              <th>Country</th>
              <th>First Message</th>
              <th>Ad Source</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {pagedLeads.map((l) => (
              <tr key={l.phone}>
                <td>
                  <input
                    type="checkbox"
                    checked={l.markedForBroadcast}
                    onChange={() => setBroadcastMark([l.phone], !l.markedForBroadcast)}
                    title="Mark for broadcast"
                  />
                </td>
                <td>{l.name || '—'}</td>
                <td>
                  <button
                    type="button"
                    className="lead-phone-link"
                    title={`Full number: ${l.phone} — view messages`}
                    onClick={() => openMessages(l.phone)}
                  >
                    {l.nationalNumber || l.phone}
                  </button>
                </td>
                <td>{l.country ? <>{flagEmoji(l.countryCode)} {l.country}</> : '—'}</td>
                <td>{new Date(l.firstMessage).toLocaleDateString()}</td>
                <td>{l.adSource || '—'}</td>
                <td>
                  {l.converted ? (
                    <span className="lead-status-badge lead-status-won">Won</span>
                  ) : l.status === 'lost' ? (
                    <span className="lead-status-badge lead-status-lost" title={l.lostReason}>Lost</span>
                  ) : (
                    <span className="lead-status-badge lead-status-open">Open</span>
                  )}
                </td>
                <td className="team-actions">
                  {!l.converted && l.status !== 'lost' && (
                    <button onClick={() => openLostModal(l.phone)}>Mark Lost</button>
                  )}
                  <button type="button" className="booking-neutral-btn" onClick={() => toggleSpam(l.phone, Boolean(l.classification))}>
                    {l.classification ? 'Unmark Spam' : 'Mark Spam'}
                  </button>
                </td>
              </tr>
            ))}
            {pagedLeads.length === 0 && (
              <tr><td colSpan="9">{leads.length === 0 ? 'No WhatsApp leads yet.' : 'No leads match the current filters.'}</td></tr>
            )}
          </tbody>
        </table>
      )}

      {!loading && filteredLeads.length > 0 && (
        <div className="booking-toolbar lead-pagination">
          <button type="button" className="booking-neutral-btn" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            ← Prev
          </button>
          <span className="reminder-sub">
            Page {page} of {totalPages} ({filteredLeads.length} lead{filteredLeads.length === 1 ? '' : 's'})
          </span>
          <button type="button" className="booking-neutral-btn" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
            Next →
          </button>
        </div>
      )}

      {lostModalPhone && (
        <div className="booking-modal-overlay" onClick={closeLostModal}>
          <form className="team-form booking-modal" onSubmit={confirmMarkNotClosed} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="booking-modal-close" onClick={closeLostModal} aria-label="Close">✕</button>
            <h4>Mark Lost</h4>
            <p className="booking-incomplete-warning">
              ⚠ Make sure you've sent a proper closing message to the customer on WhatsApp before confirming.
            </p>

            <label className="booking-field">
              Reason
              <select value={lostCategory} onChange={(e) => setLostCategory(e.target.value)}>
                {LOST_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>

            {lostCategory === 'Other' && (
              <label className="booking-field">
                Please specify
                <input
                  required
                  value={lostCustomReason}
                  onChange={(e) => setLostCustomReason(e.target.value)}
                />
              </label>
            )}

            <div className="team-actions">
              <button type="submit" className="booking-cancel-btn">Confirm Lost</button>
            </div>
          </form>
        </div>
      )}

      {messagesPhone && (
        <div className="booking-modal-overlay" onClick={closeMessages}>
          <div className="team-form booking-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="booking-modal-close" onClick={closeMessages} aria-label="Close">✕</button>
            <h4>Conversation — {messagesPhone}</h4>
            {messagesLoading ? (
              <p>Loading messages…</p>
            ) : messages.length === 0 ? (
              <p>No messages logged for this number yet.</p>
            ) : (
              <div className="wa-thread">
                {messages.map((m) => (
                  <div key={m.id} className={`wa-bubble ${m.direction}`}>
                    {m.mediaType === 'image' && m.mediaId && (
                      <img className="wa-image" src={`${API_URL}/api/whatsapp-media/${m.mediaId}`} alt="" loading="lazy" />
                    )}
                    {m.text && <p>{m.text}</p>}
                    {!m.text && !m.mediaId && <p><em>(no text)</em></p>}
                    {m.direction === 'out' && m.deliveryStatus === 'failed' && (
                      <p className="wa-delivery-failed" title={m.deliveryError}>✗ Not delivered{m.deliveryError ? `: ${m.deliveryError}` : ''}</p>
                    )}
                    <span>{new Date(m.createdDate).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
