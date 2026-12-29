# GreenBasket API Documentation

Base URL: `http://localhost:5000` (development) — every response is JSON with the shape:

```json
{ "success": true|false, "message": "...", "data": ... }
```

Authentication: protected endpoints expect `Authorization: Bearer <token>` — a short-lived JWT from client-side BetterAuth (`GET /api/auth/token` on the Next.js app). Express verifies it via JWKS (`{BETTER_AUTH_URL}/api/auth/jwks`) and loads fresh user state from MongoDB. Roles: `admin`, `storeManager`, `customer`.

---

## 1. Authentication — `/api/auth`

| Method | Endpoint | Access | Body / Query | Description |
| --- | --- | --- | --- | --- |
| POST | `/register` | Public | `{ name, email, password, photo?, role?, storeName? }` | Register as customer or storeManager. Password: ≥6 chars, 1 uppercase, 1 lowercase. A store is auto-created for managers. |
| POST | `/login` | Public | `{ email, password }` | Returns `{ token, user }` and sets the httpOnly cookie. |
| POST | `/forgot-password` | Public | `{ email }` | Generates a 10-minute reset code (returned in the response in dev mode; no email service configured). |
| POST | `/reset-password` | Public | `{ email, code, newPassword }` | Resets the password after code verification. |
| POST | `/logout` | Public | — | Clears the auth cookie. |
| GET | `/me` | Private | — | Current user (+ their store for managers). |

## 2. Users, Profiles & Dashboards — `/api/users`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| GET | `/admin/overview` | admin | Aggregated stats: totalCustomers, totalStoreManagers, totalStores, totalProducts, totalOrders, pendingOrders, deliveredOrders, totalRevenue + chart data (ordersByDay, revenueByStore). |
| GET | `/admin/managers` | admin | All store managers with their assigned store. |
| PATCH | `/admin/managers/:id/status` | admin | `{ status: "active" \| "inactive" }` — activate/deactivate a manager. |
| GET | `/admin/transactions-chart` | admin | Transaction counts/amounts grouped by status and method. |
| GET | `/manager/overview` | storeManager | Store-scoped stats: totalProducts, availableProducts, lowStockProducts, outOfStockProducts, totalOrders, pendingOrders, completedOrders, totalSales + salesByDay, topProducts. |
| GET | `/customer/overview` | customer | Stats: totalOrders, pendingOrders, completedOrders, cancelledOrders, totalSpent + ordersByStatus, recentOrders. |
| GET | `/profile` | private | Own profile. |
| PUT | `/profile` | private | `{ name?, photo?, phone?, address? }` — update own profile. |

## 3. Categories — `/api/categories`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| GET | `/` | Public | All categories. |
| POST | `/` | admin | `{ name, image? }` |
| PUT | `/:id` | admin | Update category. |
| DELETE | `/:id` | admin | Delete category. |

## 4. Stores — `/api/stores`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| GET | `/` | Public | All stores with manager info. |
| GET | `/:id` | Public | Single store. |
| POST | `/` | admin | Create a store. |
| PUT | `/:id` | admin | Update a store. |
| DELETE | `/:id` | admin | Delete a store. |

## 5. Products — `/api/products`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| GET | `/` | Public | Search + filter + pagination (Challenge 2 & 4). Query: `search` (name regex), `category` (ObjectId or slug), `availability` (`in-stock`/`out-of-stock`), `sort` (`price-low`,`price-high`,`name`), `page`, `limit`. Returns `{ products, pagination:{page,limit,total,totalPages} }`. |
| GET | `/featured` | Public | Up to 8 featured in-stock products for the home page. |
| GET | `/offers` | Public | Products with an active discount (`discountPrice < price`). |
| GET | `/:id` | Public | Single product with category + store. Validates ObjectId. |
| GET | `/my/store` | storeManager | The manager's store + all of its products. |
| POST | `/` | storeManager | Create a product in the manager's own store: `{ name, description, image, category, price, discountPrice?, unit, stock, featured? }`. |
| PUT | `/:id` | storeManager | Update a product — only if it belongs to the manager's store. |
| DELETE | `/:id` | storeManager | Delete a product — only if it belongs to the manager's store. |

## 6. Image Upload — `/api/upload`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| POST | `/` | storeManager, admin | Multipart form-data with field `image` (jpg/png/webp/gif, ≤5MB). Returns `{ url }` served from `/uploads/`. |

## 7. Orders & Payments — `/api`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| POST | `/orders` | customer | `{ items: [{productId, quantity}], deliveryInfo: {name, phone, address}, paymentMethod: "cod"\|"stripe" }`. The cart is split into one order per store. Subtotal, discount, delivery charge (60 BDT, free ≥1000 BDT) and total are computed on the backend. Stock is decreased atomically inside a MongoDB transaction. For Stripe, the response includes `needsStripePayment: true`; next call `POST /api/payments/stripe/checkout` with the returned order IDs. |
| GET | `/orders/my` | customer | All orders of the logged-in customer. |
| PATCH | `/orders/my/:id/cancel` | customer | Cancel an order while `pending`/`confirmed`; restores stock once and refunds paid Stripe orders via Stripe. |
| GET | `/orders/store` | storeManager | Orders of the manager's store with customer info. |
| PATCH | `/orders/:id/status` | storeManager | `{ status }` with `pending` → `confirmed` → `ready` → `out-for-delivery` → `delivered` (or `cancelled`). Marking a COD order delivered records a Paid COD transaction. |
| GET | `/transactions` | admin | All transactions, filter with `?status=Pending\|Paid\|Failed\|Cancelled\|Refunded`. |
| POST | `/payments/stripe/checkout` | customer | `{ orderIds: [...] }`. Creates (or reuses an open) Stripe Checkout Session from server-computed order totals; returns `{ sessionId, url }`. |
| GET | `/payments/stripe/status` | customer, admin | `?session_id=cs_...`. Read-only verification against the Transaction, Order and Stripe session. Never mutates payment state. |
| POST | `/payments/stripe/webhook` | Stripe-signed | No JWT; verifies `Stripe-Signature` over the raw body with `STRIPE_WEBHOOK_SECRET`. Applies `checkout.session.completed`, `async_payment_succeeded`, `expired` and `async_payment_failed` idempotently after checking status, amount, currency, customer and order association. |

## 8. AI Assistant — `/api/ai`

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| POST | `/chat` | Public | `{ message, history?: [{role:"user"\|"model", text}] }`. Calls Google Gemini (`gemini-2.0-flash`) with a grocery-assistant system instruction and a live catalogue snapshot (aggregation of in-stock products). Handles invalid key (502), quota/usage limits (429) and generic errors with clear messages. |

## Error Semantics

- `400` validation / bad input (message lists the reason)
- `401` missing/invalid/expired token
- `403` wrong role, deactivated account, or foreign resource
- `404` resource does not exist (invalid ObjectIds get `400`)
- `409` duplicate email/name
- `429` AI usage limit
- `502` payment gateway / AI upstream failure
