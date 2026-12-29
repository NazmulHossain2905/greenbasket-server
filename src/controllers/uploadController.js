import fs from 'fs';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';
import { uploadImageToImgBB, ImgBBError } from '../services/imgbbService.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

// POST /api/upload (multipart form-data, field "image")
// Forwards the file to ImgBB and returns the hosted URL (never touches local disk).
export const uploadImage = asyncHandler(async (req, res) => {
  if (!req.file) return errorResponse(res, 'No image file received (expected multipart field "image")', 400);

  if (!ALLOWED_TYPES.has(req.file.mimetype)) {
    return errorResponse(res, 'Only JPG, PNG, WEBP or GIF images are allowed', 400);
  }
  if (req.file.size > MAX_FILE_SIZE) {
    return errorResponse(res, 'Image must be smaller than 5MB', 400);
  }

  try {
    const hosted = await uploadImageToImgBB(req.file.buffer, req.file.originalname);
    return success(
      res,
      {
        url: hosted.url,
        displayUrl: hosted.displayUrl,
        thumbUrl: hosted.thumbUrl,
        hosted: hosted.hosted,
      },
      'Image uploaded successfully',
      201
    );
  } catch (err) {
    if (err instanceof ImgBBError) {
      return errorResponse(res, err.message, err.status);
    }
    // Fallback for anything unexpected — clean up any temp file Multer wrote.
    if (req.file.path && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
    }
    return errorResponse(res, 'Could not upload the image. Please try again.', 502);
  }
});
