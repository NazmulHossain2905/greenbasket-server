import { Router } from 'express';
import {
  getProducts,
  getFeaturedProducts,
  getOfferProducts,
  getProductById,
  getMyStoreProducts,
  createProduct,
  updateProduct,
  deleteProduct,
} from '../controllers/productController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();

// Store Manager endpoints (store ownership enforced in the controller)
// NOTE: registered BEFORE /:id so /my/store is not swallowed by the id route
router.get('/my/store', protect, allowRoles('storeManager'), getMyStoreProducts);
router.post('/', protect, allowRoles('storeManager'), createProduct);

// Public catalogue endpoints
router.get('/', getProducts);
router.get('/featured', getFeaturedProducts);
router.get('/offers', getOfferProducts);
router.get('/:id', getProductById);

router.put('/:id', protect, allowRoles('storeManager'), updateProduct);
router.delete('/:id', protect, allowRoles('storeManager'), deleteProduct);

export default router;
