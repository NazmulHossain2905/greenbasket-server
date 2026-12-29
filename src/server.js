import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import connectDB from './config/db.js';
import { notFoundHandler, errorHandler } from './middleware/error.js';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import storeRoutes from './routes/storeRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import productRoutes from './routes/productRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import aiRoutes from './routes/aiRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 5000;

// ---------- Middleware ----------
// CORS: allow the configured frontend origin, and accept credentials (JWT cookie)
// In dev mode, also allow any localhost PORT so users on different ports can still connect
app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (like mobile apps or curl requests)
      if (!origin) return callback(null, true);
      const allowed = [
        process.env.CLIENT_URL || 'http://localhost:3000',
        /^http:\/\/localhost:\d+$/,
      ];
      const isAllowed = allowed.some((p) => {
        if (typeof p === 'string') return origin === p;
        if (p instanceof RegExp) return p.test(origin);
        return false;
      });
      if (isAllowed || process.env.NODE_ENV !== 'production') {
        // In dev: allow any localhost origin; in prod: only configured origins
        if (process.env.NODE_ENV !== 'production') {
          // Dev: also accept any http://localhost:PORT origin
          if (/^http:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
        }
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(
  express.json({
    verify: (req, res, buffer) => {
      req.rawBody = buffer;
    },
  })
);
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serve uploaded product images
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

// ---------- Routes ----------
app.get('/', (req, res) =>
  res.json({ success: true, message: 'GreenBasket API is running', docs: '/api' })
);
app.get('/api', (req, res) =>
  res.json({
    success: true,
    message: 'GreenBasket API v1',
    endpoints: [
      'POST   /api/auth/register',
      'POST   /api/auth/login',
      'POST   /api/auth/forgot-password',
      'POST   /api/auth/reset-password',
      'GET    /api/auth/me',
      'GET    /api/users/admin/overview',
      'GET    /api/users/admin/managers',
      'PATCH  /api/users/admin/managers/:id/status',
      'GET    /api/users/admin/transactions-chart',
      'GET    /api/users/manager/overview',
      'GET    /api/users/customer/overview',
      'GET    /api/users/profile',
      'PUT    /api/users/profile',
      'GET    /api/categories',
      'GET    /api/stores',
      'GET    /api/products',
      'GET    /api/products/featured',
      'GET    /api/products/offers',
      'GET    /api/products/my/store',
      'POST   /api/products',
      'PUT    /api/products/:id',
      'DELETE /api/products/:id',
      'POST   /api/upload',
      'POST   /api/orders',
      'GET    /api/orders/my',
      'PATCH  /api/orders/my/:id/cancel',
      'GET    /api/orders/store',
      'PATCH  /api/orders/:id/status',
      'GET    /api/transactions',
      'POST   /api/payments/stripe/checkout',
      'GET    /api/payments/stripe/status',
      'POST   /api/payments/stripe/webhook',
      'POST   /api/ai/chat',
    ],
  })
);

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/stores', storeRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api', orderRoutes); // /api/orders..., /api/transactions
app.use('/api', paymentRoutes); // /api/payments/stripe/...
app.use('/api/upload', uploadRoutes);
app.use('/api/ai', aiRoutes);

// ---------- Errors ----------
app.use(notFoundHandler);
app.use(errorHandler);

// ---------- Start ----------
const start = async () => {
  await connectDB();
  app.listen(PORT, () => {
    console.log(`GreenBasket server running on http://localhost:${PORT} (${process.env.NODE_ENV || 'development'})`);
  });
};

start();

export default app;
