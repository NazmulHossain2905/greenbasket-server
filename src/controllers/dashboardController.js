import User from '../models/User.js';
import Store from '../models/Store.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Transaction from '../models/Transaction.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

// =========================================================
// Challenge 3: all statistics below are computed with MongoDB
// aggregation pipelines from real database records.
// =========================================================

// ---------- Store Manager: overview statistics ----------
export const managerOverview = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);

  const productStats = await Product.aggregate([
    { $match: { store: store._id } },
    {
      $group: {
        _id: null,
        totalProducts: { $sum: 1 },
        availableProducts: { $sum: { $cond: [{ $gt: ['$stock', 0] }, 1, 0] } },
        lowStockProducts: { $sum: { $cond: [{ $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', 10] }] }, 1, 0] } },
        outOfStockProducts: { $sum: { $cond: [{ $lte: ['$stock', 0] }, 1, 0] } },
      },
    },
  ]);

  const orderStats = await Order.aggregate([
    { $match: { store: store._id } },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        pendingOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'pending'] }, 1, 0] } },
        completedOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, 1, 0] } },
        totalSales: {
          $sum: { $cond: [{ $in: ['$orderStatus', ['delivered', 'out-for-delivery', 'ready']] }, '$totalAmount', 0] },
        },
      },
    },
  ]);

  const salesByDay = await Order.aggregate([
    { $match: { store: store._id, orderStatus: { $ne: 'cancelled' } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        sales: { $sum: '$totalAmount' },
        orders: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 14 },
    { $project: { _id: 0, date: '$_id', sales: 1, orders: 1 } },
  ]);

  const topProducts = await Order.aggregate([
    { $match: { store: store._id, orderStatus: { $ne: 'cancelled' } } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.name',
        sold: { $sum: '$items.quantity' },
        revenue: { $sum: '$items.lineTotal' },
      },
    },
    { $sort: { sold: -1 } },
    { $limit: 5 },
    { $project: { _id: 0, name: '$_id', sold: 1, revenue: 1 } },
  ]);

  return success(
    res,
    {
      store,
      stats: {
        totalProducts: productStats[0]?.totalProducts || 0,
        availableProducts: productStats[0]?.availableProducts || 0,
        lowStockProducts: productStats[0]?.lowStockProducts || 0,
        outOfStockProducts: productStats[0]?.outOfStockProducts || 0,
        totalOrders: orderStats[0]?.totalOrders || 0,
        pendingOrders: orderStats[0]?.pendingOrders || 0,
        completedOrders: orderStats[0]?.completedOrders || 0,
        totalSales: orderStats[0]?.totalSales || 0,
      },
      salesByDay,
      topProducts,
    },
    'Manager overview statistics'
  );
});

// ---------- Customer: overview statistics ----------
export const customerOverview = asyncHandler(async (req, res) => {
  const stats = await Order.aggregate([
    { $match: { customer: req.user._id } },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        pendingOrders: {
          $sum: { $cond: [{ $in: ['$orderStatus', ['pending', 'confirmed', 'ready', 'out-for-delivery']] }, 1, 0] },
        },
        completedOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, 1, 0] } },
        cancelledOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'cancelled'] }, 1, 0] } },
        totalSpent: { $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, '$totalAmount', 0] } },
      },
    },
  ]);

  const ordersByStatus = await Order.aggregate([
    { $match: { customer: req.user._id } },
    { $group: { _id: '$orderStatus', count: { $sum: 1 } } },
    { $project: { _id: 0, status: '$_id', count: 1 } },
  ]);

  const recentOrders = await Order.find({ customer: req.user._id })
    .populate('store', 'name')
    .sort({ createdAt: -1 })
    .limit(5);

  return success(
    res,
    {
      stats: {
        totalOrders: stats[0]?.totalOrders || 0,
        pendingOrders: stats[0]?.pendingOrders || 0,
        completedOrders: stats[0]?.completedOrders || 0,
        cancelledOrders: stats[0]?.cancelledOrders || 0,
        totalSpent: stats[0]?.totalSpent || 0,
      },
      ordersByStatus,
      recentOrders,
    },
    'Customer overview statistics'
  );
});

// ---------- Admin: overview statistics ----------
export const adminOverviewStats = asyncHandler(async (req, res) => {
  const usersByRole = await User.aggregate([
    { $group: { _id: '$role', count: { $sum: 1 } } },
    { $project: { _id: 0, role: '$_id', count: 1 } },
  ]);
  const roleCount = (role) => usersByRole.find((r) => r.role === role)?.count || 0;

  const [totalStores] = await Store.aggregate([{ $count: 'count' }]);
  const [totalProducts] = await Product.aggregate([{ $count: 'count' }]);

  const orderStats = await Order.aggregate([
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        pendingOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'pending'] }, 1, 0] } },
        deliveredOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, 1, 0] } },
        totalRevenue: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'Paid'] }, '$totalAmount', 0] } },
      },
    },
  ]);

  const ordersByDay = await Order.aggregate([
    { $match: { orderStatus: { $ne: 'cancelled' } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        orders: { $sum: 1 },
        revenue: { $sum: '$totalAmount' },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 14 },
    { $project: { _id: 0, date: '$_id', orders: 1, revenue: 1 } },
  ]);

  const revenueByStore = await Order.aggregate([
    { $match: { paymentStatus: 'Paid' } },
    {
      $group: {
        _id: '$store',
        revenue: { $sum: '$totalAmount' },
        orders: { $sum: 1 },
      },
    },
    { $lookup: { from: 'stores', localField: '_id', foreignField: '_id', as: 'storeInfo' } },
    { $unwind: '$storeInfo' },
    { $project: { _id: 0, store: '$storeInfo.name', revenue: 1, orders: 1 } },
    { $sort: { revenue: -1 } },
    { $limit: 6 },
  ]);

  return success(
    res,
    {
      stats: {
        totalCustomers: roleCount('customer'),
        totalStoreManagers: roleCount('storeManager'),
        totalStores: totalStores?.count || 0,
        totalProducts: totalProducts?.count || 0,
        totalOrders: orderStats[0]?.totalOrders || 0,
        pendingOrders: orderStats[0]?.pendingOrders || 0,
        deliveredOrders: orderStats[0]?.deliveredOrders || 0,
        totalRevenue: orderStats[0]?.totalRevenue || 0,
      },
      ordersByDay,
      revenueByStore,
    },
    'Admin overview statistics'
  );
});

// ---------- Admin: transaction volume by payment method (for charts) ----------
export const adminTransactionsChart = asyncHandler(async (req, res) => {
  const byStatus = await Transaction.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    { $project: { _id: 0, status: '$_id', count: 1, amount: 1 } },
  ]);
  const byMethod = await Transaction.aggregate([
    { $match: { status: 'Paid' } },
    { $group: { _id: '$method', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    { $project: { _id: 0, method: '$_id', amount: 1, count: 1 } },
  ]);
  return success(res, { byStatus, byMethod }, 'Transaction chart data');
});
