import { Router } from 'express'
import { recordLead, recordOutboundMessage, shouldSendAwayMessage, markAwaySent, normalizePhone } from './whatsappLeads.js'
import { logMessage, recordDeliveryStatus } from './whatsappMessages.js'
import { recordBroadcastDeliveryFailure } from './broadcasts.js'
import { recordReminderDeliveryFailure } from './paymentReminders.js'
import { storeInboundMedia } from './whatsappMedia.js'
import { getSettings } from './settings.js'
import { sendWhatsAppMessage, sendWhatsAppButtons } from './whatsappSend.js'

// The greeting doubles as a smart menu - these ids come back on the webhook
// as interactive.button_reply.id when the customer taps one, and map to
// which follow-up text (configured in WhatsApp Settings) to send next.
const MENU_BUTTONS = [
  { id: 'menu_availability', title: 'Check Availability' },
  { id: 'menu_booking', title: 'Make a Booking' },
  { id: 'menu_inquiry', title: 'General Inquiry' }
]
const MENU_REPLY_SETTING_KEY = {
  menu_availability: 'whatsapp_menu_availability_text',
  menu_booking: 'whatsapp_menu_booking_text',
  menu_inquiry: 'whatsapp_menu_inquiry_text'
}

const { WHATSAPP_WEBHOOK_VERIFY_TOKEN, WHATSAPP_WABA_ID, WHATSAPP_PHONE_NUMBER_ID } = process.env

if (!WHATSAPP_WEBHOOK_VERIFY_TOKEN || !WHATSAPP_WABA_ID || !WHATSAPP_PHONE_NUMBER_ID) {
  throw new Error('WHATSAPP_WEBHOOK_VERIFY_TOKEN, WHATSAPP_WABA_ID, and WHATSAPP_PHONE_NUMBER_ID must be set (see server/.env.example)')
}

export const whatsappRouter = Router()

// Meta's one-time handshake when you first save the webhook URL: it sends a
// GET with hub.verify_token, and expects the hub.challenge value echoed back
// if the token matches.
whatsappRouter.get('/', (req, res) => {
  const mode = req.query['hub.mode']
  const token = req.query['hub.verify_token']
  const challenge = req.query['hub.challenge']

  if (mode === 'subscribe' && token === WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
    return res.status(200).send(challenge)
  }
  res.sendStatus(403)
})

// Real messages arrive via Dualhook's Embedded Signup flow, which delivers
// them straight from Meta - but signed with DUALHOOK'S Meta App secret, not
// ours, so HMAC signature verification (X-Hub-Signature-256) can never pass
// here. Confirmed with Dualhook support. The substitute protection is this
// route's confidential URL path (see index.js) plus checking the payload
// actually names our WABA and phone number, so a request that merely finds
// the URL still can't spoof data for our account without also knowing both
// IDs (which aren't secret, but narrow things down further than nothing).
function isFromExpectedAccount(body) {
  if (body?.object !== 'whatsapp_business_account') return false
  return (body.entry || []).some((entry) =>
    entry.id === WHATSAPP_WABA_ID &&
    (entry.changes || []).some((change) => change.value?.metadata?.phone_number_id === WHATSAPP_PHONE_NUMBER_ID)
  )
}

// Outbound replies staff send from the WhatsApp Business app (Coexistence
// mode) are delivered back to the webhook as "echo" events, separate from
// inbound customer messages. NOTE: the exact field name/shape here is a
// best guess based on available docs ("smb_message_echoes") - this hasn't
// been verified against a real payload yet. May need adjusting once real
// echo events are seen.
function extractOutboundEchoes(body) {
  const out = []
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'smb_message_echoes') continue
      for (const message of change.value?.message_echoes || change.value?.messages || []) {
        out.push({ phone: message.to || message.recipient_id, text: message.text?.body || '' })
      }
    }
  }
  return out
}

// Delivery/read status updates for messages WE sent arrive on this SAME
// webhook field ('messages') as inbound customer messages do - just under
// value.statuses instead of value.messages, which is easy to miss (this
// code didn't handle it at all until a broadcast silently failed to
// deliver with no visible error - Meta's synchronous send response only
// means "accepted", a real failure like an invalid/non-WhatsApp number
// shows up here, shortly after, instead).
function extractStatuses(body) {
  const out = []
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field && change.field !== 'messages') continue
      for (const status of change.value?.statuses || []) {
        out.push({
          wamid: status.id,
          status: status.status,
          error: status.errors?.[0]?.title || status.errors?.[0]?.message || ''
        })
      }
    }
  }
  return out
}

// Pulls the sender, name, and (if this came from a Click-to-WhatsApp ad) the
// ad referral info out of Meta's webhook payload shape. Returns [] if this
// event isn't an inbound text/image message (e.g. a delivery/read status
// update). Media types other than image (video, document, audio, sticker)
// aren't handled yet - they'd fall through with no text and no mediaId,
// same as an unrecognized message today.
function extractMessages(body) {
  const out = []
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field && change.field !== 'messages') continue
      const value = change.value || {}
      const contactsByWaId = new Map((value.contacts || []).map((c) => [c.wa_id, c.profile?.name]))
      for (const message of value.messages || []) {
        out.push({
          phone: message.from,
          name: contactsByWaId.get(message.from) || '',
          // Captured separately (not headline-falls-back-to-url) so both
          // are kept - the headline alone has turned out to be the same
          // generic text regardless of which ad/page it came from, but the
          // source_url is the actual link to the boosted post/reel, which
          // staff can open to tell which Instagram page (and so which
          // hall) it was.
          adSource: message.referral?.headline || '',
          adSourceUrl: message.referral?.source_url || '',
          buttonReplyId: message.interactive?.button_reply?.id || null,
          // Falls back to the tapped button's own label for interactive
          // replies, or an image's own caption, so the conversation log
          // reads as something rather than a blank line.
          text: message.text?.body || message.interactive?.button_reply?.title || message.image?.caption || '',
          mediaId: message.image?.id || null,
          mediaType: message.image ? 'image' : ''
        })
      }
    }
  }
  return out
}

