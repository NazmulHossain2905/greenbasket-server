import { Router } from 'express';
import { getStores, getStoreById, createStore, updateStore, deleteStore } from '../controllers/storeController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();

router.get('/', getStores);
router.get('/:id', getStoreById);
router.post('/', protect, allowRoles('admin'), createStore);
router.put('/:id', protect, allowRoles('admin'), updateStore);
router.delete('/:id', protect, allowRoles('admin'), deleteStore);

export default router;
