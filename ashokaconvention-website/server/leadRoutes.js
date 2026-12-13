import { Router } from 'express'
import { requireAuth, requireRole } from './auth.js'
import { listLeads, assignLead, markLeadLost, setLeadHall, setBroadcastMark, setLeadClassification, normalizePhone } from './whatsappLeads.js'
import { listMessages } from './whatsappMessages.js'
import { listEvents } from './events.js'

export const leadRouter = Router()
// Staff and admin both work leads day-to-day - guests never see this.
leadRouter.use(requireAuth, requireRole('admin', 'staff'))

// A lead counts as "won" the same way the conversion report does - its
// phone matches an actual booking - rather than a separate hand-clicked
// flag, so this table never disagrees with what that report counts.
async function listLeadsWithStatus() {
  const [leads, events] = await Promise.all([listLeads(), listEvents()])
  const bookedPhones = new Set(events.map((e) => normalizePhone(e.customerMobile)).filter(Boolean))
  return leads.map((l) => ({ ...l, converted: bookedPhones.has(normalizePhone(l.phone)) }))
}

leadRouter.get('/', async (req, res) => {
  res.json(await listLeadsWithStatus())
})

leadRouter.get('/:phone/messages', async (req, res) => {
  res.json(await listMessages(req.params.phone))
})

leadRouter.put('/:phone/assign', async (req, res) => {
  try {
    await assignLead(req.params.phone, req.user.email)
    res.json(await listLeadsWithStatus())
  } catch {
    res.status(404).json({ error: 'Lead not found' })
  }
})

// Batch, not per-phone (/:phone/...) - "select all visible" on the Leads
// page marks/unmarks many at once, and doing that as one UPDATE instead of
// N round trips keeps it from lagging on a big filtered page.
leadRouter.put('/broadcast-mark', async (req, res) => {
  try {
    await setBroadcastMark(req.body?.phones, req.body?.marked)
    res.json(await listLeadsWithStatus())
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

leadRouter.put('/:phone/hall', async (req, res) => {
  try {
    await setLeadHall(req.params.phone, req.body?.hall || '')
    res.json(await listLeadsWithStatus())
  } catch (err) {
    if (err.message === 'Lead not found') return res.status(404).json({ error: err.message })
    res.status(err.code === 'BAD_REQUEST' ? 400 : 500).json({ error: err.message })
  }
})

leadRouter.put('/:phone/classification', async (req, res) => {
  try {
    await setLeadClassification(req.params.phone, req.body?.classification)
    res.json(await listLeadsWithStatus())
  } catch {
    res.status(404).json({ error: 'Lead not found' })
  }
})

leadRouter.put('/:phone/lost', async (req, res) => {
  const { reason } = req.body
  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'A reason is required to mark a lead as not closed' })
  }
  try {
    await markLeadLost(req.params.phone, reason.trim())
    res.json(await listLeadsWithStatus())
  } catch {
    res.status(404).json({ error: 'Lead not found' })
  }
})
