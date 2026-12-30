import mongoose from 'mongoose';

// Products belong to a store and a grocery category.
// price = regular price, discountPrice = discounted price (active offer when < price)
const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    image: { type: String, default: '' },
    // Catalogue filtering (shop page) and manager store scoping both query these
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    store: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    price: { type: Number, required: true, min: 0 },
    discountPrice: { type: Number, min: 0, default: null },
    unit: { type: String, required: true, trim: true },
    stock: { type: Number, required: true, min: 0, default: 0 },
    featured: { type: Boolean, default: false },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

productSchema.virtual('hasDiscount').get(function () {
  return this.discountPrice != null && this.discountPrice < this.price;
});

productSchema.virtual('discountPercent').get(function () {
  if (this.discountPrice != null && this.discountPrice < this.price && this.price > 0) {
    return Math.round(((this.price - this.discountPrice) / this.price) * 100);
  }
  return 0;
});

productSchema.virtual('availability').get(function () {
  return this.stock > 0 ? 'In Stock' : 'Out of Stock';
});

const Product = mongoose.models.Product || mongoose.model('Product', productSchema);
export default Product;
