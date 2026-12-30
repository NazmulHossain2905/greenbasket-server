import { createRemoteJWKSet, jwtVerify } from 'jose';
import User from '../models/User.js';
import { errorResponse } from '../utils/helpers.js';

// BetterAuth (hosted in greenbasket-client) signs short-lived JWTs and publishes
// its public keys at /api/auth/jwks. Verify with JWKS — no shared secret and no
// BetterAuth runtime on the Express server.
const BETTER_AUTH_URL = process.env.BETTER_AUTH_URL || process.env.CLIENT_URL || 'http://localhost:3000';
const JWKS = createRemoteJWKSet(new URL('/api/auth/jwks', BETTER_AUTH_URL));

export const protect = async (req, res, next) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return errorResponse(res, 'Not authorized, no token provided', 401);
  }
  const token = header.slice(7).trim();
  if (!token) return errorResponse(res, 'Not authorized, no token provided', 401);

  try {
    const { payload } = await jwtVerify(token, JWKS);
    const userId = payload.sub;
    if (!userId) return errorResponse(res, 'Not authorized, invalid token', 401);

    // Always load fresh user state from MongoDB; role/approval/status are never
    // trusted from the JWT payload or request body.
    const user = await User.findById(userId);
    if (!user) return errorResponse(res, 'User no longer exists', 401);
    // BetterAuth inserts users directly (no Mongoose defaults), so `status` may
    // be absent for client-registered users — only block when explicitly inactive.
    if (user.status === 'inactive' || user.isActive === false) {
      return errorResponse(res, 'Your account has been deactivated. Contact the administrator.', 403);
    }
    if (user.role === 'storeManager' && user.managerStatus !== 'approved') {
      return errorResponse(res, 'Your store manager account is pending admin approval and store assignment.', 403);
    }

    req.user = user;
    next();
  } catch {
    return errorResponse(res, 'Not authorized, invalid or expired token', 401);
  }
};

// allowRoles('admin', 'storeManager') -> middleware factory
export const allowRoles = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return errorResponse(res, 'Access denied: insufficient permissions', 403);
  }
  next();
};
