import Store from '../models/Store.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

// ---------- Public: all stores ----------
export const getStores = asyncHandler(async (req, res) => {
  const stores = await Store.find()
    .populate('manager', 'name email photo')
    .sort({ createdAt: -1 });
  return success(res, stores, 'Stores fetched');
});

// ---------- Public: single store ----------
export const getStoreById = asyncHandler(async (req, res) => {
  const store = await Store.findById(req.params.id).populate('manager', 'name email photo');
  if (!store) return errorResponse(res, 'Store not found', 404);
  return success(res, store, 'Store fetched');
});

// ---------- Admin ----------
export const createStore = asyncHandler(async (req, res) => {
  const { name, logo, address, phone, manager } = req.body;
  if (!name) return errorResponse(res, 'Store name is required', 400);
  const slug =
    name.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-') +
    '-' +
    Math.random().toString(36).slice(2, 7);
  const exists = await Store.findOne({ name });
  if (exists) return errorResponse(res, 'A store with this name already exists', 409);
  const store = await Store.create({ name, slug, logo, address, phone, manager: manager || null });
  return success(res, store, 'Store created successfully', 201);
});

export const updateStore = asyncHandler(async (req, res) => {
  const store = await Store.findById(req.params.id);
  if (!store) return errorResponse(res, 'Store not found', 404);
  const { name, logo, address, phone, manager } = req.body;
  if (name) store.name = name;
  if (logo !== undefined) store.logo = logo;
  if (address !== undefined) store.address = address;
  if (phone !== undefined) store.phone = phone;
  if (manager !== undefined) store.manager = manager;
  await store.save();
  return success(res, store, 'Store updated successfully');
});

export const deleteStore = asyncHandler(async (req, res) => {
  const store = await Store.findByIdAndDelete(req.params.id);
  if (!store) return errorResponse(res, 'Store not found', 404);
  return success(res, null, 'Store deleted successfully');
});
