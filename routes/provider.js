/**
 * LocalPros · routes/provider.js
 * Provider-facing routes (mounted at /provider)
 */
import express from 'express';
import { requireRole } from '../middleware/auth.js';
import {
  acceptJob,
  declineLead,
  updateJobStatus,
  updateServiceArea,
} from '../controllers/providerController.js';

const router = express.Router();
const providerOnly = requireRole('provider');

// Provider verification status & profile strength management
router.get('/verification', providerOnly, async (req, res) => {
  try {
    return res.redirect('/provider/dashboard#profile');
  } catch (error) {
    return res.redirect('/provider/dashboard');
  }
});

// Service area and radius adjustments
router.post('/service-area', providerOnly, updateServiceArea);
router.post('/service-area/update', providerOnly, updateServiceArea);

// Online/offline toggle state updates
router.post('/status/online', providerOnly, async (req, res) => {
  try {
    const isOnline = req.body && req.body.online !== undefined ? req.body.online : true;
    // Placeholder - could update provider online status
    if ((req.xhr) || (req.accepts && req.accepts('json') && !req.accepts('html'))) {
      return res.json({ ok: true, isOnline });
    }
    return res.redirect('/provider/dashboard');
  } catch (error) {
    if ((req.xhr) || (req.accepts && req.accepts('json') && !req.accepts('html'))) {
      return res.status(500).json({ error: 'Could not update status.' });
    }
    return res.redirect('/provider/dashboard');
  }
});

export default router;
