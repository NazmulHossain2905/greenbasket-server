import { v4 as uuidv4 } from 'uuid';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Store from '../models/Store.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { asyncHandler, success, errorResponse, isValidObjectId } from '../utils/helpers.js';

const DELIVERY_CHARGE = 60; // flat delivery charge per store order (BDT)
const FREE_DELIVERY_THRESHOLD = 1000;

const effectivePrice = (p) => (p.discountPrice != null && p.discountPrice < p.price ? p.discountPrice : p.price);

const makeOrderNumber = () =>
  'GB-' +
  new Date().toISOString().slice(2, 10).replace(/-/g, '') +
  '-' +
  Math.random().toString(36).slice(2, 8).toUpperCase();

// ---------- Customer: place order (COD or SSLCommerz) ----------
// All pricing is computed on the BACKEND from the database, never trusted from the client.
// The cart may contain products from multiple stores; it is split into one order per store.
export const createOrder = asyncHandler(async (req, res) => {
  const { items, deliveryInfo, paymentMethod } = req.body;
  // items: [{ productId, quantity }]
  if (!Array.isArray(items) || items.length === 0) return errorResponse(res, 'Your cart is empty', 400);
  if (!['cod', 'sslcommerz'].includes(paymentMethod)) return errorResponse(res, 'Invalid payment method', 400);
  if (!deliveryInfo || !deliveryInfo.name || !deliveryInfo.phone || !deliveryInfo.address) {
    return errorResponse(res, 'Delivery name, contact number and address are required', 400);
  }

  // Load requested products fresh from the database (validates ids, prices and stock)
  const ids = items.map((i) => i.productId).filter(isValidObjectId);
  if (ids.length === 0) return errorResponse(res, 'No valid products in the cart', 400);
  const products = await Product.find({ _id: { $in: ids } }).populate('store', 'name slug');
  if (products.length === 0) return errorResponse(res, 'Products not found', 404);

  // Group items by store
  const byStore = new Map();
  for (const it of items) {
    const product = products.find((p) => String(p._id) === String(it.productId));
    if (!product) return errorResponse(res, `Product ${it.productId} not found`, 404);
    const qty = parseInt(it.quantity, 10);
    if (!qty || qty < 1) return errorResponse(res, `Invalid quantity for ${product.name}`, 400);
    if (product.stock < qty) return errorResponse(res, `Only ${product.stock} ${product.unit} of ${product.name} are available`, 400);
    const key = String(product.store._id);
    if (!byStore.has(key)) byStore.set(key, { store: product.store, items: [] });
    byStore.get(key).items.push({ product, qty });
  }

  const createdOrders = [];
  const session = await Order.startSession();
  try {
    await session.withTransaction(async () => {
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
              paymentStatus: 'Unpaid',
              orderStatus: 'pending',
            },
          ],
          { session }
        );

        // decrease stock atomically
        for (const { product, qty } of storeItems) {
          await Product.updateOne({ _id: product._id, stock: { $gte: qty } }, { $inc: { stock: -qty } }, { session });
        }

        // For online payment create a Pending transaction record now
        if (paymentMethod === 'sslcommerz') {
          await Transaction.create(
            [
              {
                transactionId: `TXN-${uuidv4().slice(0, 13).toUpperCase()}`,
                order: order[0]._id,
                orderNumber: order[0].orderNumber,
                customer: req.user._id,
                customerName: deliveryInfo.name,
                customerEmail: req.user.email,
                amount: totalAmount,
                status: 'Pending',
                method: 'sslcommerz',
              },
            ],
            { session }
          );
        }
        createdOrders.push(order[0]);
      }
    });
  } finally {
    session.endSession();
  }

  // COD: done — success payload with order numbers
  if (paymentMethod === 'cod') {
    return success(res, { orders: createdOrders, paymentMethod }, 'Order placed successfully (Cash on Delivery)', 201);
  }

  // SSLCommerz: initialize a payment session per store order.
  // If gateway credentials are not configured yet (placeholder values), the order
  // is still created (Unpaid) and the frontend is told the gateway is unavailable —
  // this keeps checkout working in development without faking a payment.
  const sslConfigured =
    process.env.SSLCOMMERZ_STORE_ID &&
    process.env.SSLCOMMERZ_STORE_PASSWORD &&
    process.env.SSLCOMMERZ_STORE_ID !== 'test_greenbasket' &&
    process.env.SSLCOMMERZ_STORE_PASSWORD !== 'test_greenbasket_password';

  const sessions = [];
  if (sslConfigured) {
  for (const order of createdOrders) {
    const txn = await Transaction.findOne({ order: order._id, method: 'sslcommerz', status: 'Pending' });
    const sslcz = new (await import('sslcommerz-lts')).default(
      process.env.SSLCOMMERZ_STORE_ID,
      process.env.SSLCOMMERZ_STORE_PASSWORD,
      process.env.SSLCOMMERZ_SANDBOX !== 'false'
    );
    const data = {
      total_amount: order.totalAmount,
      currency: 'BDT',
      tran_id: txn.transactionId,
      success_url: `${process.env.SERVER_URL}/api/payments/success`,
      fail_url: `${process.env.SERVER_URL}/api/payments/fail`,
      cancel_url: `${process.env.SERVER_URL}/api/payments/cancel`,
      ipn_url: `${process.env.SERVER_URL}/api/payments/ipn`,
      shipping_method: 'Courier',
      product_name: `Groceries ${order.orderNumber}`,
      product_category: 'Grocery',
      product_profile: 'physical-goods',
      cus_name: order.deliveryInfo.name,
      cus_email: req.user.email,
      cus_add1: order.deliveryInfo.address,
      cus_add2: '',
      cus_city: 'Dhaka',
      cus_state: 'Dhaka',
      cus_postcode: '1200',
      cus_country: 'Bangladesh',
      cus_phone: order.deliveryInfo.phone,
      cus_fax: '',
      ship_name: order.deliveryInfo.name,
      ship_add1: order.deliveryInfo.address,
      ship_city: 'Dhaka',
      ship_state: 'Dhaka',
      ship_postcode: '1200',
      ship_country: 'Bangladesh',
      multi_card_name: '',
      emi_option: 1,
      num_of_item: order.items.length,
    };
    const response = await sslcz.init(data);
    if (!response || response.status !== 'SUCCESS') {
      throw Object.assign(new Error(response?.failedreason || 'SSLCommerz payment initialization failed'), { status: 502 });
    }
    sessions.push({ orderId: String(order._id), gatewayPageURL: response.GatewayPageURL, transactionId: txn.transactionId });
  }
  }

  if (!sslConfigured) {
    return success(
      res,
      { orders: createdOrders, paymentMethod, paymentSessions: [], gatewayUnavailable: true },
      'Order placed, but the online payment gateway is not configured yet (see server .env SSLCOMMERZ_*). Pay on delivery or contact support.',
      201
    );
  }

  return success(
    res,
    { orders: createdOrders, paymentMethod, paymentSessions: sessions },
    'Order placed. Redirecting to SSLCommerz for payment',
    201
  );
});

