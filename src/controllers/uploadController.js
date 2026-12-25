import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// POST /api/upload (multipart form-data, field "image")
// Saves the file locally and returns its public URL (/uploads/<filename>).
export const uploadImage = asyncHandler(async (req, res) => {
  if (!req.file) return errorResponse(res, 'No image file received (expected multipart field "image")', 400);

  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (!allowed.includes(req.file.mimetype)) {
    fs.unlinkSync(req.file.path);
    return errorResponse(res, 'Only JPG, PNG, WEBP or GIF images are allowed', 400);
  }
  if (req.file.size > 5 * 1024 * 1024) {
    fs.unlinkSync(req.file.path);
    return errorResponse(res, 'Image must be smaller than 5MB', 400);
  }

  const url = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
  return success(res, { url, filename: req.file.filename }, 'Image uploaded successfully', 201);
});
