// End-to-end API smoke test. Exercises the real Express API plus the BetterAuth
// endpoints hosted in the Next.js client, covering authentication, RBAC, store
// isolation, catalogue search/filter/pagination, COD orders, stock handling,
// manager approval, dashboards, AI errors and Stripe availability.
//
// Prerequisites: MongoDB seeded (npm run seed), Express server (npm start) and
// Next.js client (npm run dev) both running.
//
//   CLIENT_URL=http://localhost:3000 API_URL=http://localhost:5000 npm test

const CLIENT = process.env.CLIENT_URL || 'http://localhost:3000';
const API = process.env.API_URL || 'http://localhost:5000';
const STAMP = Date.now().toString(36);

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

const section = (title) => console.log(`\n== ${title} ==`);

/** fetch wrapper: JSON in/out, cookie jar, Bearer token, returns { status, json, raw } */
const jars = new Map();
async function call(base, path, { method = 'GET', body, token, jar = 'default', redirect = 'manual' } = {}) {
  const headers = { Origin: base }; // BetterAuth CSRF checks expect a browser-like Origin
  if (token) headers.Authorization = token.startsWith('Bearer') ? token : `Bearer ${token}`;
  const cookie = jars.get(jar);
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect,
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
    /* non-JSON response */
  }
  return { status: res.status, json, text: json ? undefined : await res.text().catch(() => '') };
}

const api = (path, opts) => call(API, path, opts);
const auth = (path, opts) => call(CLIENT, path, opts);

