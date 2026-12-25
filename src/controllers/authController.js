import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User.js';
import Store from '../models/Store.js';
import { createStoreForManager } from '../utils/storeHelpers.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

const JWT_SECRET = () => process.env.JWT_SECRET;
const JWT_EXPIRES = () => process.env.JWT_EXPIRES_IN || '7d';

const sanitizeUser = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  photo: u.photo,
  role: u.role,
  status: u.status,
  provider: u.provider,
  createdAt: u.createdAt,
});

// ---------- Registration ----------
export const register = asyncHandler(async (req, res) => {
  const { name, email, password, photo, role } = req.body;

  if (!name || !email || !password) return errorResponse(res, 'Name, email and password are required', 400);
  const emailOk = /^\S+@\S+\.\S+$/.test(email);
  if (!emailOk) return errorResponse(res, 'Please provide a valid email address', 400);

  // Password policy (checked on the backend too, mirrored in the frontend form)
  const errors = [];
  if (password.length < 6) errors.push('Password must be at least 6 characters long');
  if (!/[A-Z]/.test(password)) errors.push('Password must contain at least one uppercase letter');
  if (!/[a-z]/.test(password)) errors.push('Password must contain at least one lowercase letter');
  if (errors.length) return errorResponse(res, 'Password does not meet the requirements', 400, errors);

  const exists = await User.findOne({ email: email.toLowerCase() });
  if (exists) return errorResponse(res, 'An account with this email already exists', 409);

  const finalRole = ['customer', 'storeManager'].includes(role) ? role : 'customer';

  const user = await User.create({
    name,
    email: email.toLowerCase(),
    password: await bcrypt.hash(password, 10),
    photo: photo || '',
    role: finalRole,
  });

  // Auto-create a store for a new store manager
  if (finalRole === 'storeManager') {
    await createStoreForManager(user._id, req.body.storeName);
  }

  return success(res, null, 'Registration successful. Please log in.', 201);
});

// ---------- Login ----------
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return errorResponse(res, 'Email and password are required', 400);

  const user = await User.findOne({ email: String(email).toLowerCase() });
  if (!user || !user.password) return errorResponse(res, 'Invalid email or password', 401);

  const match = await bcrypt.compare(password, user.password);
  if (!match) return errorResponse(res, 'Invalid email or password', 401);

  if (user.status !== 'active') return errorResponse(res, 'Your account has been deactivated. Contact the administrator.', 403);

  const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET(), { expiresIn: JWT_EXPIRES() });
  setAuthCookie(res, token);
  return success(res, { token, user: sanitizeUser(user) }, 'Login successful');
});

// Set httpOnly cookie (secure token storage for browser clients)
// Dev (localhost:3000 -> localhost:5000): same-site, so Lax works over HTTP.
// Production (different domains): None + Secure required for cross-site requests.
const setAuthCookie = (res, token) => {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('gb_token', token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
};

// ---------- Me ----------
export const getMe = asyncHandler(async (req, res) => {
  const user = req.user;
  let store = null;
  if (user.role === 'storeManager') {
    store = await Store.findOne({ manager: user._id });
  }
  return success(res, { user: sanitizeUser(user), store }, 'Current user');
});

// ---------- Forgot password ----------
// Simplified flow for this assignment: returns a reset token directly in the
// response (no email service configured). The token is stored hashed on the user.
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) return errorResponse(res, 'Email is required', 400);

  const user = await User.findOne({ email: String(email).toLowerCase() });
  const generic = { success: true, message: 'If an account exists for this email, a reset code has been generated.' };
  if (!user || user.provider === 'google') return res.status(200).json(generic);

  const raw = crypto.randomBytes(4).toString('hex');
  user.resetToken = await bcrypt.hash(raw, 8);
  user.resetTokenExpires = new Date(Date.now() + 10 * 60 * 1000);
  await user.save();

  return success(res, { resetCode: raw }, 'Reset code generated (dev mode: shown here because no email service is configured)', 200);
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { email, code, newPassword } = req.body;
  if (!email || !code || !newPassword) return errorResponse(res, 'Email, code and new password are required', 400);

  const errors = [];
  if (newPassword.length < 6) errors.push('Password must be at least 6 characters long');
  if (!/[A-Z]/.test(newPassword)) errors.push('Password must contain at least one uppercase letter');
  if (!/[a-z]/.test(newPassword)) errors.push('Password must contain at least one lowercase letter');
  if (errors.length) return errorResponse(res, 'Password does not meet the requirements', 400, errors);

  const user = await User.findOne({ email: String(email).toLowerCase() });
  if (!user || !user.resetToken || !user.resetTokenExpires || user.resetTokenExpires < new Date()) {
    return errorResponse(res, 'Reset code is invalid or has expired', 400);
  }
  const match = await bcrypt.compare(String(code).trim(), user.resetToken);
  if (!match) return errorResponse(res, 'Reset code is invalid or has expired', 400);

  user.password = await bcrypt.hash(newPassword, 10);
  user.resetToken = null;
  user.resetTokenExpires = null;
  await user.save();

  return success(res, null, 'Password reset successful. Please log in with your new password.');
});

// ---------- Google OAuth (simplified server-side flow) ----------
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// Frontend sends the Google ID token after the browser flow; backend verifies it.
export const googleLogin = asyncHandler(async (req, res) => {
  const { idToken } = req.body;
  if (!idToken) return errorResponse(res, 'Google ID token is required', 400);

  let payload;
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
    payload = ticket.getPayload();
  } catch (e) {
    return errorResponse(res, 'Google sign-in could not be verified. Check GOOGLE_CLIENT_ID configuration.', 401);
  }
  if (!payload || !payload.email) return errorResponse(res, 'Invalid Google token', 401);

  let user = await User.findOne({ email: payload.email.toLowerCase() });
  if (!user) {
    // Google users register as customers by default
    user = await User.create({
      name: payload.name || 'Google User',
      email: payload.email.toLowerCase(),
      photo: payload.picture || '',
      password: null,
      provider: 'google',
      role: 'customer',
    });
  }
  if (user.status !== 'active') return errorResponse(res, 'Your account has been deactivated. Contact the administrator.', 403);

  const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET(), { expiresIn: JWT_EXPIRES() });
  setAuthCookie(res, token);
  return success(res, { token, user: sanitizeUser(user) }, 'Login with Google successful');
});

// ---------- Logout ----------
export const logout = asyncHandler(async (req, res) => {
  res.clearCookie('gb_token');
  return success(res, null, 'Logged out successfully');
});
