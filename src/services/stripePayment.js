import { clientOrigin, stripe, stripeCurrency, stripeWebhookSecret } from '../config/stripe.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Transaction from '../models/Transaction.js';
import { isValidObjectId } from '../utils/helpers.js';

const MAX_PAID_AMOUNT_TOLERANCE = 0; // exact match in smallest currency unit
const STALE_CHECKOUT_MINUTES = 30;

const httpError = (message, status) => Object.assign(new Error(message), { status });

/** BDT has 100 poisha per unit, matching Stripe's smallest-unit amount. */
const toSmallestUnit = (amount) => Math.round(Number(amount) * 100);

const restoreStock = async (order) => {
  for (const item of order.items) {
    if (!item.product) continue;
    await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } });
  }
};

/** Cancel an unpaid, unconfirmed Stripe order and restore its stock exactly once. */
export const cancelUnpaidStripeOrder = async (order, paymentStatus = 'cancelled') => {
  const previous = await Order.findOneAndUpdate(
    { _id: order._id, paymentStatus: 'unpaid', orderStatus: 'pending', stockRestored: false },
    { $set: { paymentStatus, orderStatus: 'cancelled', stockRestored: true, paymentTime: new Date() } }
  );
  if (!previous) return false;

  await restoreStock(previous);
  await Transaction.updateMany(
    { order: previous._id, status: 'Pending' },
    { $set: { status: paymentStatus === 'cancelled' ? 'Cancelled' : 'Failed', paymentTime: new Date() } }
  );
  return true;
};

const expireStaleCheckouts = async (customerId) => {
  const cutoff = new Date(Date.now() - STALE_CHECKOUT_MINUTES * 60 * 1000);
  const staleOrders = await Order.find({
    customer: customerId,
    paymentMethod: 'stripe',
    paymentStatus: 'unpaid',
    orderStatus: 'pending',
    createdAt: { $lt: cutoff },
  });
  for (const order of staleOrders) {
    await cancelUnpaidStripeOrder(order, 'cancelled');
  }
};

/**
 * Create a hosted Stripe Checkout Session for unpaid customer orders.
 * Amounts always come from the database, never from the browser.
 */
