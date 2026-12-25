import mongoose from 'mongoose';

// One transaction per online payment attempt (SSLCommerz).
const transactionSchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true, unique: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    orderNumber: { type: String, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    customerName: { type: String, default: '' },
    customerEmail: { type: String, default: '' },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'BDT' },
    status: { type: String, enum: ['Pending', 'Paid', 'Failed', 'Cancelled'], default: 'Pending' },
    method: { type: String, enum: ['sslcommerz', 'cod'], default: 'sslcommerz' },
    gatewayStoreId: { type: String, default: '' },
    bankTranId: { type: String, default: '' },
    valId: { type: String, default: '' },
    paymentTime: { type: Date, default: null },
  },
  { timestamps: true }
);

const Transaction = mongoose.models.Transaction || mongoose.model('Transaction', transactionSchema);
export default Transaction;
