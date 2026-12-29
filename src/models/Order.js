import mongoose from 'mongoose';

// One order per store. The customer cart is split into store orders at checkout.
// All money fields are calculated on the BACKEND only.
const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    store: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        name: String,
        image: String,
        unit: String,
        price: Number,       // unit price actually charged (discountPrice when active)
        regularPrice: Number,
        quantity: Number,
        lineTotal: Number,
      },
    ],
    deliveryInfo: {
      name: { type: String, required: true },
      phone: { type: String, required: true },
      address: { type: String, required: true },
    },
    subtotal: { type: Number, required: true },
    discount: { type: Number, default: 0 },
    deliveryCharge: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true },
    paymentMethod: { type: String, enum: ['cod', 'stripe'], required: true },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'paid', 'failed', 'cancelled', 'refunded'],
      default: 'unpaid',
      index: true,
    },
    paymentTime: { type: Date, default: null },
    orderStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'ready', 'out-for-delivery', 'delivered', 'cancelled'],
      default: 'pending',
    },
    stripeSessionId: { type: String, index: true },
    stripePaymentIntentId: { type: String, default: '' },
    // Guards against restoring stock twice on repeated cancellations / webhook retries.
    stockRestored: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);
export default Order;
