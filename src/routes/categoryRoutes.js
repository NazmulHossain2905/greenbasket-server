import { Router } from 'express';
import { getCategories, createCategory, updateCategory, deleteCategory } from '../controllers/categoryController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();

router.get('/', getCategories);
router.post('/', protect, allowRoles('admin'), createCategory);
router.put('/:id', protect, allowRoles('admin'), updateCategory);
router.delete('/:id', protect, allowRoles('admin'), deleteCategory);

export default router;
