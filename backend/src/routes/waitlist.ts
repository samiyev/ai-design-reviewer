import { Router, Request, Response } from 'express';
import { isDBConnected } from '../db/connection';
import { WaitlistEntry } from '../db/models';

export const waitlistRouter = Router();

// POST /waitlist — collect email for waitlist
waitlistRouter.post('/waitlist', async (req: Request, res: Response) => {
  const { email } = req.body;

  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'Email is required' });
  }

  const trimmed = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return res.status(400).json({ error: 'Invalid email format' });
  }

  try {
    if (isDBConnected()) {
      await WaitlistEntry.findOneAndUpdate(
        { email: trimmed },
        { email: trimmed, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    } else {
      // In-memory fallback for dev without MongoDB
      inMemoryWaitlist.add(trimmed);
      console.log(`[waitlist] stored in-memory: ${trimmed} (total: ${inMemoryWaitlist.size})`);
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[waitlist] Error storing email:', err);
    return res.status(500).json({ error: 'Failed to join waitlist. Please try again.' });
  }
});

// In-memory fallback for dev environments without MongoDB
const inMemoryWaitlist = new Set<string>();
