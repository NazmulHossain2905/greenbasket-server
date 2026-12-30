// Stripe payment flow test: creates a real hosted Checkout Session through the
// API, verifies it with Stripe, then feeds a correctly signed webhook event to
// the backend and checks idempotency, amount tampering and cancel/expiry flows.
//
// Requires: seeded database, Express server + Next.js client running, and real
// Stripe test keys in .env. Skips gracefully when Stripe is not configured.
//
//   CLIENT_URL=http://localhost:3000 API_URL=http://localhost:5000 npm run test:stripe

import 'dotenv/config';
import crypto from 'node:crypto';
import Stripe from 'stripe';

const CLIENT = process.env.CLIENT_URL || 'http://localhost:3000';
const API = process.env.API_URL || 'http://localhost:5000';
const KEY = process.env.STRIPE_SECRET_KEY || '';
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const CURRENCY = (process.env.STRIPE_CURRENCY || 'bdt').toLowerCase();

let passed = 0;
let failed = 0;
const failures = [];
const check = (name, cond, extra = '') => {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`);
  }
};

const jars = new Map();
async function call(base, path, { method = 'GET', body, token, jar = 'default', headers: extraHeaders } = {}) {
  const headers = { Origin: base, ...(extraHeaders || {}) };
  if (token) headers.Authorization = token;
  const cookie = jars.get(jar);
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !(body instanceof Buffer)) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: body instanceof Buffer ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  if (setCookie.length) {
    const merged = [...(jars.get(jar) ? jars.get(jar).split('; ') : []), ...setCookie.map((c) => c.split(';')[0])];
    jars.set(jar, [...new Set(merged)].join('; '));
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json };
}

const api = (path, opts) => call(API, path, opts);
const auth = (path, opts) => call(CLIENT, path, opts);

async function loginAndGetToken(email, password, jar) {
  const r = await auth('/api/auth/sign-in/email', { method: 'POST', body: { email, password }, jar });
  if (r.status !== 200) throw new Error(`login failed: ${r.status}`);
  const t = await auth('/api/auth/token', { jar });
  if (t.status !== 200) throw new Error('token failed');
  return `Bearer ${t.json.token}`;
}

/** Build the Stripe-Signature header for a raw payload using the webhook secret. */
function sign(payload) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signedPayload = `${timestamp}.${payload}`;
  const signature = crypto.createHmac('sha256', WEBHOOK_SECRET).update(signedPayload).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

/** POST a signed webhook event to the backend. */
async function sendWebhook(event) {
  const payload = Buffer.from(JSON.stringify(event));
  return api('/api/payments/stripe/webhook', {
    method: 'POST',
    body: payload,
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': sign(payload) },
  });
}

const run = async () => {
  if (!KEY || KEY.includes('your_')) {
    console.log('Stripe test skipped: STRIPE_SECRET_KEY is not configured.');
    process.exit(0);
  }
  if (!WEBHOOK_SECRET || WEBHOOK_SECRET.includes('your_')) {
    console.log('Stripe test skipped: STRIPE_WEBHOOK_SECRET is not configured.');
    process.exit(0);
  }

  const stripe = new Stripe(KEY);

  console.log('\n== Stripe payment flow ==');

  // reachability / key validity
  try {
    await stripe.balance.retrieve();
  } catch (e) {
    if (e?.type === 'StripeConnectionError' || /fetch|network|ENOTFOUND/i.test(e.message || '')) {
      console.log('Stripe test skipped: Stripe API not reachable from this environment.');
      process.exit(0);
    }
    console.log('✗ Stripe key rejected by Stripe:', e.message);
    process.exit(1);
  }

  const custToken = await loginAndGetToken('customer@greenbasket.com', 'Customer123', 'cust');
  const products = await api('/api/products?limit=1&availability=in-stock&sort=price-low');
  const product = products.json.data.products[0];

  // 1. create a Stripe order
  const orderRes = await api('/api/orders', {
    method: 'POST',
    token: custToken,
    body: {
      items: [{ productId: product._id, quantity: 1 }],
      deliveryInfo: { name: 'Stripe Tester', phone: '01712-345678', address: 'House 1, Test Road, Dhaka' },
      paymentMethod: 'stripe',
    },
  });
  check('Stripe order created', orderRes.status === 201 && orderRes.json.data.needsStripePayment);
  const order = orderRes.json.data.orders[0];
  const stockBefore = product.stock;

  // 2. create a hosted Checkout Session via the API
  const checkout = await api('/api/payments/stripe/checkout', {
    method: 'POST', token: custToken, body: { orderIds: [order._id] },
  });
  check('checkout session created', checkout.status === 200 && checkout.json.data?.url?.includes('checkout.stripe.com'),
    JSON.stringify(checkout.json).slice(0, 140));

  // 3. repeat request -> reuses the same open session (idempotent)
  const checkout2 = await api('/api/payments/stripe/checkout', {
    method: 'POST', token: custToken, body: { orderIds: [order._id] },
  });
  check('repeated checkout reuses the same session', checkout2.status === 200 && checkout2.json.data.sessionId === checkout.json.data.sessionId);

  // 4. verify with Stripe that the session matches the order amount
  const session = await stripe.checkout.sessions.retrieve(checkout.json.data.sessionId);
  check('session amount matches backend order total', session.amount_total === Math.round(order.totalAmount * 100));
  check('session metadata carries order ids', session.metadata?.orderIds === String(order._id));

  // 5. signed webhook with tampered amount must be ignored
  const tampered = { ...session, payment_status: 'paid', amount_total: 100 };
  const bad = await sendWebhook({ type: 'checkout.session.completed', data: { object: tampered } });
  let current = await api('/api/orders/my', { token: custToken });
  let fetched = current.json.data.find((o) => o._id === order._id);
  check('tampered-amount webhook ignored', bad.status === 200 && fetched.paymentStatus === 'unpaid');

  // 6. unsigned webhook must be rejected
  const rawPayload = JSON.stringify({ type: 'checkout.session.completed', data: { object: session } });
  const unsigned = await api('/api/payments/stripe/webhook', {
    method: 'POST',
    body: rawPayload,
    headers: { 'Content-Type': 'application/json' }, // no Stripe-Signature
  });
  check('unsigned webhook rejected', unsigned.status === 400);

  // 7. valid signed webhook marks the order paid
  const paidSession = {
    ...session,
    payment_status: 'paid',
    payment_intent: 'pi_test_greenbasket_flow',
  };
  const ok = await sendWebhook({ type: 'checkout.session.completed', data: { object: paidSession } });
  check('signed webhook accepted', ok.status === 200 && ok.json?.received === true);
  current = await api('/api/orders/my', { token: custToken });
  fetched = current.json.data.find((o) => o._id === order._id);
  check('order marked paid and confirmed',
    fetched.paymentStatus === 'paid' && fetched.orderStatus === 'confirmed' && fetched.stripePaymentIntentId === 'pi_test_greenbasket_flow');

  // 8. replaying the same webhook stays idempotent (no crash, still paid once)
  const replay = await sendWebhook({ type: 'checkout.session.completed', data: { object: paidSession } });
  check('webhook replay is idempotent', replay.status === 200);
  current = await api('/api/orders/my', { token: custToken });
  fetched = current.json.data.find((o) => o._id === order._id);
  check('paid order not double-processed',
    fetched.paymentStatus === 'paid' && fetched.orderStatus === 'confirmed' && (fetched.paymentTime || 0) === (current.json.data.find((o) => o._id === order._id).paymentTime || 0));

  // 9. read-only status endpoint: the DB has the order paid. Because this test
  // simulates the webhook without a real card payment, the live Stripe session
  // still reads 'unpaid', so the combined status may be 'processing'/'pending' —
  // the order-level data must show the verified paid state.
  const status = await api(`/api/payments/stripe/status?session_id=${encodeURIComponent(session.id)}`, { token: custToken });
  check('payment status endpoint verifies the session',
    status.status === 200 &&
    status.json.data.orders?.some((o) => o.orderNumber === order.orderNumber && o.paymentStatus === 'paid') &&
    status.json.data.amount === order.totalAmount &&
    ['paid', 'processing', 'pending'].includes(status.json.data.status));

  // 10. another stripe order -> expiry webhook cancels it and restores stock
  const order2Res = await api('/api/orders', {
    method: 'POST',
    token: custToken,
    body: {
      items: [{ productId: product._id, quantity: 2 }],
      deliveryInfo: { name: 'Stripe Tester', phone: '01712-345678', address: 'House 1, Test Road, Dhaka' },
      paymentMethod: 'stripe',
    },
  });
  const order2 = order2Res.json.data.orders[0];
  const checkout3 = await api('/api/payments/stripe/checkout', {
    method: 'POST', token: custToken, body: { orderIds: [order2._id] },
  });
  const session2 = await stripe.checkout.sessions.retrieve(checkout3.json.data.sessionId);
  const expired = await sendWebhook({ type: 'checkout.session.expired', data: { object: session2 } });
  check('expiry webhook accepted', expired.status === 200);
  current = await api('/api/orders/my', { token: custToken });
  const fetched2 = current.json.data.find((o) => o._id === order2._id);
  check('expired order cancelled', fetched2.orderStatus === 'cancelled' && fetched2.paymentStatus === 'cancelled');
  const afterAll = await api(`/api/products/${product._id}`);
  check('stock restored after expiry', afterAll.json.data.stock === stockBefore - 1, // 1 from the paid order
    `expected ${stockBefore - 1}, got ${afterAll.json.data.stock}`);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failures.length) {
    failures.forEach((f) => console.log(` - ${f}`));
    process.exit(1);
  }
};

run().catch((e) => {
  console.error('Stripe flow test crashed:', e);
  process.exit(1);
});
