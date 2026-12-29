import mongoose from 'mongoose';

// One transaction per online payment attempt (Stripe Checkout) and COD record.
// Status values match the admin transactions filter in the client.
const transactionSchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true, unique: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderNumber: { type: String, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customerName: { type: String, default: '' },
    customerEmail: { type: String, default: '' },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'BDT' },
    status: {
      type: String,
      enum: ['Pending', 'Paid', 'Failed', 'Cancelled', 'Refunded'],
      default: 'Pending',
      index: true,
    },
    method: { type: String, enum: ['stripe', 'cod'], default: 'stripe' },
    stripeSessionId: { type: String, index: true },
    stripePaymentIntentId: { type: String, default: '' },
    paymentTime: { type: Date, default: null },
  },
  { timestamps: true }
);

const Transaction = mongoose.models.Transaction || mongoose.model('Transaction', transactionSchema);
export default Transaction;
