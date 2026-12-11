import { query, ensureSchema, dateToISOString } from './db.js'

function rowToMessage(row) {
  return {
    id: row.id,
    phone: row.phone,
    direction: row.direction,
    text: row.body,
    // '' for a plain text message; 'image' when it carries an attachment -
    // mediaId then points at the stored whatsapp_media row, served through
    // GET /api/whatsapp-media/:id (see whatsappMediaRoutes.js).
    mediaType: row.media_type || '',
    mediaId: row.media_id || null,
    createdDate: dateToISOString(row.created_date),
    // Only ever set for an outbound message, and only once Meta's webhook
    // reports what actually happened to it - '' until then. See
    // whatsappRoutes.js's extractStatuses for why a message can show
    // nothing wrong at send time yet still end up 'failed' here shortly after.
    deliveryStatus: row.delivery_status || '',
    deliveryError: row.delivery_error || ''
  }
}

// direction is 'in' (customer -> business) or 'out' (business -> customer,
// whether an auto-reply or a staff reply echoed back from the WhatsApp
// Business app). Fire-and-forget from callers' perspective - a message that
// fails to log doesn't fail the send/receive it's attached to. `media`, if
// given, is `{ id, type }` for an already-downloaded attachment (see
// whatsappMedia.js) - omitted for a plain text message. `wamid` (outbound
// only) is Meta's own id for the message, needed to later match an
// asynchronous delivery-status event back to this row.
export async function logMessage(phone, direction, text, media, wamid) {
  await ensureSchema()
  await query(
    'INSERT INTO whatsapp_messages (phone, direction, body, media_type, media_id, wamid) VALUES ($1, $2, $3, $4, $5, $6)',
    [phone, direction, text || '', media?.type || '', media?.id || null, wamid || '']
  )
}

// Called from the delivery-status webhook handler (see whatsappRoutes.js)
// once Meta reports what happened to a message it previously accepted -
// 'sent' | 'delivered' | 'read' | 'failed', with an error title when failed.
export async function recordDeliveryStatus(wamid, status, error) {
  await ensureSchema()
  await query(
    'UPDATE whatsapp_messages SET delivery_status = $1, delivery_error = $2 WHERE wamid = $3',
    [status, error || '', wamid]
  )
}

// Same loose phone-matching as whatsappLeads.js, so a number typed/stored
// with different formatting (spaces, +91, etc.) still resolves to one thread.
export async function listMessages(phone) {
  await ensureSchema()
  const { rows } = await query(
    `SELECT * FROM whatsapp_messages
     WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = right(regexp_replace($1, '\\D', '', 'g'), 10)
     ORDER BY created_date ASC`,
    [phone]
  )
  return rows.map(rowToMessage)
}
