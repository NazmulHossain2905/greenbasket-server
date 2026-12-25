import Category from '../models/Category.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

// ---------- Public: all categories ----------
export const getCategories = asyncHandler(async (req, res) => {
  const categories = await Category.find().sort({ name: 1 });
  return success(res, categories, 'Categories fetched');
});

// ---------- Admin ----------
export const createCategory = asyncHandler(async (req, res) => {
  const { name, image } = req.body;
  if (!name) return errorResponse(res, 'Category name is required', 400);
  const exists = await Category.findOne({ name: name.trim() });
  if (exists) return errorResponse(res, 'This category already exists', 409);
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');
  const category = await Category.create({ name: name.trim(), slug, image: image || '' });
  return success(res, category, 'Category created successfully', 201);
});

export const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) return errorResponse(res, 'Category not found', 404);
  const { name, image } = req.body;
  if (name) {
    category.name = name.trim();
    category.slug = name.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');
  }
  if (image !== undefined) category.image = image;
  await category.save();
  return success(res, category, 'Category updated successfully');
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findByIdAndDelete(req.params.id);
  if (!category) return errorResponse(res, 'Category not found', 404);
  return success(res, null, 'Category deleted successfully');
});
