/**
 * LocalPros · routes/customer.js
 * Customer-facing routes (mounted at /customer)
 */
import express from 'express';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Customer profile updates
router.post('/profile', requireAuth, async (req, res) => {
  try {
    // Profile update placeholder - integrate with account controller if needed
    return res.redirect('/customer/dashboard');
  } catch (error) {
    console.error('[routes/customer] profile update error:', error.message);
    return res.redirect('/customer/dashboard');
  }
});

// Booking creation
router.post('/bookings', requireAuth, async (req, res) => {
  try {
    // Delegate to existing booking creation logic
    return res.redirect('/jobs/new');
  } catch (error) {
    console.error('[routes/customer] bookings error:', error.message);
    return res.redirect('/customer/dashboard');
  }
});

// Payment method lookups
router.get('/payment-methods', requireAuth, async (req, res) => {
  try {
    return res.redirect('/customer/dashboard#payment-methods');
  } catch (error) {
    return res.redirect('/customer/dashboard');
  }
});

// Account settings views
router.get('/account/settings', requireAuth, async (req, res) => {
  try {
    return res.redirect('/customer/dashboard#account');
  } catch (error) {
    return res.redirect('/customer/dashboard');
  }
});

export default router;
