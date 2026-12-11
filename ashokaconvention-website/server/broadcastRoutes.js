import { Router } from 'express'
import { requireAuth, requireRole } from './auth.js'
import { listBroadcasts, getBroadcastRecipients, sendBroadcast } from './broadcasts.js'

export const broadcastRouter = Router()
// Staff and admin both work leads day-to-day - same access as the Leads page itself.
broadcastRouter.use(requireAuth, requireRole('admin', 'staff'))

broadcastRouter.get('/', async (req, res) => {
  res.json(await listBroadcasts())
})

broadcastRouter.get('/:id/recipients', async (req, res) => {
  res.json(await getBroadcastRecipients(req.params.id))
})

broadcastRouter.post('/', async (req, res) => {
  try {
    const result = await sendBroadcast({
      recipients: req.body?.recipients,
      message: req.body?.message,
      actor: req.user.email
    })
    res.status(201).json(result)
  } catch (err) {
    res.status(err.code === 'BAD_REQUEST' ? 400 : 500).json({ error: err.message })
  }
})
