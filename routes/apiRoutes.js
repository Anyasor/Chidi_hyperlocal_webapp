/**
 * LocalPros · routes/apiRoutes.js
 * JSON API routes (all under /api).
 */
import express from 'express';
import { search } from '../controllers/searchController.js';

const router = express.Router();

// GET /api/search?category=&lat=&lng=&radius= — PostGIS provider search.
router.get('/search', search);

export default router;