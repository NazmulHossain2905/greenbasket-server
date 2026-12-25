import User from '../models/User.js';
import Store from '../models/Store.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

// ---------- Admin: list store managers ----------
export const getManagers = asyncHandler(async (req, res) => {
  const managers = await User.find({ role: 'storeManager' }).select('name email photo status createdAt');
  // Stores link to managers via Store.manager, so we attach each manager's store manually
  const stores = await Store.find({}).select('name slug manager');
  const withStore = managers.map((m) => {
    const store = stores.find((s) => String(s.manager) === String(m._id));
    return { ...m.toObject(), store: store ? { _id: store._id, name: store.name, slug: store.slug } : null };
  });
  return success(res, withStore, 'Store managers fetched');
});

// ---------- Admin: activate / deactivate a store manager ----------
export const toggleManagerStatus = asyncHandler(async (req, res) => {
  const { status } = req.body; // 'active' | 'inactive'
  if (!['active', 'inactive'].includes(status)) return errorResponse(res, 'Status must be active or inactive', 400);

  const manager = await User.findOne({ _id: req.params.id, role: 'storeManager' });
  if (!manager) return errorResponse(res, 'Store manager not found', 404);

  manager.status = status;
  await manager.save();
  return success(res, manager, `Manager account ${status === 'active' ? 'activated' : 'deactivated'} successfully`);
});

// ---------- Admin: overview stats (aggregation) ----------
export const adminOverview = asyncHandler(async (req, res) => {
  const [totalCustomers] = await User.aggregate([
    { $match: { role: 'customer' } },
    { $count: 'count' },
  ]);
  const [totalManagers] = await User.aggregate([
    { $match: { role: 'storeManager' } },
    { $count: 'count' },
  ]);
  const [totalStores] = await Store.aggregate([{ $count: 'count' }]);
  const [totalProducts] = await Product.aggregate([{ $count: 'count' }]);

  const orderStats = await Order.aggregate([
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        pendingOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'pending'] }, 1, 0] } },
        deliveredOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, 1, 0] } },
        totalRevenue: {
          $sum: {
            $cond: [
              { $eq: ['$paymentStatus', 'Paid'] },
              '$totalAmount',
              0,
            ],
          },
        },
      },
    },
  ]);

  const stats = {
    totalCustomers: totalCustomers?.count || 0,
    totalStoreManagers: totalManagers?.count || 0,
    totalStores: totalStores?.count || 0,
    totalProducts: totalProducts?.count || 0,
    totalOrders: orderStats[0]?.totalOrders || 0,
    pendingOrders: orderStats[0]?.pendingOrders || 0,
    deliveredOrders: orderStats[0]?.deliveredOrders || 0,
    totalRevenue: orderStats[0]?.totalRevenue || 0,
  };
  return success(res, stats, 'Admin overview statistics');
});

// ---------- Profile: view / update (any logged-in role) ----------
export const getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('-password -resetToken -resetTokenExpires');
  if (!user) return errorResponse(res, 'User not found', 404);
  return success(res, user, 'Profile fetched');
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { name, photo, phone, address } = req.body;
  const user = await User.findById(req.user._id);
  if (!user) return errorResponse(res, 'User not found', 404);

  if (name !== undefined) user.name = name;
  if (photo !== undefined) user.photo = photo;
  if (phone !== undefined) user.phone = phone;
  if (address !== undefined) user.address = address;
  await user.save();

  return success(res, user, 'Profile updated successfully');
});
