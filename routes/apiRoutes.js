/**
 * LocalPros · routes/apiRoutes.js
 * JSON API routes (all under /api).
 */
import express from 'express';
import { search } from '../controllers/searchController.js';
import { searchLimiter } from '../middleware/security.js';

const router = express.Router();

// GET /api/search?category=&lat=&lng=&radius= — PostGIS provider search.
router.get('/search', searchLimiter, search);

export default router;