import { stripe } from '../config/stripe.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Store from '../models/Store.js';
import Transaction from '../models/Transaction.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';
import {
  createOrderSchema,
  transactionFilterSchema,
  validate,
} from '../validators/orderValidator.js';

const DELIVERY_CHARGE = 60; // flat delivery charge per store order (BDT)
const FREE_DELIVERY_THRESHOLD = 1000;

const effectivePrice = (p) => (p.discountPrice != null && p.discountPrice < p.price ? p.discountPrice : p.price);

const makeOrderNumber = () =>
  'GB-' +
  new Date().toISOString().slice(2, 10).replace(/-/g, '') +
  '-' +
  Math.random().toString(36).slice(2, 8).toUpperCase();

const restoreOrderStock = async (order) => {
  for (const item of order.items) {
    if (!item.product) continue;
    await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } });
  }
};

// ---------- Customer: place order (COD or Stripe) ----------
// All pricing is computed on the BACKEND from the database, never trusted from the client.
// The cart may contain products from multiple stores; it is split into one order per store.
export const createOrder = asyncHandler(async (req, res) => {
  const { items, deliveryInfo, paymentMethod } = validate(createOrderSchema, req.body);

  // Merge duplicate product lines so stock is validated and deducted once per product.
  const requested = new Map();
  for (const it of items) {
    requested.set(it.productId, (requested.get(it.productId) || 0) + it.quantity);
  }

  const products = await Product.find({ _id: { $in: [...requested.keys()] } }).populate('store', 'name slug');
  if (products.length === 0) return errorResponse(res, 'Products not found', 404);

  const byStore = new Map();
  for (const [productId, qty] of requested.entries()) {
    const product = products.find((p) => String(p._id) === productId);
    if (!product) return errorResponse(res, `Product ${productId} not found`, 404);
    if (product.stock < qty) return errorResponse(res, `Only ${product.stock} ${product.unit} of ${product.name} are available`, 400);
    const key = String(product.store._id);
    if (!byStore.has(key)) byStore.set(key, { store: product.store, items: [] });
    byStore.get(key).items.push({ product, qty });
  }

  const createdOrders = [];

  // Shared creation logic, run inside a transaction when the deployment supports
  // it (replica set) or sequentially with compensating rollback otherwise.
  const createAllStoreOrders = async (session) => {
    createdOrders.length = 0; // withTransaction may retry the callback
    const opts = session ? { session } : {};
    const deducted = []; // { productId, qty } — used only by the standalone rollback
    try {
      for (const { store, items: storeItems } of byStore.values()) {
        let subtotal = 0;
        let discount = 0;
        const orderItems = storeItems.map(({ product, qty }) => {
          const unitPrice = effectivePrice(product);
          const regular = product.price;
          subtotal += regular * qty;
          discount += (regular - unitPrice) * qty;
          return {
            product: product._id,
            name: product.name,
            image: product.image,
            unit: product.unit,
            price: unitPrice,
            regularPrice: regular,
            quantity: qty,
            lineTotal: unitPrice * qty,
          };
        });
        const payable = subtotal - discount;
        const deliveryCharge = payable >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_CHARGE;
        const totalAmount = payable + deliveryCharge;

        const order = await Order.create(
          [
            {
              orderNumber: makeOrderNumber(),
              customer: req.user._id,
              store: store._id,
              items: orderItems,
              deliveryInfo,
              subtotal,
              discount,
              deliveryCharge,
              totalAmount,
              paymentMethod,
              paymentStatus: 'unpaid',
              orderStatus: 'pending',
            },
          ],
          opts
        );
        createdOrders.push(order[0]);

        // Decrease stock atomically per product; abort everything on oversell.
        for (const { product, qty } of storeItems) {
          const updated = await Product.updateOne(
            { _id: product._id, stock: { $gte: qty } },
            { $inc: { stock: -qty } },
            opts
          );
          if (updated.modifiedCount !== 1) {
            const err = new Error(`Only ${product.stock} ${product.unit} of ${product.name} are available`);
            err.status = 400;
            throw err;
          }
          deducted.push({ productId: product._id, qty });
        }

        if (paymentMethod === 'cod') {
          await Transaction.create(
            [
              {
                transactionId: `COD-${order[0].orderNumber}`,
                order: order[0]._id,
                orderNumber: order[0].orderNumber,
                customer: req.user._id,
                customerName: deliveryInfo.name,
                customerEmail: req.user.email || '',
                amount: totalAmount,
                currency: 'BDT',
                status: 'Pending',
                method: 'cod',
              },
            ],
            opts
          );
        }
      }
    } catch (err) {
      if (!session) {
        // Standalone MongoDB fallback: undo everything this pass changed.
        await Promise.allSettled([
          ...deducted.map((d) => Product.updateOne({ _id: d.productId }, { $inc: { stock: d.qty } })),
          Order.deleteMany({ _id: { $in: createdOrders.map((o) => o._id) } }),
        ]);
        createdOrders.length = 0;
      }
      throw err;
    }
  };

  try {
    const session = await Order.startSession();
    try {
      await session.withTransaction(async () => createAllStoreOrders(session));
    } finally {
      session.endSession();
    }
  } catch (err) {
    // Standalone (non-replica-set) MongoDB cannot run multi-document
    // transactions; retry the same logic sequentially in that case.
    const msg = String(err?.message || '');
    const unsupported =
      err?.codeName === 'IllegalOperation' ||
      err?.code === 20 ||
      /not supported|replica set|non-replset|Transaction numbers/i.test(msg);
    if (!unsupported) throw err;
    console.warn('[orders] Transactions unsupported on this MongoDB — using sequential fallback');
    await createAllStoreOrders(null);
  }

  if (paymentMethod === 'cod') {
    return success(res, { orders: createdOrders, paymentMethod }, 'Order placed successfully (Cash on Delivery)', 201);
  }

  // Stripe: the client next calls POST /api/payments/stripe/checkout with these order IDs.
  return success(
    res,
    {
      orders: createdOrders,
      paymentMethod,
      needsStripePayment: true,
    },
    'Order placed. Continue to Stripe Checkout',
    201
  );
});