// ---------- Payment callbacks (server-to-server, then redirect to frontend) ----------
const frontendResult = (path, q) => `${process.env.CLIENT_URL}/dashboard/customer/payment-result?${q}`;

export const paymentSuccess = asyncHandler(async (req, res) => {
  // SSLCommerz POSTs form data here
  const body = req.body || {};
  const tranId = body.tran_id;
  const valId = body.val_id;

  const txn = await Transaction.findOne({ transactionId: tranId });
  if (!txn) return res.redirect(frontendResult('success', `status=unknown&tran=${tranId || ''}`));

  const order = await Order.findById(txn.order);

  // SECURITY: never trust the callback payload — validate with SSLCommerz validator API
  let validated = false;
  let validation = null;
  try {
    const sslcz = new (await import('sslcommerz-lts')).default(
      process.env.SSLCOMMERZ_STORE_ID,
      process.env.SSLCOMMERZ_STORE_PASSWORD,
      process.env.SSLCOMMERZ_SANDBOX !== 'false'
    );
    validation = await sslcz.validate({ val_id: valId });
    validated = validation && validation.status === 'VALID' && String(validation.tran_id) === String(tranId);
  } catch (e) {
    validated = false;
  }

  if (validated) {
    const now = new Date();
    txn.status = 'Paid';
    txn.bankTranId = validation.bank_tran_id || '';
    txn.valId = validation.val_id || '';
    txn.gatewayStoreId = validation.store_id || '';
    txn.paymentTime = now;
    await txn.save();
    if (order) {
      order.paymentStatus = 'Paid';
      order.paymentTime = now;
      order.orderStatus = order.orderStatus === 'pending' ? 'confirmed' : order.orderStatus;
      await order.save();
    }
    return res.redirect(frontendResult('success', `status=paid&tran=${tranId}&order=${order ? order.orderNumber : ''}`));
  }

  txn.status = 'Failed';
  await txn.save();
  return res.redirect(frontendResult('success', `status=invalid&tran=${tranId}`));
});

