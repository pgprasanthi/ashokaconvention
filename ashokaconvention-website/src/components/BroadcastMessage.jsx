import { useState, useEffect, useCallback } from 'react'

// Relative path in production - see AuthContext.jsx for why (same-origin
// cookie via Render's rewrite proxy, avoids third-party cookie blocking).
const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '')

const MAX_MESSAGE_LENGTH = 1000

const STATUS_LABELS = { sent: '✓ Sent', skipped: '⚠ Skipped', failed: '✗ Failed' }

// The recipient list is whichever leads are currently marked for broadcast
// (whatsapp_leads.marked_for_broadcast, checked on the Leads page) - read
// straight from the server on mount, not handed off as a prop, so this page
// shows the same thing whether you arrived via the Leads page button or
// opened it directly from the nav menu.
export default function BroadcastMessage() {
  const [recipients, setRecipients] = useState([])
  const [recipientsLoading, setRecipientsLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [viewingBroadcast, setViewingBroadcast] = useState(null)
  const [viewingRecipients, setViewingRecipients] = useState([])
  const [viewingLoading, setViewingLoading] = useState(false)

  const loadRecipients = useCallback(async () => {
    setRecipientsLoading(true)
    try {
      const res = await fetch(`${API_URL}/api/leads`, { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load leads')
      const leads = await res.json()
      setRecipients(leads.filter((l) => l.markedForBroadcast))
    } catch (err) {
      setError(err.message)
    } finally {
      setRecipientsLoading(false)
    }
  }, [])

  useEffect(() => { loadRecipients() }, [loadRecipients])

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const res = await fetch(`${API_URL}/api/broadcasts`, { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load broadcast history')
      setHistory(await res.json())
    } catch (err) {
      setError(err.message)
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => { loadHistory() }, [loadHistory])

  // Unchecks it on the Leads page too (same persisted flag), not just a
  // local "hide from this view" - changing your mind here should actually
  // take it out of the queue, not just out of sight.
  const removeRecipient = async (phone) => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/leads/broadcast-mark`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phones: [phone], marked: false })
      })
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to update selection')
      const leads = await res.json()
      setRecipients(leads.filter((l) => l.markedForBroadcast))
    } catch (err) {
      setError(err.message)
    }
  }

  const send = async (e) => {
    e.preventDefault()
    if (!recipients.length || !message.trim() || sending) return
    setSending(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/broadcasts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ recipients, message })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to send broadcast')
      setResult(data)
      setMessage('')
      // Sending doesn't clear marked_for_broadcast (see broadcasts.js) - the
      // table still shows the same recipients afterward, re-fetched in case
      // anything else changed their marks in the meantime.
      await loadRecipients()
      await loadHistory()
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  const openRecipients = async (broadcast) => {
    setViewingBroadcast(broadcast)
    setViewingLoading(true)
    try {
      const res = await fetch(`${API_URL}/api/broadcasts/${broadcast.id}/recipients`, { credentials: 'include' })
      if (!res.ok) throw new Error('Failed to load recipients')
      setViewingRecipients(await res.json())
    } catch (err) {
      setError(err.message)
    } finally {
      setViewingLoading(false)
    }
  }

  const closeRecipients = () => {
    setViewingBroadcast(null)
    setViewingRecipients([])
  }

  return (
    <section className="admin-panel">
      <h2>Broadcast Message</h2>
      <p>
        Send one message to several leads at once. WhatsApp only delivers free-text to someone who
        messaged within the last 24 hours — anyone outside that window will show as failed below,
        not silently skipped.
      </p>

      {error && <p className="team-error">{error}</p>}

      <form className="team-form" onSubmit={send}>
        <h4>Recipients ({recipients.length})</h4>
        {recipientsLoading ? (
          <p>Loading…</p>
        ) : recipients.length === 0 ? (
          <p>
            No recipients selected. Go to <b>WhatsApp Leads</b>, check the leads you want to message,
            then come back here (or click "Broadcast to N selected" there).
          </p>
        ) : (
          <table className="team-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Country</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {recipients.map((r) => (
                <tr key={r.phone}>
                  <td>{r.name || '—'}</td>
                  <td title={`Full number: ${r.phone}`}>{r.nationalNumber || r.phone}</td>
                  <td>{r.country || '—'}</td>
                  <td className="team-actions">
                    <button type="button" className="booking-neutral-btn" onClick={() => removeRecipient(r.phone)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <label className="booking-field booking-field-full">
          Message
          <textarea
            rows={6}
            maxLength={MAX_MESSAGE_LENGTH}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Type the message to send to everyone selected above…"
          />
        </label>
        <p className="reminder-sub">{message.length} / {MAX_MESSAGE_LENGTH}</p>

        <div className="team-actions">
          <button
            type="submit"
            className="booking-save-btn"
            disabled={!recipients.length || !message.trim() || sending}
          >
            {sending ? `Sending to ${recipients.length}…` : `Send to ${recipients.length}`}
          </button>
        </div>
      </form>

      {result && (
        <div className="broadcast-result">
          <h4>Last send: {result.sentCount} sent, {result.failedCount} failed (of {result.recipientCount})</h4>
          <table className="team-table">
            <thead>
              <tr><th>Name</th><th>Phone</th><th>Status</th></tr>
            </thead>
            <tbody>
              {result.results.map((r) => (
                <tr key={r.phone}>
                  <td>{r.name || '—'}</td>
                  <td title={`Full number: ${r.phone}`}>{r.nationalNumber || r.phone}</td>
                  <td title={r.error}>{STATUS_LABELS[r.sendStatus] || r.sendStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <hr className="admin-divider" />
      <h3>Broadcast History</h3>
      {historyLoading ? (
        <p>Loading…</p>
      ) : (
        <table className="team-table">
          <thead>
            <tr>
              <th>Sent</th>
              <th>By</th>
              <th>Message</th>
              <th>Recipients</th>
              <th>Sent / Failed</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {history.map((b) => (
              <tr key={b.id}>
                <td>{new Date(b.sentDate).toLocaleString()}</td>
                <td>{b.sentBy}</td>
                <td>{b.message.length > 60 ? `${b.message.slice(0, 60)}…` : b.message}</td>
                <td>{b.recipientCount}</td>
                <td>{b.sentCount} / {b.failedCount}</td>
                <td className="team-actions">
                  <button type="button" className="booking-neutral-btn" onClick={() => openRecipients(b)}>View</button>
                </td>
              </tr>
            ))}
            {history.length === 0 && (
              <tr><td colSpan="6">No broadcasts sent yet.</td></tr>
            )}
          </tbody>
        </table>
      )}

      {viewingBroadcast && (
        <div className="booking-modal-overlay" onClick={closeRecipients}>
          <div className="team-form booking-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="booking-modal-close" onClick={closeRecipients} aria-label="Close">✕</button>
            <h4>Broadcast — {new Date(viewingBroadcast.sentDate).toLocaleString()}</h4>
            <p>{viewingBroadcast.message}</p>
            {viewingLoading ? (
              <p>Loading…</p>
            ) : (
              <table className="team-table">
                <thead>
                  <tr><th>Name</th><th>Phone</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {viewingRecipients.map((r) => (
                    <tr key={r.phone}>
                      <td>{r.name || '—'}</td>
                      <td title={`Full number: ${r.phone}`}>{r.nationalNumber || r.phone}</td>
                      <td title={r.error}>{STATUS_LABELS[r.sendStatus] || r.sendStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
