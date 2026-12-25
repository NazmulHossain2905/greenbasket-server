import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { errorResponse } from '../utils/helpers.js';

// Reads the JWT from the Authorization: Bearer <token> header,
// or from the httpOnly gb_token cookie, and attaches req.user.
export const protect = async (req, res, next) => {
  try {
    let token = null;
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) token = header.split(' ')[1];
    if (!token && req.cookies && req.cookies.gb_token) token = req.cookies.gb_token;

    if (!token) return errorResponse(res, 'Not authorized, no token provided', 401);

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) return errorResponse(res, 'User no longer exists', 401);
    if (user.status !== 'active') return errorResponse(res, 'Your account has been deactivated. Contact the administrator.', 403);

    req.user = user;
    next();
  } catch (error) {
    const msg = error.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Not authorized, invalid token';
    return errorResponse(res, msg, 401);
  }
};

// allowRoles('admin', 'storeManager') -> middleware factory
export const allowRoles = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return errorResponse(res, 'Access denied: insufficient permissions', 403);
  }
  next();
};