export const paymentFail = asyncHandler(async (req, res) => {
  const tranId = (req.body || {}).tran_id;
  await Transaction.updateOne({ transactionId: tranId }, { status: 'Failed' });
  return res.redirect(frontendResult('fail', `status=failed&tran=${tranId || ''}`));
});

export const paymentCancel = asyncHandler(async (req, res) => {
  const tranId = (req.body || {}).tran_id;
  await Transaction.updateOne({ transactionId: tranId }, { status: 'Cancelled' });
  return res.redirect(frontendResult('cancel', `status=cancelled&tran=${tranId || ''}`));
});

// IPN (Instant Payment Notification) — backup validation endpoint
export const paymentIPN = asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (body.status === 'VALID' && body.val_id) {
    const txn = await Transaction.findOne({ transactionId: body.tran_id });
    if (txn && txn.status !== 'Paid') {
      txn.status = 'Paid';
      txn.bankTranId = body.bank_tran_id || '';
      txn.valId = body.val_id;
      txn.paymentTime = new Date();
      await txn.save();
      await Order.updateOne({ _id: txn.order }, { paymentStatus: 'Paid', paymentTime: new Date(), $set: { 'orderStatus': 'confirmed' } });
    }
  }
  return res.status(200).json({ success: true, message: 'IPN received' });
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
  order.orderStatus = 'cancelled';
  await order.save();
  // restore stock
  for (const item of order.items) {
    await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } });
  }
  // if it was paid online, mark the transaction cancelled/refundable
  if (order.paymentStatus === 'Paid') {
    await Transaction.updateOne({ order: order._id, status: 'Paid' }, { status: 'Cancelled' });
  }
  return success(res, order, 'Order cancelled successfully');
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

  order.orderStatus = status;
  if (status === 'delivered' && order.paymentMethod === 'cod') {
    order.paymentStatus = 'Paid';
    order.paymentTime = new Date();
    const txn = await Transaction.findOne({ order: order._id, method: 'cod' });
    if (!txn) {
      await Transaction.create({
        transactionId: `COD-${order.orderNumber}`,
        order: order._id,
        orderNumber: order.orderNumber,
        customer: order.customer,
        customerName: order.deliveryInfo.name,
        customerEmail: (await User.findById(order.customer))?.email || '',
        amount: order.totalAmount,
        status: 'Paid',
        method: 'cod',
        paymentTime: new Date(),
      });
    }
  }
  await order.save();
  return success(res, order, `Order status updated to ${status}`);
});

// ---------- Admin: all transactions with status filter ----------
export const getTransactions = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const query = {};
  if (status && ['Pending', 'Paid', 'Failed', 'Cancelled'].includes(status)) query.status = status;
  const transactions = await Transaction.find(query)
    .sort({ createdAt: -1 })
    .populate('customer', 'name email')
    .populate('order', 'orderNumber totalAmount paymentMethod');
  return success(res, transactions, 'Transactions fetched');
});
