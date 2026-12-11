import { Router } from 'express'
import { requireAuth, requireRole } from './auth.js'
import { listLeads, assignLead, markLeadLost, setLeadHall, setBroadcastMark } from './whatsappLeads.js'
import { listMessages } from './whatsappMessages.js'

export const leadRouter = Router()
// Staff and admin both work leads day-to-day - guests never see this.
leadRouter.use(requireAuth, requireRole('admin', 'staff'))

leadRouter.get('/', async (req, res) => {
  res.json(await listLeads())
})

leadRouter.get('/:phone/messages', async (req, res) => {
  res.json(await listMessages(req.params.phone))
})

leadRouter.put('/:phone/assign', async (req, res) => {
  try {
    await assignLead(req.params.phone, req.user.email)
    res.json(await listLeads())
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
    res.json(await listLeads())
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

leadRouter.put('/:phone/hall', async (req, res) => {
  try {
    await setLeadHall(req.params.phone, req.body?.hall || '')
    res.json(await listLeads())
  } catch (err) {
    if (err.message === 'Lead not found') return res.status(404).json({ error: err.message })
    res.status(err.code === 'BAD_REQUEST' ? 400 : 500).json({ error: err.message })
  }
})

leadRouter.put('/:phone/lost', async (req, res) => {
  const { reason } = req.body
  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'A reason is required to mark a lead as not closed' })
  }
  try {
    await markLeadLost(req.params.phone, reason.trim())
    res.json(await listLeads())
  } catch {
    res.status(404).json({ error: 'Lead not found' })
  }
})