export const createCheckoutSession = async ({ orderIds, user }) => {
  if (!stripe) {
    throw httpError('Stripe is not configured. Add STRIPE_SECRET_KEY to the server environment.', 503);
  }

  const uniqueIds = [...new Set(orderIds.map(String))];
  await expireStaleCheckouts(user._id);

  const orders = await Order.find({ _id: { $in: uniqueIds }, customer: user._id });
  if (orders.length !== uniqueIds.length) {
    throw httpError('One or more orders were not found for your account', 404);
  }
  if (!orders.every((o) => o.paymentMethod === 'stripe')) {
    throw httpError('One or more orders are not Stripe orders', 400);
  }
  if (!orders.every((o) => o.paymentStatus === 'unpaid' && o.orderStatus === 'pending')) {
    throw httpError('One or more orders cannot be paid (already paid, failed or cancelled)', 400);
  }

  // Reusing an existing open session makes double-clicks idempotent.
  const existingSessionId = orders.every((o) => o.stripeSessionId)
    ? orders[0].stripeSessionId
    : null;
  if (existingSessionId) {
    try {
      const existing = await stripe.checkout.sessions.retrieve(existingSessionId);
      if (existing.status === 'open' && existing.payment_status === 'unpaid') {
        return { sessionId: existing.id, url: existing.url, orders };
      }
    } catch {
      // Fall through and create a fresh session if the old one is no longer valid.
    }
  }

  const lineItems = orders.map((order) => {
    const unitAmount = toSmallestUnit(order.totalAmount);
    if (unitAmount <= 0) throw httpError('Invalid order total for payment', 400);
    return {
      quantity: 1,
      price_data: {
        currency: stripeCurrency,
        unit_amount: unitAmount,
        product_data: {
          name: `GreenBasket Order ${order.orderNumber}`,
          description: `${order.items.length} grocery item${order.items.length > 1 ? 's' : ''}`,
        },
      },
    };
  });

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: user.email,
      client_reference_id: String(user._id),
      line_items: lineItems,
      metadata: {
        orderIds: orders.map((o) => String(o._id)).join(','),
        customerId: String(user._id),
      },
      success_url: `${clientOrigin}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientOrigin}/payment/cancel?session_id={CHECKOUT_SESSION_ID}`,
    });
  } catch (error) {
    console.error(`Stripe checkout creation failed: ${error.message}`);
    throw httpError('Could not start the Stripe checkout. Please try again.', 502);
  }

  await Order.updateMany(
    { _id: { $in: orders.map((o) => o._id) } },
    { $set: { stripeSessionId: session.id } }
  );

  for (const order of orders) {
    await Transaction.findOneAndUpdate(
      { order: order._id, method: 'stripe' },
      {
        $set: {
          transactionId: `${session.id}:${order.orderNumber}`,
          orderNumber: order.orderNumber,
          customer: user._id,
          customerName: user.name || order.deliveryInfo.name,
          customerEmail: user.email || '',
          amount: order.totalAmount,
          currency: stripeCurrency.toUpperCase(),
          status: 'Pending',
          method: 'stripe',
          stripeSessionId: session.id,
          stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : '',
          paymentTime: null,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
  }

  return { sessionId: session.id, url: session.url, orders };
};

const parseMetadataOrders = (session) => {
  const rawIds = session.metadata?.orderIds || '';
  const orderIds = rawIds.split(',').map((id) => id.trim()).filter(isValidObjectId);
  return { orderIds, customerId: session.metadata?.customerId || session.client_reference_id || '' };
};

/** Apply a verified, paid Checkout Session to the orders and transactions. */
export const completeCheckout = async (session) => {
  if (session.payment_status !== 'paid') return; // wait for async_payment_succeeded
  if (String(session.currency || '').toLowerCase() !== stripeCurrency) {
    console.error(`Stripe currency mismatch for session ${session.id}: ${session.currency}`);
    return;
  }

  const { orderIds, customerId } = parseMetadataOrders(session);
  if (orderIds.length === 0 || !isValidObjectId(customerId)) {
    console.error(`Stripe session ${session.id} is missing order/customer metadata`);
    return;
  }

  const orders = await Order.find({ _id: { $in: orderIds } });
  if (orders.length !== orderIds.length) {
    console.error(`Stripe session ${session.id} references unknown orders`);
    return;
  }
  if (!orders.every((o) => String(o.customer) === customerId && o.paymentMethod === 'stripe')) {
    console.error(`Stripe session ${session.id} order ownership/method mismatch`);
    return;
  }

  const expectedTotal = orders.reduce((sum, o) => sum + toSmallestUnit(o.totalAmount), 0);
  if (Math.abs(expectedTotal - Number(session.amount_total)) > MAX_PAID_AMOUNT_TOLERANCE) {
    console.error(`Stripe session ${session.id} amount mismatch: ${session.amount_total} vs ${expectedTotal}`);
    return;
  }

  const now = new Date();
  let applied = 0;
  for (const order of orders) {
    // Conditional write makes concurrent browser callback + webhook retries idempotent.
    const updated = await Order.updateOne(
      { _id: order._id, paymentStatus: 'unpaid', orderStatus: 'pending' },
      {
        $set: {
          paymentStatus: 'paid',
          paymentTime: now,
          orderStatus: 'confirmed',
          stripeSessionId: session.id,
          stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : '',
        },
      }
    );
    if (updated.modifiedCount) applied += 1;
  }

  if (applied > 0) {
    await Transaction.updateMany(
      { stripeSessionId: session.id, status: { $ne: 'Paid' } },
      {
        $set: {
          status: 'Paid',
          paymentTime: now,
          stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : '',
        },
      }
    );
    console.log(`Stripe payment confirmed for ${applied} order(s) in session ${session.id}`);
  }
};

/** Mark an expired or failed checkout unpaid orders and restore stock once. */
export const failCheckout = async (session, status = 'Failed') => {
  const { orderIds } = parseMetadataOrders(session);
  const orders = orderIds.length
    ? await Order.find({ _id: { $in: orderIds } })
    : await Order.find({ stripeSessionId: session.id });

  for (const order of orders) {
    await cancelUnpaidStripeOrder(order, status === 'Cancelled' ? 'cancelled' : 'failed');
  }
};

/** Handle only verified Stripe webhook events. */
export const handleWebhookEvent = async (event) => {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await completeCheckout(event.data.object);
      break;
    case 'checkout.session.expired':
      await failCheckout(event.data.object, 'Cancelled');
      break;
    case 'checkout.session.async_payment_failed':
      await failCheckout(event.data.object, 'Failed');
      break;
    default:
      break;
  }
};

export const verifyWebhookSignature = (rawBody, signature) => {
  if (!stripe || !stripeWebhookSecret) {
    throw httpError('Stripe webhook is not configured', 503);
  }
  if (!signature) {
    throw httpError('Missing Stripe signature', 400);
  }
  try {
    return stripe.webhooks.constructEvent(rawBody, signature, stripeWebhookSecret);
  } catch (error) {
    throw httpError(`Invalid Stripe signature: ${error.message}`, 400);
  }
};

/** Read-only status check for the payment result pages; never mutates payment state. */
export const getPaymentStatus = async (sessionId, user) => {
  const transactions = await Transaction.find({ stripeSessionId: sessionId });
  if (transactions.length === 0) {
    throw httpError('Payment session not found', 404);
  }
  const isOwner = transactions.some((t) => String(t.customer) === String(user._id));
  if (!isOwner && user.role !== 'admin') {
    throw httpError('Not authorized to view this payment', 403);
  }

  const orders = await Order.find({ stripeSessionId: sessionId })
    .select('orderNumber totalAmount paymentStatus orderStatus paymentTime stripePaymentIntentId')
    .sort({ createdAt: 1 });

  let stripeSession = null;
  if (stripe) {
    try {
      stripeSession = await stripe.checkout.sessions.retrieve(sessionId);
    } catch {
      stripeSession = null;
    }
  }

  const allOrdersPaid = orders.length > 0 && orders.every((o) => o.paymentStatus === 'paid');
  const stripeConfirmed = !stripeSession || stripeSession.payment_status === 'paid';

  let status = 'pending';
  if (allOrdersPaid && stripeConfirmed) status = 'paid';
  else if (stripeSession?.payment_status === 'paid' && !allOrdersPaid) status = 'processing';
  else if (orders.every((o) => o.paymentStatus === 'cancelled') || stripeSession?.status === 'expired') status = 'cancelled';
  else if (orders.some((o) => ['failed', 'refunded'].includes(o.paymentStatus))) status = 'failed';

  return {
    sessionId,
    status,
    amount: stripeSession?.amount_total != null
      ? stripeSession.amount_total / 100
      : transactions.reduce((sum, t) => sum + t.amount, 0),
    currency: (stripeSession?.currency || stripeCurrency).toUpperCase(),
    transactionIds: transactions.map((t) => t.transactionId),
    paymentIntentId: orders.find((o) => o.stripePaymentIntentId)?.stripePaymentIntentId || '',
    paymentTime: orders.find((o) => o.paymentTime)?.paymentTime || null,
    orders,
  };
};