// Two webhook deliveries for the same number arriving close together (e.g. a
// customer sends two messages in a row) would otherwise race: both read "no
// existing lead row" before either had written one, both create a row, and
// both treat the contact as first-time - sending the greeting twice. This
// queues handling per normalized phone number so only one runs at a time.
const phoneLocks = new Map()
function withPhoneLock(phone, fn) {
  const key = normalizePhone(phone)
  const prior = phoneLocks.get(key) || Promise.resolve()
  const next = prior.then(fn, fn)
  phoneLocks.set(key, next.catch(() => {}))
  return next
}

// Handles one inbound message: records the lead, then fires the greeting
// (first-time contacts only) and/or away message (at most once per cooldown
// window) if enabled in Settings. Runs after the response is already sent,
// so a slow Dualhook send call never delays Meta's acknowledgment.
async function handleInboundMessage({ phone, name, adSource, adSourceUrl, buttonReplyId, text, mediaId, mediaType }) {
  const { isNew } = await recordLead({ phone, name, adSource, adSourceUrl, text })
  // Downloaded and stored before logging, since the message row needs the
  // resulting whatsapp_media id, not Meta's own (short-lived) one.
  const storedMediaId = mediaId ? await storeInboundMedia(mediaId) : null
  await logMessage(phone, 'in', text, storedMediaId ? { id: storedMediaId, type: mediaType } : null)
  const settings = await getSettings()

  // A tap on one of the greeting's menu buttons - reply with whichever
  // canned follow-up matches that topic and stop there (not a fresh
  // contact, so the greeting/away logic below doesn't apply).
  const settingKey = buttonReplyId && MENU_REPLY_SETTING_KEY[buttonReplyId]
  if (settingKey) {
    if (settings[settingKey]) {
      const wamid = await sendWhatsAppMessage(phone, settings[settingKey])
      await logMessage(phone, 'out', settings[settingKey], null, wamid)
    }
    return
  }

  if (isNew && settings.whatsapp_greeting_enabled === 'TRUE' && settings.whatsapp_greeting_text) {
    const wamid = await sendWhatsAppButtons(phone, settings.whatsapp_greeting_text, MENU_BUTTONS)
    await logMessage(phone, 'out', settings.whatsapp_greeting_text, null, wamid)
  }
  if (settings.whatsapp_away_enabled === 'TRUE' && settings.whatsapp_away_text && await shouldSendAwayMessage(phone)) {
    const wamid = await sendWhatsAppMessage(phone, settings.whatsapp_away_text)
    await logMessage(phone, 'out', settings.whatsapp_away_text, null, wamid)
    await markAwaySent(phone)
  }
}

// One status event, e.g. { wamid, status: 'failed', error: 'Message Undeliverable' }.
// Updates both the conversation log (whatsapp_messages, by wamid) and, if
// this message belongs to one, the broadcast it was part of - a 'sent'/
// 'delivered'/'read' status only updates the conversation log; only a
// 'failed' one also flips the broadcast recipient row, since that's the
// one case worth surfacing as different from what was recorded at send time.
async function handleStatusUpdate({ wamid, status, error }) {
  if (!wamid) return
  await recordDeliveryStatus(wamid, status, error)
  if (status === 'failed') {
    await recordBroadcastDeliveryFailure(wamid, error)
    await recordReminderDeliveryFailure(wamid, error)
  }
}

// Actual incoming message/status events land here. Meta expects a fast
// acknowledgment, so respond immediately and do the Sheets write (and any
// auto-reply sends) afterward rather than making Meta wait on it.
whatsappRouter.post('/', (req, res) => {
  // TEMPORARY: logging every raw payload (including rejections) to confirm
  // with Dualhook support whether delivery-status events are arriving at
  // all and in what shape - remove once that's settled.
  if (!isFromExpectedAccount(req.body)) {
    console.log('WhatsApp webhook: REJECTED (not from expected account):', JSON.stringify(req.body))
    return res.sendStatus(403)
  }
  res.sendStatus(200)

  const messages = extractMessages(req.body)
  const echoes = extractOutboundEchoes(req.body)
  const statuses = extractStatuses(req.body)
  console.log(`WhatsApp webhook: ${messages.length} inbound message(s), ${echoes.length} outbound echo(es), ${statuses.length} status update(s)`)
  console.log('WhatsApp webhook raw body:', JSON.stringify(req.body))

  for (const message of messages) {
    withPhoneLock(message.phone, () => handleInboundMessage(message)).catch((err) => {
      console.error('Failed to process WhatsApp message:', err.message)
    })
  }
  for (const { phone, text } of echoes) {
    recordOutboundMessage(phone).catch((err) => {
      console.error('Failed to record outbound WhatsApp message:', err.message)
    })
    logMessage(phone, 'out', text).catch((err) => {
      console.error('Failed to log outbound WhatsApp message:', err.message)
    })
  }
  for (const update of statuses) {
    handleStatusUpdate(update).catch((err) => {
      console.error('Failed to record WhatsApp delivery status:', err.message)
    })
  }
})
