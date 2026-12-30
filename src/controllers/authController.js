import { asyncHandler, success, errorResponse, publicUser } from '../utils/helpers.js';

// Get current user profile
export const getMe = asyncHandler(async (req, res) => {
  // User is already loaded by the 'protect' middleware
  if (!req.user) {
    return errorResponse(res, 'User not found', 404);
  }
  return success(res, publicUser(req.user), 'User profile retrieved successfully');
});