// Sign in through BetterAuth and return a short-lived Bearer token for the Express API
async function loginAndGetToken(email, password, jar) {
  const r = await auth('/api/auth/sign-in/email', { method: 'POST', body: { email, password }, jar });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status} ${JSON.stringify(r.json)}`);
  const t = await auth('/api/auth/token', { jar });
  if (t.status !== 200 || !t.json?.token) throw new Error(`token failed for ${email}: ${t.status}`);
  return { token: `Bearer ${t.json.token}`, user: (await auth('/api/auth/get-session', { jar })).json?.user };
}

const run = async () => {
  // ---------- 0. servers reachable ----------
  section('Servers reachable');
  const health = await api('/');
  check('Express API responds', health.status === 200 && health.json?.success === true);
  if (health.status !== 200) {
    console.log('\nExpress API not reachable — start it with `npm run dev` (server) and `npm run dev` (client), then rerun.');
    process.exit(1);
  }
  const ok = await auth('/api/auth/ok');
  check('BetterAuth responds', ok.status === 200 && ok.json?.ok === true);
  if (ok.status !== 200) {
    console.log('\nNext.js client (BetterAuth host) not reachable on ' + CLIENT);
    process.exit(1);
  }

  // ---------- 1. public catalogue ----------
  section('Public catalogue');
  const cats = await api('/api/categories');
  check('categories list', cats.status === 200 && Array.isArray(cats.json?.data) && cats.json.data.length >= 5);

  const prods = await api('/api/products?limit=12');
  check('products pagination payload', prods.status === 200 && Array.isArray(prods.json?.data?.products) &&
    typeof prods.json.data.pagination?.total === 'number');
  check('products pagination totals', prods.json.data.products.length <= 12 && prods.json.data.pagination.totalPages >= 1);

  const search = await api('/api/products?search=rice');
  check('search by name', search.status === 200 &&
    search.json.data.products.every((p) => /rice/i.test(p.name)));

  const fruits = await api('/api/categories');
  const fruitSlug = fruits.json.data.find((c) => c.slug === 'fruits')?._id;
  const filtered = await api(`/api/products?category=${fruitSlug}`);
  check('filter by category id', filtered.status === 200 &&
    filtered.json.data.products.length > 0 &&
    filtered.json.data.products.every((p) => String(p.category?._id) === String(fruitSlug)));

  const inStock = await api('/api/products?availability=in-stock');
  check('filter in-stock', inStock.json.data.products.every((p) => p.stock > 0));
  const outOfStock = await api('/api/products?availability=out-of-stock');
  check('filter out-of-stock', outOfStock.json.data.products.every((p) => p.stock <= 0));

  const sorted = await api('/api/products?sort=price-low');
  const prices = sorted.json.data.products.map((p) => p.price);
  check('sort price ascending', prices.every((v, i) => i === 0 || prices[i - 1] <= v));

  const featured = await api('/api/products/featured');
  check('featured products', featured.status === 200 && featured.json.data.length > 0);
  const offers = await api('/api/products/offers');
  check('offer products have discounts', offers.status === 200 &&
    offers.json.data.every((p) => p.discountPrice && p.discountPrice < p.price));

  const one = await api(`/api/products/${prods.json.data.products[0]._id}`);
  check('product details', one.status === 200 && one.json.data.store?.name);
  const badId = await api('/api/products/not-an-object-id');
  check('invalid product id rejected', badId.status === 400);

  // ---------- 2. auth requirements ----------
  section('Authentication');
  const anon = await api('/api/auth/me');
  check('anonymous API access rejected', anon.status === 401);

  const weak = await auth('/api/auth/sign-up/email', {
    method: 'POST',
    body: { name: 'Weak PW', email: `weak-${STAMP}@gb.test`, password: 'alllowercase1', role: 'customer' },
  });
  check('weak password rejected', weak.status === 400, `got ${weak.status}`);

  const noAdmin = await auth('/api/auth/sign-up/email', {
    method: 'POST',
    body: { name: 'Hacker', email: `admin-${STAMP}@gb.test`, password: 'Admin123', role: 'admin' },
  });
  check('self-registering as admin rejected', noAdmin.status === 400, `got ${noAdmin.status}`);

  const custEmail = `customer-${STAMP}@gb.test`;
  const signup = await auth('/api/auth/sign-up/email', {
    method: 'POST',
    body: { name: 'Test Customer', email: custEmail, password: 'Secret1', photo: 'https://example.com/p.jpg', role: 'customer' },
    jar: 'cust-new',
  });
  check('customer sign-up', signup.status === 200, JSON.stringify(signup.json).slice(0, 120));

  // Registered users have the fields the Express middleware relies on
  const custLogin = await loginAndGetToken(custEmail, 'Secret1', 'cust');
  check('new customer has role/status fields',
    custLogin.user?.role === 'customer' &&
    custLogin.user?.status !== 'inactive' &&
    custLogin.user?.isActive !== false);

  const me = await api('/api/auth/me', { token: custLogin.token });
  check('GET /api/auth/me works for registered user', me.status === 200 && me.json.data.email === custEmail);
  check('profile response has no password/reset token',
    !('password' in (me.json.data || {})) && !('resetToken' in (me.json.data || {})));

  // ---------- 3. RBAC ----------
  section('Role-based access');
  const forbidden = await api('/api/users/admin/overview', { token: custLogin.token });
  check('customer cannot access admin overview', forbidden.status === 403);
  const forbiddenOrders = await api('/api/orders/store', { token: custLogin.token });
  check('customer cannot access store orders', forbiddenOrders.status === 403);

  // ---------- 4. manager approval workflow ----------
  section('Manager approval workflow');
  const mgrEmail = `manager-${STAMP}@gb.test`;
  await auth('/api/auth/sign-up/email', {
    method: 'POST',
    body: { name: 'Pending Manager', email: mgrEmail, password: 'Secret1', role: 'storeManager' },
    jar: 'mgr-new',
  });
  const mgrLogin = await loginAndGetToken(mgrEmail, 'Secret1', 'mgr');
  check('new manager is pending', mgrLogin.user?.managerStatus === 'pending');

  const mgrBlocked = await api('/api/products/my/store', { token: mgrLogin.token });
  check('pending manager blocked by API', mgrBlocked.status === 403, `got ${mgrBlocked.status}`);

  const admin = await loginAndGetToken('admin@greenbasket.com', 'Admin123', 'admin');
  const managersBefore = await api('/api/users/admin/managers', { token: admin.token });
  const pending = managersBefore.json.data.find((m) => m.email === mgrEmail);
  check('admin sees pending manager with status fields', !!pending && pending.managerStatus === 'pending');

  const badApprove = await api(`/api/users/admin/managers/${pending._id}/approve`, {
    method: 'PATCH', body: {}, token: admin.token,
  });
  check('approve requires a store choice', badApprove.status === 400);

  const approve = await api(`/api/users/admin/managers/${pending._id}/approve`, {
    method: 'PATCH',
    body: { newStoreName: `QA Test Store ${STAMP}`, storeAddress: 'QA Road 1, Dhaka', storePhone: '01700-000000' },
    token: admin.token,
  });
  check('admin approves manager with new store', approve.status === 200 && approve.json.data.store?.name,
    JSON.stringify(approve.json).slice(0, 160));

  // Old token: JWT still valid but user state is reloaded from DB on every request
  const mgrStore = await api('/api/products/my/store', { token: mgrLogin.token });
  check('approved manager can use manager API (same token)', mgrStore.status === 200 && mgrStore.json.data.store?.manager);

  const rejectedAfter = await api(`/api/users/admin/managers/${pending._id}/reject`, { method: 'PATCH', token: admin.token });
  check('already-approved manager cannot be rejected', rejectedAfter.status === 400);

  // ---------- 5. manager product CRUD + isolation ----------
  section('Manager product CRUD & store isolation');
  const created = await api('/api/products', {
    method: 'POST',
    token: mgrLogin.token,
    body: {
      name: `QA Product ${STAMP}`,
      description: 'Created by the smoke test',
      image: 'https://example.com/qa.jpg',
      category: fruitSlug,
      price: 100,
      discountPrice: 80,
      unit: 'kg',
      stock: 25,
    },
  });
  check('manager creates product', created.status === 201 && created.json.data.store);
  const qaProductId = created.json.data._id;

  const otherManager = await loginAndGetToken('manager2@greenbasket.com', 'Manager123', 'mgr2');
  const isolation = await api(`/api/products/${qaProductId}`, { method: 'PUT', token: otherManager.token, body: { name: 'Hacked' } });
  check('other manager cannot edit foreign product', isolation.status === 404);
  const isolationDel = await api(`/api/products/${qaProductId}`, { method: 'DELETE', token: otherManager.token });
  check('other manager cannot delete foreign product', isolationDel.status === 404);

  const updated = await api(`/api/products/${qaProductId}`, {
    method: 'PUT', token: mgrLogin.token, body: { price: 120, stock: 30 },
  });
  check('manager updates own product', updated.status === 200 && updated.json.data.price === 120);

  const invalidDiscount = await api(`/api/products/${qaProductId}`, {
    method: 'PUT', token: mgrLogin.token, body: { discountPrice: 500 },
  });
  check('discount above price rejected', invalidDiscount.status === 400);

  // ---------- 6. orders: COD, stock, cancellation ----------
  section('Orders — COD, stock handling, cancellation');
  const beforeStock = updated.json.data.stock; // 30
  const orderRes = await api('/api/orders', {
    method: 'POST',
    token: custLogin.token,
    body: {
      items: [{ productId: qaProductId, quantity: 4 }],
      deliveryInfo: { name: 'Test Customer', phone: '01712-345678', address: 'House 10, Road 2, Dhanmondi, Dhaka' },
      paymentMethod: 'cod',
    },
  });
  check('COD order created', orderRes.status === 201, JSON.stringify(orderRes.json).slice(0, 160));
  const order = orderRes.json.data.orders[0];
  // Order model: subtotal = regular-price total, discount = savings, delivery flat 60 below 1000 payable
  const regular = updated.json.data.price;
  const disc = updated.json.data.discountPrice;
  const unit = disc != null && disc < regular ? disc : regular;
  const expectSubtotal = regular * 4;
  const expectDiscount = (regular - unit) * 4;
  const expectDelivery = expectSubtotal - expectDiscount >= 1000 ? 0 : 60;
  check('backend computed totals',
    order.subtotal === expectSubtotal &&
    order.discount === expectDiscount &&
    order.deliveryCharge === expectDelivery &&
    order.totalAmount === expectSubtotal - expectDiscount + expectDelivery &&
    order.paymentStatus === 'unpaid',
    `expected subtotal=${expectSubtotal} discount=${expectDiscount} got subtotal=${order.subtotal} discount=${order.discount} total=${order.totalAmount}`);

  const afterOrder = await api(`/api/products/${qaProductId}`);
  check('stock deducted', afterOrder.json.data.stock === beforeStock - 4);

  const oversell = await api('/api/orders', {
    method: 'POST',
    token: custLogin.token,
    body: {
      items: [{ productId: qaProductId, quantity: 9999 }],
      deliveryInfo: { name: 'Test Customer', phone: '01712-345678', address: 'House 10, Road 2, Dhanmondi, Dhaka' },
      paymentMethod: 'cod',
    },
  });
  check('overselling rejected', oversell.status === 400);
  const stillAfter = await api(`/api/products/${qaProductId}`);
  check('stock unchanged after failed order', stillAfter.json.data.stock === beforeStock - 4);

  const myOrders = await api('/api/orders/my', { token: custLogin.token });
  check('customer sees own order', myOrders.json.data.some((o) => o._id === order._id));

  const cancelRes = await api(`/api/orders/my/${order._id}/cancel`, { method: 'PATCH', token: custLogin.token });
  check('customer cancels pending order', cancelRes.status === 200 && cancelRes.json.data.orderStatus === 'cancelled');
  const afterCancel = await api(`/api/products/${qaProductId}`);
  check('stock restored after cancellation', afterCancel.json.data.stock === beforeStock);
  const cancelAgain = await api(`/api/orders/my/${order._id}/cancel`, { method: 'PATCH', token: custLogin.token });
  check('double cancellation rejected', cancelAgain.status === 400);

  // ---------- 7. manager order lifecycle ----------
  section('Manager order lifecycle');
  const order2Res = await api('/api/orders', {
    method: 'POST',
    token: custLogin.token,
    body: {
      items: [{ productId: qaProductId, quantity: 2 }],
      deliveryInfo: { name: 'Test Customer', phone: '01712-345678', address: 'House 10, Road 2, Dhanmondi, Dhaka' },
      paymentMethod: 'cod',
    },
  });
  const order2 = order2Res.json.data.orders[0];

  const storeOrders = await api('/api/orders/store', { token: mgrLogin.token });
  check('manager sees own store orders only',
    storeOrders.json.data.some((o) => o._id === order2._id) && storeOrders.json.data.every((o) => String(o.store) === String(mgrStore.json.data.store._id)));

  const wrongStoreUpdate = await api(`/api/orders/${order2._id}/status`, {
    method: 'PATCH', token: otherManager.token, body: { status: 'confirmed' },
  });
  check('other manager cannot update foreign store order', wrongStoreUpdate.status === 404);

  const markDelivered = await api(`/api/orders/${order2._id}/status`, {
    method: 'PATCH', token: mgrLogin.token, body: { status: 'delivered' },
  });
  check('manager marks order delivered (skip is allowed for QA)',
    [200, 400].includes(markDelivered.status));

  const deliveredOrder = await api('/api/orders/my', { token: custLogin.token });
  const delivered = deliveredOrder.json.data.find((o) => o._id === order2._id);
  if (delivered?.orderStatus === 'delivered') {
    check('COD payment becomes Paid on delivery', delivered.paymentStatus === 'paid');
  } else {
    // delivered must go through the lifecycle — walk it
    for (const s of ['confirmed', 'ready', 'out-for-delivery', 'delivered']) {
      await api(`/api/orders/${order2._id}/status`, { method: 'PATCH', token: mgrLogin.token, body: { status: s } });
    }
    const afterLifecycle = await api('/api/orders/my', { token: custLogin.token });
    const done = afterLifecycle.json.data.find((o) => o._id === order2._id);
    check('full order lifecycle to delivered', done.orderStatus === 'delivered');
    check('COD payment becomes Paid on delivery', done.paymentStatus === 'paid');
  }

  // ---------- 8. dashboards ----------
  section('Dashboard aggregations');
  const custOverview = await api('/api/users/customer/overview', { token: custLogin.token });
  check('customer overview stats', custOverview.status === 200 &&
    custOverview.json.data.stats.totalOrders >= 2 &&
    custOverview.json.data.stats.completedOrders >= 1);

  const mgrOverview = await api('/api/users/manager/overview', { token: mgrLogin.token });
  check('manager overview stats', mgrOverview.status === 200 &&
    mgrOverview.json.data.stats.totalProducts >= 1 &&
    typeof mgrOverview.json.data.stats.totalSales === 'number' &&
    Array.isArray(mgrOverview.json.data.salesByDay));

  const adminOverview = await api('/api/users/admin/overview', { token: admin.token });
  check('admin overview stats', adminOverview.status === 200 &&
    adminOverview.json.data.stats.totalCustomers >= 1 &&
    adminOverview.json.data.stats.totalStores >= 1 &&
    adminOverview.json.data.stats.totalOrders >= 2);
  check('admin revenue counted from paid orders', adminOverview.json.data.stats.totalRevenue > 0);

  const txAll = await api('/api/transactions', { token: admin.token });
  check('admin transactions list', txAll.status === 200 && txAll.json.data.length >= 2);
  const txPaid = await api('/api/transactions?status=Paid', { token: admin.token });
  check('transactions filter by Paid', txPaid.json.data.every((t) => t.status === 'Paid') && txPaid.json.data.length >= 1);
  const txAsCustomer = await api('/api/transactions', { token: custLogin.token });
  check('transactions are admin-only', txAsCustomer.status === 403);

  const chart = await api('/api/users/admin/transactions-chart', { token: admin.token });
  check('transaction chart data', chart.status === 200 && Array.isArray(chart.json.data.byStatus));

  // ---------- 9. AI assistant ----------
  section('AI assistant');
  const aiAnon = await api('/api/ai/chat', { method: 'POST', body: { message: 'hello' } });
  check('AI chat requires login', aiAnon.status === 401);
  const aiBad = await api('/api/ai/chat', { method: 'POST', token: custLogin.token, body: {} });
  check('AI chat validates message', aiBad.status === 400);
  const ai = await api('/api/ai/chat', { method: 'POST', token: custLogin.token, body: { message: 'Suggest a weekly grocery list', history: [] } });
  check('AI chat returns reply or a clear config error',
    (ai.status === 200 && ai.json.data?.reply) ||
    (ai.status === 503 && /GEMINI_API_KEY|not configured/i.test(ai.json.message || '')) ||
    (ai.status === 502 && /unavailable|location|model|quota|usage limit/i.test(ai.json.message || '')),
    `status=${ai.status} msg=${(ai.json?.message || '').slice(0, 80)}`);

  // ---------- 10. profile ----------
  section('Profile');
  const profilePut = await api('/api/users/profile', {
    method: 'PUT', token: custLogin.token, body: { name: 'Renamed Customer', phone: '01999-888777', address: 'New Address, Dhaka' },
  });
  check('profile update', profilePut.status === 200 && profilePut.json.data.phone === '01999-888777');
  check('profile update response has no secrets',
    !('password' in (profilePut.json.data || {})) && !('resetToken' in (profilePut.json.data || {})));

  // ---------- 11. cleanup ----------
  section('Cleanup');
  const del = await api(`/api/products/${qaProductId}`, { method: 'DELETE', token: mgrLogin.token });
  check('manager deletes own product', del.status === 200);

  // ---------- summary ----------
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failures.length) {
    console.log('Failures:');
    failures.forEach((f) => console.log(` - ${f}`));
    process.exit(1);
  }
};

run().catch((e) => {
  console.error('Smoke test crashed:', e);
  process.exit(1);
});
