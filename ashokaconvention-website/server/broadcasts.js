import { query, ensureSchema, dateToISOString } from './db.js'
import { normalizePhone } from './whatsappLeads.js'
import { logMessage } from './whatsappMessages.js'
import { sendWhatsAppMessage, isWhatsAppConfigured } from './whatsappSend.js'
import { leadPhoneToWhatsAppNumber, countryForPhone } from './phoneCountry.js'

// A lead's phone is NOT the same shape as a booking's customer mobile -
// it's message.from exactly as WhatsApp's webhook reported it (see
// whatsappRoutes.js), which is always already a complete international
// number, country code included, whatever that code is. toWhatsAppNumber
// in whatsappSend.js instead assumes a bare 10-digit number is a *local*
// Indian mobile missing its +91 (true for a staff-typed booking mobile,
// the context it was built for) - applying that here would mis-prepend 91
// onto a number that's already complete (e.g. a Singapore number is also
// exactly 10 digits: 65 + an 8-digit subscriber number), silently sending
// to a fabricated number that doesn't exist. leadPhoneToWhatsAppNumber
// (phoneCountry.js) validates it against the claimed country's own
// numbering plan instead of just trusting the digit count.

const MAX_MESSAGE_LENGTH = 1000
// A safety rail, not a business decision - WhatsApp only allows free-text
// replies to someone who messaged within the last 24 hours (see
// paymentReminders.js for the same constraint), and bulk business-initiated
// sends are exactly what Meta's anti-spam systems watch for. Keeping a
// single broadcast modest-sized limits the blast radius of a mistake.
const MAX_RECIPIENTS = 250
// Spreads sends out instead of firing them all at once, so this doesn't
// look like a burst to Meta's systems.
const SEND_DELAY_MS = 300

