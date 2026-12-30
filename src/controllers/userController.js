import User from '../models/User.js';
import Store from '../models/Store.js';
import { asyncHandler, success, errorResponse, publicUser, isValidObjectId } from '../utils/helpers.js';
import { createStoreForManager } from '../utils/storeHelpers.js';
import { approveManagerSchema, validate } from '../validators/orderValidator.js';

// ---------- Admin: list store managers ----------
export const getManagers = asyncHandler(async (req, res) => {
  const managers = await User.find({ role: 'storeManager' })
    .select('name email photo status managerStatus isActive phone createdAt')
    .sort({ createdAt: -1 });
  // Stores link to managers via Store.manager, so we attach each manager's store manually
  const stores = await Store.find({}).select('name slug address phone manager');
  const withStore = managers.map((m) => {
    const store = stores.find((s) => String(s.manager) === String(m._id));
    return { ...m.toObject(), store: store ? { _id: store._id, name: store.name, slug: store.slug } : null };
  });
  return success(res, withStore, 'Store managers fetched');
});

// ---------- Admin: approve a pending manager and assign a store ----------
// Body: { storeId } to claim an existing unassigned store, or { newStoreName } to
// create a new store for the manager (optionally with address / phone).
export const approveManager = asyncHandler(async (req, res) => {
  const { storeId, newStoreName, storeAddress, storePhone } = validate(approveManagerSchema, req.body);
  if (!isValidObjectId(req.params.id)) return errorResponse(res, 'Invalid manager id', 400);

  const manager = await User.findOne({ _id: req.params.id, role: 'storeManager' });
  if (!manager) return errorResponse(res, 'Store manager not found', 404);
  if (manager.managerStatus === 'approved' && manager.assignedStore) {
    return errorResponse(res, 'This manager is already approved and has an assigned store', 400);
  }

  let store;
  if (storeId) {
    store = await Store.findById(storeId);
    if (!store) return errorResponse(res, 'Selected store not found', 404);
    if (store.manager && String(store.manager) !== String(manager._id)) {
      return errorResponse(res, 'This store already has another manager assigned', 409);
    }
    if (storeAddress) store.address = storeAddress;
    if (storePhone) store.phone = storePhone;
    if (!store.manager) store.manager = manager._id;
    await store.save();
  } else {
    // Creates a store (unique name/slug) already linked to this manager
    store = await createStoreForManager(manager._id, newStoreName);
    store.address = storeAddress || '';
    store.phone = storePhone || '';
    await store.save();
  }

  manager.managerStatus = 'approved';
  manager.status = 'active';
  manager.isActive = true;
  manager.assignedStore = store._id;
  await manager.save();

  return success(res, { manager: publicUser(manager), store }, 'Manager approved and store assigned successfully');
});

// ---------- Admin: reject a pending manager application ----------
export const rejectManager = asyncHandler(async (req, res) => {
  if (!isValidObjectId(req.params.id)) return errorResponse(res, 'Invalid manager id', 400);
  const manager = await User.findOne({ _id: req.params.id, role: 'storeManager' });
  if (!manager) return errorResponse(res, 'Store manager not found', 404);
  if (manager.managerStatus !== 'pending') {
    return errorResponse(res, 'Only pending managers can be rejected', 400);
  }
  manager.managerStatus = 'rejected';
  manager.isActive = false;
  await manager.save();
  return success(res, publicUser(manager), 'Manager application rejected');
});

// ---------- Admin: activate / deactivate a store manager ----------
export const toggleManagerStatus = asyncHandler(async (req, res) => {
  const { status } = req.body; // 'active' | 'inactive'
  if (!['active', 'inactive'].includes(status)) return errorResponse(res, 'Status must be active or inactive', 400);
  if (!isValidObjectId(req.params.id)) return errorResponse(res, 'Invalid manager id', 400);

  const manager = await User.findOne({ _id: req.params.id, role: 'storeManager' });
  if (!manager) return errorResponse(res, 'Store manager not found', 404);
  if (manager.managerStatus === 'pending') {
    return errorResponse(res, 'Approve this manager and assign a store first', 400);
  }

  // Keep `status` and `isActive` in sync — the auth middleware checks both.
  manager.status = status;
  manager.isActive = status === 'active';
  await manager.save();
  return success(res, publicUser(manager), `Manager account ${status === 'active' ? 'activated' : 'deactivated'} successfully`);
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

  return success(res, publicUser(user), 'Profile updated successfully');
});
