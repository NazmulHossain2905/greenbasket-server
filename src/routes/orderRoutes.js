import { Router } from 'express';
import {
  createOrder,
  paymentSuccess,
  paymentFail,
  paymentCancel,
  paymentIPN,
  getMyOrders,
  cancelMyOrder,
  getStoreOrders,
  updateOrderStatus,
  getTransactions,
} from '../controllers/orderController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();

// Payment callbacks (called by SSLCommerz, no auth)
router.post('/payments/success', paymentSuccess);
router.post('/payments/fail', paymentFail);
router.post('/payments/cancel', paymentCancel);
router.post('/payments/ipn', paymentIPN);

// Customer
router.post('/orders', protect, allowRoles('customer'), createOrder);
router.get('/orders/my', protect, allowRoles('customer'), getMyOrders);
router.patch('/orders/my/:id/cancel', protect, allowRoles('customer'), cancelMyOrder);

// Store Manager
router.get('/orders/store', protect, allowRoles('storeManager'), getStoreOrders);
router.patch('/orders/:id/status', protect, allowRoles('storeManager'), updateOrderStatus);

// Admin
router.get('/transactions', protect, allowRoles('admin'), getTransactions);

export default router;
