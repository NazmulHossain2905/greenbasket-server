import { Router } from 'express';
import { getMe } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';

const router = Router();

router.get('/me', protect, getMe);

export default router;
