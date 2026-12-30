import { Router } from 'express';
import {
  getManagers,
  approveManager,
  rejectManager,
  toggleManagerStatus,
  getProfile,
  updateProfile,
} from '../controllers/userController.js';
import {
  adminOverviewStats,
  adminTransactionsChart,
  managerOverview,
  customerOverview,
} from '../controllers/dashboardController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();

// Admin
router.get('/admin/managers', protect, allowRoles('admin'), getManagers);
router.patch('/admin/managers/:id/approve', protect, allowRoles('admin'), approveManager);
router.patch('/admin/managers/:id/reject', protect, allowRoles('admin'), rejectManager);
router.patch('/admin/managers/:id/status', protect, allowRoles('admin'), toggleManagerStatus);
router.get('/admin/overview', protect, allowRoles('admin'), adminOverviewStats);
router.get('/admin/transactions-chart', protect, allowRoles('admin'), adminTransactionsChart);

// Store Manager
router.get('/manager/overview', protect, allowRoles('storeManager'), managerOverview);

// Customer
router.get('/customer/overview', protect, allowRoles('customer'), customerOverview);

// Profile (any authenticated user)
router.get('/profile', protect, getProfile);
router.put('/profile', protect, updateProfile);

export default router;
