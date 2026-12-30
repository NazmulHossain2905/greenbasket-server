import mongoose from 'mongoose';

// Consistent JSON responses
export const success = (res, data = null, message = 'Success', status = 200) =>
  res.status(status).json({ success: true, message, data });

export const errorResponse = (res, message = 'Something went wrong', status = 400, errors = null) =>
  res.status(status).json({ success: false, message, errors });

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

// Plain user object safe for API responses (never expose password or reset tokens)
export const publicUser = (user) => {
  const o = user?.toObject ? user.toObject({ virtuals: true }) : { ...(user || {}) };
  delete o.password;
  delete o.resetToken;
  delete o.resetTokenExpires;
  return o;
};