// ---------- Customer: my orders ----------
export const getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ customer: req.user._id })
    .populate('store', 'name slug')
    .populate('items.product', 'name image unit')
    .sort({ createdAt: -1 });
  return success(res, orders, 'Your orders fetched');
});

// ---------- Customer: cancel own order ----------
export const cancelMyOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customer: req.user._id });
  if (!order) return errorResponse(res, 'Order not found', 404);
  if (!['pending', 'confirmed'].includes(order.orderStatus)) {
    return errorResponse(res, `Order can no longer be cancelled (current status: ${order.orderStatus})`, 400);
  }

  // Refund Stripe payments through Stripe before cancelling the order.
  if (order.paymentMethod === 'stripe' && order.paymentStatus === 'paid') {
    if (!stripe || !order.stripePaymentIntentId) {
      return errorResponse(res, 'Online refund is temporarily unavailable. Please contact support.', 503);
    }
    try {
      await stripe.refunds.create({
        payment_intent: order.stripePaymentIntentId,
        reason: 'requested_by_customer',
      });
    } catch (error) {
      console.error(`Stripe refund failed for order ${order.orderNumber}: ${error.message}`);
      return errorResponse(res, 'Could not process the refund. Please try again later.', 502);
    }
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, stockRestored: false },
    {
      $set: {
        orderStatus: 'cancelled',
        paymentStatus:
          order.paymentMethod === 'stripe' && order.paymentStatus === 'paid'
            ? 'refunded'
            : order.paymentStatus === 'unpaid' && order.paymentMethod === 'stripe'
              ? 'cancelled'
              : order.paymentStatus,
        paymentTime: order.paymentMethod === 'stripe' ? new Date() : order.paymentTime,
        stockRestored: true,
      },
    },
    { returnDocument: 'after' }
  );

  if (updated && !order.stockRestored) {
    await restoreOrderStock(updated);
  }
  await Transaction.updateMany(
    { order: order._id, status: 'Pending' },
    { $set: { status: 'Cancelled', paymentTime: new Date() } }
  );
  if (order.paymentMethod === 'stripe' && order.paymentStatus === 'paid') {
    await Transaction.updateMany({ order: order._id }, { $set: { status: 'Refunded' } });
  }

  return success(res, updated || order, 'Order cancelled successfully');
});

// ---------- Store Manager: orders of the assigned store ----------
export const getStoreOrders = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);
  const orders = await Order.find({ store: store._id })
    .populate('customer', 'name email photo phone')
    .sort({ createdAt: -1 });
  return success(res, orders, 'Store orders fetched');
});

// ---------- Store Manager: update order status ----------
export const updateOrderStatus = asyncHandler(async (req, res) => {
  const store = await Store.findOne({ manager: req.user._id });
  if (!store) return errorResponse(res, 'No store is assigned to your account', 404);
  const { status } = req.body;
  const allowed = ['pending', 'confirmed', 'ready', 'out-for-delivery', 'delivered', 'cancelled'];
  if (!allowed.includes(status)) return errorResponse(res, 'Invalid order status', 400);

  const order = await Order.findOne({ _id: req.params.id, store: store._id });
  if (!order) return errorResponse(res, 'Order not found for your store', 404);

  if (status === 'cancelled') {
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, stockRestored: false },
      {
        $set: {
          orderStatus: 'cancelled',
          paymentStatus: order.paymentStatus === 'unpaid' ? 'cancelled' : order.paymentStatus,
          stockRestored: true,
        },
      },
      { returnDocument: 'after' }
    );
    if (updated && !order.stockRestored) await restoreOrderStock(updated);
    await Transaction.updateMany(
      { order: order._id, status: 'Pending' },
      { $set: { status: 'Cancelled', paymentTime: new Date() } }
    );
    return success(res, updated || order, 'Order status updated to cancelled');
  }

  order.orderStatus = status;
  if (status === 'delivered' && order.paymentMethod === 'cod') {
    order.paymentStatus = 'paid';
    order.paymentTime = new Date();
    await Transaction.updateMany(
      { order: order._id, method: 'cod', status: 'Pending' },
      { $set: { status: 'Paid', paymentTime: order.paymentTime } }
    );
  }
  await order.save();
  return success(res, order, `Order status updated to ${status}`);
});

// ---------- Admin: all transactions with status filter ----------
export const getTransactions = asyncHandler(async (req, res) => {
  const { status } = validate(transactionFilterSchema, req.query);
  const query = status ? { status } : {};
  const transactions = await Transaction.find(query)
    .sort({ createdAt: -1 })
    .select(
      'transactionId orderNumber customerName customerEmail amount currency status method stripeSessionId paymentTime'
    );
  return success(res, transactions, 'Transactions fetched');
});