function badRequest(message) {
  const err = new Error(message)
  err.code = 'BAD_REQUEST'
  return err
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function rowToBroadcast(row) {
  return {
    id: row.id,
    message: row.message,
    sentBy: row.sent_by,
    sentDate: dateToISOString(row.sent_date),
    recipientCount: row.recipient_count,
    sentCount: row.sent_count,
    failedCount: row.failed_count
  }
}

function rowToRecipient(row) {
  // Same display convention as the Leads page (whatsappLeads.js) - the
  // number with its country's calling code stripped off, shown instead of
  // the two folded together, with `phone` kept as-is for identity/sending.
  return {
    phone: row.phone,
    nationalNumber: countryForPhone(row.phone).nationalNumber,
    name: row.name,
    sendStatus: row.send_status,
    error: row.error
  }
}

// Called from the delivery-status webhook handler (see whatsappRoutes.js)
// once Meta reports what actually happened to a broadcast send it
// previously accepted. Only moves a row to 'failed' - a late 'delivered'/
// 'read' status isn't reflected back onto send_status (sent already means
// "accepted and not yet known to have failed"), only a genuine failure is
// worth the extra UPDATE. Also keeps the broadcast's own failed_count in
// sync, since that's what the summary table shows.
export async function recordBroadcastDeliveryFailure(wamid, error) {
  await ensureSchema()
  const { rows } = await query(
    `UPDATE broadcast_recipients SET send_status = 'failed', error = $1
     WHERE wamid = $2 AND send_status != 'failed'
     RETURNING broadcast_id`,
    [error || '', wamid]
  )
  if (!rows.length) return
  await query(
    `UPDATE broadcasts SET sent_count = sent_count - 1, failed_count = failed_count + 1 WHERE id = $1`,
    [rows[0].broadcast_id]
  )
}

export async function listBroadcasts() {
  await ensureSchema()
  const { rows } = await query('SELECT * FROM broadcasts ORDER BY sent_date DESC')
  return rows.map(rowToBroadcast)
}

export async function getBroadcastRecipients(broadcastId) {
  await ensureSchema()
  const { rows } = await query(
    'SELECT * FROM broadcast_recipients WHERE broadcast_id = $1 ORDER BY id ASC',
    [broadcastId]
  )
  return rows.map(rowToRecipient)
}

// Sends one message to several leads at once (picked on the Leads page).
// `recipients` is [{ phone, name }]. Only reaches a recipient who messaged
// within the last 24 hours - WhatsApp rejects a free-text send outside that
// window (same constraint sendReminder already has to live with), so a
// failure here for an otherwise-valid number almost always means that.
// Every attempt is logged (broadcast_recipients) regardless of outcome, and
// a successful one is also logged into that lead's own conversation thread
// (whatsapp_messages) so it shows up in their message history.
export async function sendBroadcast({ recipients, message, actor }) {
  await ensureSchema()

  const finalText = String(message || '').trim()
  if (!finalText) throw badRequest('Message text is required')
  if (finalText.length > MAX_MESSAGE_LENGTH) throw badRequest('Message is too long')

  if (!Array.isArray(recipients) || !recipients.length) {
    throw badRequest('At least one recipient is required')
  }

  // Dedupes same-person entries (two rows that normalize to the same 10
  // digits) without dropping a recipient outright for having an unparseable
  // phone - that should still show up per-recipient as a failed send below
  // (see leadPhoneToWhatsAppNumber below), not silently vanish from the list.
  const seen = new Set()
  const deduped = []
  for (const r of recipients) {
    const key = normalizePhone(r?.phone) || `invalid:${r?.phone}`
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(r)
  }
  if (deduped.length > MAX_RECIPIENTS) {
    throw badRequest(`Too many recipients - send at most ${MAX_RECIPIENTS} at a time`)
  }

  const { rows: broadcastRows } = await query(
    `INSERT INTO broadcasts (message, sent_by, recipient_count) VALUES ($1, $2, $3) RETURNING id`,
    [finalText, actor, deduped.length]
  )
  const broadcastId = broadcastRows[0].id

  let sentCount = 0
  let failedCount = 0
  const results = []

  for (let i = 0; i < deduped.length; i++) {
    const recipient = deduped[i]
    const waNumber = leadPhoneToWhatsAppNumber(recipient.phone)
    let sendStatus = 'sent'
    let error = ''
    let wamid = ''

    if (!waNumber) {
      sendStatus = 'failed'
      error = 'Mobile number is missing or invalid'
    } else {
      try {
        wamid = await sendWhatsAppMessage(waNumber, finalText) || ''
        if (!isWhatsAppConfigured()) sendStatus = 'skipped'
      } catch (err) {
        sendStatus = 'failed'
        error = err.message
      }
    }

    // sendStatus here only reflects whether Meta ACCEPTED the send request -
    // a real delivery failure (wrong number, not a WhatsApp user, ...) often
    // only surfaces later as an async status event matched back by wamid
    // (see recordDeliveryStatus in whatsappMessages.js and extractStatuses
    // in whatsappRoutes.js), which updates this same row's status/error then.
    if (sendStatus === 'sent') {
      sentCount++
      await logMessage(waNumber, 'out', finalText, null, wamid)
    } else if (sendStatus === 'failed') {
      failedCount++
    }

    await query(
      `INSERT INTO broadcast_recipients (broadcast_id, phone, name, send_status, error, wamid)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [broadcastId, recipient.phone, recipient.name || '', sendStatus, error, wamid]
    )
    results.push({
      phone: recipient.phone,
      nationalNumber: countryForPhone(recipient.phone).nationalNumber,
      name: recipient.name || '',
      sendStatus,
      error
    })

    if (i < deduped.length - 1) await sleep(SEND_DELAY_MS)
  }

  await query(
    'UPDATE broadcasts SET sent_count = $1, failed_count = $2 WHERE id = $3',
    [sentCount, failedCount, broadcastId]
  )

  // Sending does NOT clear the marked-for-broadcast queue - a lead stays
  // checked until a staff member explicitly unchecks it (Leads page) or
  // removes it (Broadcast page's Remove button), even after a message goes
  // out to them. Lets the same group be messaged again without re-picking
  // everyone, and a failed send stays visible/selected to retry.
  return { broadcastId, recipientCount: deduped.length, sentCount, failedCount, results }
}
