import { Router } from 'express';
import multer from 'multer';
import { uploadImage } from '../controllers/uploadController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const upload = multer({
  storage: multer.memoryStorage(), // keep file in memory -> send buffer to ImgBB
  limits: { fileSize: 5 * 1024 * 1024 },
});

const router = Router();
// Any authenticated role may upload an image (customers use it for their profile photo).
router.post('/', protect, upload.single('image'), uploadImage);

export default router;
