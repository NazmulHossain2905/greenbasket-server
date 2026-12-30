import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Store from '../models/Store.js';
import { asyncHandler, success, errorResponse, isValidObjectId } from '../utils/helpers.js';

const populateProduct = [{ path: 'category', select: 'name slug image' }, { path: 'store', select: 'name slug address phone' }];

// ---------- Public: products with search + filters + pagination ----------
// GET /api/products?search=&category=&availability=&page=&limit=&sort=
export const getProducts = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 12));
  const { search, category, availability, sort } = req.query;

  // Build query (Challenge 2: search + category + availability, combined)
  const query = {};
  if (search && search.trim()) {
    query.name = { $regex: search.trim(), $options: 'i' };
  }
  if (category && category !== 'all') {
    if (isValidObjectId(category)) {
      query.category = category;
    } else {
      // category slug or name -> resolve to ObjectId(s)
      const cats = await Category.find({
        $or: [{ slug: category }, { name: { $regex: `^${category}$`, $options: 'i' } }],
      }).select('_id');
      if (cats.length) query.category = { $in: cats.map((c) => c._id) };
      else query.category = null; // no match -> empty result
    }
  }
  if (availability === 'in-stock') query.stock = { $gt: 0 };
  if (availability === 'out-of-stock') query.stock = { $lte: 0 };

  const sortOption =
    sort === 'price-low' ? { price: 1 } :
    sort === 'price-high' ? { price: -1 } :
    sort === 'name' ? { name: 1 } :
    { createdAt: -1 }; // default: newest

  const [products, total] = await Promise.all([
    Product.find(query)
      .populate('category', 'name slug')
      .populate('store', 'name slug address')
      .sort(sortOption)
      .skip((page - 1) * limit)
      .limit(limit),
    Product.countDocuments(query),
  ]);

  return success(res, {
    products,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  }, 'Products fetched');
});

// ---------- Public: featured products (home page) ----------
export const getFeaturedProducts = asyncHandler(async (req, res) => {
  const products = await Product.find({ featured: true, stock: { $gt: 0 } })
    .populate('category', 'name slug')
    .populate('store', 'name slug')
    .sort({ createdAt: -1 })
    .limit(8);
  // Fallback: if fewer than 4 featured products exist, newest products fill in
  if (products.length < 4) {
    const extra = await Product.find({ stock: { $gt: 0 }, _id: { $nin: products.map((p) => p._id) } })
      .populate('category', 'name slug')
      .populate('store', 'name slug')
      .sort({ createdAt: -1 })
      .limit(8 - products.length);
    products.push(...extra);
  }
  return success(res, products, 'Featured products fetched');
});

// ---------- Public: active discount offers (home page) ----------
export const getOfferProducts = asyncHandler(async (req, res) => {
  const products = await Product.find({ discountPrice: { $ne: null, $gt: 0 }, $expr: { $lt: ['$discountPrice', '$price'] }, stock: { $gt: 0 } })
    .populate('category', 'name slug')
    .populate('store', 'name slug')
    .sort({ createdAt: -1 })
    .limit(8);
  return success(res, products, 'Offer products fetched');
});

// ---------- Public: single product ----------
export const getProductById = asyncHandler(async (req, res) => {
  if (!isValidObjectId(req.params.id)) return errorResponse(res, 'Invalid product id', 400);
  const product = await Product.findById(req.params.id)
    .populate('category', 'name slug')
    .populate('store', 'name slug address phone');
  if (!product) return errorResponse(res, 'Product not found', 404);
  return success(res, product, 'Product fetched');
});

// ---------- Store Manager: products of the assigned store only ----------
export const getMyStoreProducts = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);
  const products = await Product.find({ store: store._id })
    .populate('category', 'name slug')
    .sort({ createdAt: -1 });
  return success(res, { store, products }, 'Your store products fetched');
});

// ---------- Store Manager: create product ----------
export const createProduct = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);

  const { name, description, image, category, price, discountPrice, unit, stock, featured } = req.body;
  if (!name || !category || price == null || !unit || stock == null) {
    return errorResponse(res, 'Name, category, price, unit and stock are required', 400);
  }
  if (!isValidObjectId(category)) return errorResponse(res, 'Invalid category id', 400);
  if (Number(price) < 0) return errorResponse(res, 'Price cannot be negative', 400);
  if (discountPrice != null && discountPrice !== '' && Number(discountPrice) >= Number(price)) {
    return errorResponse(res, 'Discounted price must be lower than the regular price', 400);
  }

  const product = await Product.create({
    name,
    description: description || '',
    image: image || '',
    category,
    store: store._id, // enforced server-side, never from the request body
    price: Number(price),
    discountPrice: discountPrice ? Number(discountPrice) : null,
    unit,
    stock: Number(stock),
    featured: featured === true || featured === 'true',
  });
  await product.populate('category', 'name slug');
  return success(res, product, 'Product added successfully', 201);
});

// ---------- Store Manager: update own product ----------
export const updateProduct = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);
  if (!isValidObjectId(req.params.id)) return errorResponse(res, 'Invalid product id', 400);

  const product = await Product.findOne({ _id: req.params.id, store: store._id }); // store ownership enforced
  if (!product) return errorResponse(res, 'Product not found in your store', 404);

  const { name, description, image, category, price, discountPrice, unit, stock, featured } = req.body;
  if (name !== undefined) product.name = name;
  if (description !== undefined) product.description = description;
  if (image !== undefined) product.image = image;
  if (category !== undefined) {
    if (!isValidObjectId(category)) return errorResponse(res, 'Invalid category id', 400);
    product.category = category;
  }
  if (price !== undefined) product.price = Number(price);
  if (discountPrice !== undefined) product.discountPrice = discountPrice === '' || discountPrice === null ? null : Number(discountPrice);
  if (unit !== undefined) product.unit = unit;
  if (stock !== undefined) product.stock = Number(stock);
  if (featured !== undefined) product.featured = featured === true || featured === 'true';

  // Same business rules as createProduct, applied to the merged result
  if (product.price < 0) return errorResponse(res, 'Price cannot be negative', 400);
  if (product.stock < 0) return errorResponse(res, 'Stock cannot be negative', 400);
  if (product.discountPrice != null && product.discountPrice >= product.price) {
    return errorResponse(res, 'Discounted price must be lower than the regular price', 400);
  }
  await product.save();
  await product.populate('category', 'name slug');
  return success(res, product, 'Product updated successfully');
});

// ---------- Store Manager: delete own product ----------
export const deleteProduct = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);
  if (!isValidObjectId(req.params.id)) return errorResponse(res, 'Invalid product id', 400);

  const product = await Product.findOneAndDelete({ _id: req.params.id, store: store._id });
  if (!product) return errorResponse(res, 'Product not found in your store', 404);
  return success(res, null, 'Product deleted successfully');
});

// ---------- Admin: (optional management) total count ----------
export const getProductsCount = asyncHandler(async (req, res) => {
  const count = await Product.countDocuments({});
  return success(res, { count }, 'Product count');
});
