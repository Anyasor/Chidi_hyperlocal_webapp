/**
 * LocalPros · routes/jobs.js
 * Shared transactional logic between customers and service professionals (mounted at /jobs)
 */
import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { acceptJob } from '../controllers/providerController.js';
import { createJob } from '../controllers/jobController.js';

const router = express.Router();

// Lead acceptance workflow
router.post('/:id/accept', requireRole('provider'), acceptJob);

// Job status updates and stage progressions
router.post('/:id/status', requireRole('provider'), async (req, res, next) => {
  try {
    // Delegate to provider controller logic if available
    const { updateJobStatus } = await import('../controllers/providerController.js');
    return updateJobStatus(req, res, next);
  } catch (error) {
    return next(error);
  }
});

// Messaging and thread interactions related to active bookings
router.get('/:id/messages', requireAuth, async (req, res) => {
  try {
    return res.redirect('/messages');
  } catch (error) {
    return res.redirect('/messages');
  }
});

router.post('/:id/messages', requireAuth, async (req, res) => {
  try {
    return res.redirect('/messages');
  } catch (error) {
    return res.redirect('/messages');
  }
});

export default router;
