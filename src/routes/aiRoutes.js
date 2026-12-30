import { Router } from 'express';
import { aiChat, aiRateLimit } from '../controllers/aiController.js';
import { protect } from '../middleware/auth.js';

const router = Router();
// Grocery assistant is a customer feature: authenticated + rate-limited so the
// Gemini API key cannot be used as a free public proxy.
router.post('/chat', protect, aiRateLimit, aiChat);

export default router;
