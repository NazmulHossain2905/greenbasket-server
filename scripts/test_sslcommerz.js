// Test SSLCommerz sandbox payment initialization end-to-end
const BASE = 'http://localhost:5000';

const login = async (email, password) => {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const d = await r.json();
  if (!d.success) throw new Error('login failed: ' + d.message);
  return d.data.token;
};

const run = async () => {
  const token = await login('customer@greenbasket.com', 'Customer123');

  // get in-stock products
  const pr = await fetch(`${BASE}/api/products?availability=in-stock&limit=2`);
  const pd = await pr.json();
  const items = pd.data.products.map((p) => ({ productId: p._id, quantity: 1 }));

  const or = await fetch(`${BASE}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      items,
      deliveryInfo: { name: 'SSL Test', phone: '01712345678', address: 'Test Address, Dhaka' },
      paymentMethod: 'sslcommerz',
    }),
  });
  const od = await or.json();
  console.log('order response success:', od.success, '| message:', od.message);
  if (!od.success) {
    console.log('full:', JSON.stringify(od).slice(0, 500));
    process.exit(1);
  }
  const s = od.data.paymentSessions?.[0];
  console.log('gatewayPageURL:', s ? s.gatewayPageURL.slice(0, 90) + '...' : 'NONE');
  console.log('transactionId:', s ? s.transactionId : 'NONE');
  if (s && s.gatewayPageURL) {
    // check the gateway page is reachable
    const gr = await fetch(s.gatewayPageURL, { redirect: 'manual' });
    console.log('gateway page status:', gr.status, gr.headers.get('location') ? '| redirect: ' + gr.headers.get('location').slice(0, 80) : '');
  }
  process.exit(0);
};
run().catch((e) => { console.error('ERR:', e.message); process.exit(1); });
