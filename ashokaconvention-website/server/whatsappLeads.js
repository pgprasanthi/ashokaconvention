import { query, ensureSchema, dateToISOString } from './db.js'
import { classifyMessage } from './leadClassifier.js'
import { HALLS } from './halls.js'

// The existing Instagram page's ads carry this exact generic headline
// (Meta doesn't send which page an ad is on) - but unlike Ashoka
// International (one page marketing both Convention Center and Banquet
// Hall), this page unambiguously is Ashok Palace, so it's safe to
// normalize automatically rather than requiring a manual tag.
const KNOWN_PAGE_HALLS = { Ashokaconvention: 'Ashok Palace' }

// Strips everything but digits and keeps the last 10, so "+91 98765 43210",
// "919876543210" and "9876543210" all compare equal regardless of how a
// number was typed into a booking form vs. how WhatsApp reports it.
export function normalizePhone(phone) {
  return (phone || '').replace(/\D/g, '').slice(-10)
}

function rowToLead(row) {
  return {
    phone: row.phone,
    name: row.name,
    firstMessage: dateToISOString(row.first_message),
    lastMessage: dateToISOString(row.last_message),
    messageCount: row.message_count,
    adSource: row.ad_source,
    // The actual link to the boosted ad/reel, if this came from one - open
    // it to tell which Instagram page (and so which hall) a lead is from,
    // since one page can market more than one hall (see adHall below).
    adSourceUrl: row.ad_source_url,
    assignedTo: row.assigned_to,
    status: row.status,
    lostReason: row.lost_reason,
    lastAwaySent: dateToISOString(row.last_away_sent),
    classification: row.classification,
    // '' until a staff member tags it (see setLeadHall) - not auto-derived,
    // since the ad's own metadata doesn't reliably say which hall.
    adHall: row.ad_hall
  }
}

export async function listLeads() {
  await ensureSchema()
  const { rows } = await query('SELECT * FROM whatsapp_leads ORDER BY id ASC')
  return rows.map(rowToLead)
}

// Bumps Last Message + Message Count on an existing lead, without creating a
// new row if the phone isn't already known. Used for both inbound customer
// messages and outbound staff replies, so Message Count reflects the whole
// back-and-forth, not just the customer's side.
async function bumpMessageCount(phone) {
  await ensureSchema()
  const now = new Date().toISOString()
  const { rowCount } = await query(
    `UPDATE whatsapp_leads SET last_message = $1, message_count = message_count + 1
     WHERE phone IN (SELECT phone FROM whatsapp_leads WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($2, '\\D', '', 'g'), 10))`,
    [now, phone]
  )
  return rowCount > 0
}

// A customer who goes quiet this long and then messages again is treated as
// a fresh contact for greeting purposes (e.g. booked once, comes back
// months later) - their lead row stays the same, only the greeting re-fires.
const REGREET_GAP_MS = 60 * 24 * 60 * 60 * 1000

// Called on every inbound WhatsApp message. Adds a new row the first time a
// phone number messages in, otherwise bumps the existing row. adSource is
// only present on the very first message of a conversation that came from a
// Click-to-WhatsApp ad. `text` is this message's body, run through the
// keyword classifier (leadClassifier.js) to flag job-seeker/spam threads
// mixed into the same inbox - sticky once set, so a later on-topic message
// doesn't clear an existing flag (see leadClassifier.js for why). Returns
// { isNew } so callers (the greeting-message trigger) can tell first-time/
// long-gap contacts apart from ones already in an active conversation.
export async function recordLead({ phone, name, adSource, adSourceUrl, text }) {
  await ensureSchema()
  const existing = await findByPhone(phone)

  if (existing) {
    const gapMs = Date.now() - new Date(existing.lastMessage).getTime()
    await bumpMessageCount(phone)
    if (!existing.classification) {
      const classification = classifyMessage(text)
      if (classification) {
        await query(
          `UPDATE whatsapp_leads SET classification = $1
           WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($2, '\\D', '', 'g'), 10)`,
          [classification, phone]
        )
      }
    }
    return { isNew: gapMs > REGREET_GAP_MS }
  }

  const now = new Date().toISOString()
  const knownHall = KNOWN_PAGE_HALLS[adSource] || ''
  await query(
    `INSERT INTO whatsapp_leads (phone, name, first_message, last_message, message_count, ad_source, ad_source_url, assigned_to, status, lost_reason, classification, ad_hall)
     VALUES ($1, $2, $3, $3, 1, $4, $5, '', 'open', '', $6, $7)`,
    [phone, name || '', now, knownHall || adSource || '', adSourceUrl || '', classifyMessage(text), knownHall]
  )
  return { isNew: true }
}

