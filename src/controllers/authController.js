import User from '../models/User.js';
import { success, errorResponse } from '../utils/helpers.js';
import { asyncHandler } from '../middleware/error.js';

// Get current user profile
export const getMe = asyncHandler(async (req, res) => {
  // User is already loaded by the 'protect' middleware
  if (!req.user) {
    return errorResponse(res, 'User not found', 404);
  }
  return success(res, req.user, 'User profile retrieved successfully');
});