const AWAY_MESSAGE_COOLDOWN_MS = 24 * 60 * 60 * 1000

async function findByPhone(phone) {
  const { rows } = await query(
    `SELECT * FROM whatsapp_leads WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($1, '\\D', '', 'g'), 10)`,
    [phone]
  )
  return rows[0] ? rowToLead(rows[0]) : null
}

// True if this number has never gotten an away message, or its last one was
// more than the cooldown window ago - keeps an active back-and-forth from
// getting the same away reply on every single message.
export async function shouldSendAwayMessage(phone) {
  await ensureSchema()
  const existing = await findByPhone(phone)
  if (!existing || !existing.lastAwaySent) return true
  return Date.now() - new Date(existing.lastAwaySent).getTime() > AWAY_MESSAGE_COOLDOWN_MS
}

export async function markAwaySent(phone) {
  await ensureSchema()
  await query(
    `UPDATE whatsapp_leads SET last_away_sent = $1
     WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($2, '\\D', '', 'g'), 10)`,
    [new Date().toISOString(), phone]
  )
}

// Called on outbound staff replies (sent from the WhatsApp Business app,
// delivered to the webhook as echo events). Only counts toward an existing
// lead - an outbound-only message with no prior inbound contact doesn't
// create a phantom lead.
export async function recordOutboundMessage(phone) {
  await ensureSchema()
  await bumpMessageCount(phone)
}

// Staff self-assign themselves to a lead so per-staff activity can be
// measured. Whoever calls this becomes the assignee - no reassignment logic,
// first person to pick it up owns it.
export async function assignLead(phone, staffEmail) {
  await ensureSchema()
  const existing = await findByPhone(phone)
  if (!existing) throw new Error('Lead not found')

  await query(
    `UPDATE whatsapp_leads SET assigned_to = $1
     WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($2, '\\D', '', 'g'), 10)`,
    [staffEmail.toLowerCase(), phone]
  )
}

// Staff manually tag which hall a lead's interest is for - not derivable
// from the ad's own metadata, since Ashoka International (one Instagram
// page) markets both Convention Center and Banquet Hall. Pass '' to clear it.
export async function setLeadHall(phone, hall) {
  if (hall && !HALLS.includes(hall)) throw Object.assign(new Error(`hall must be one of: ${HALLS.join(', ')}`), { code: 'BAD_REQUEST' })
  await ensureSchema()
  const existing = await findByPhone(phone)
  if (!existing) throw new Error('Lead not found')

  await query(
    `UPDATE whatsapp_leads SET ad_hall = $1
     WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($2, '\\D', '', 'g'), 10)`,
    [hall || '', phone]
  )
}

// Staff mark a lead as not converting, with a required reason. This is a
// manual call - staff are expected to have already sent a proper closing
// message to the customer on WhatsApp itself as part of their process; the
// app has no visibility into that and doesn't try to verify it.
export async function markLeadLost(phone, reason) {
  await ensureSchema()
  const existing = await findByPhone(phone)
  if (!existing) throw new Error('Lead not found')

  await query(
    `UPDATE whatsapp_leads SET status = 'lost', lost_reason = $1
     WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($2, '\\D', '', 'g'), 10)`,
    [reason, phone]
  )
}
