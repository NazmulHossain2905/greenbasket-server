# GreenBasket Server – Smart Grocery Marketplace & Delivery System (Backend)

Live URL: _(deploy the server and add the URL here)_
GitHub Repository: _(add your GitHub repository URL here)_

> Documentation map: start at `../docs/STATUS.md` for actual implementation status, `AGENTS.md` for engineering rules, `../docs/ASSIGNMENT-10-REQUIREMENTS.md` for the plain-text assignment spec, and `API_DOCUMENTATION.md` / `DATABASE.md` for the current `/api` contract.

## Project Purpose

GreenBasket is an online grocery ordering and delivery platform. This repository contains the **Express.js + MongoDB backend** that powers the GreenBasket marketplace: JWKS-verified authentication with three roles (Admin, Store Manager, Customer), grocery product management, shopping orders with backend-calculated pricing, Cash on Delivery and Stripe Checkout payments with signed webhooks, MongoDB aggregation dashboard analytics, and a Google Gemini AI grocery shopping assistant.

## Technology Stack

- Node.js (ES Modules)
- Express.js 5 (REST API)
- MongoDB + Mongoose
- `jose` (JWKS verification of short-lived BetterAuth JWTs)
- Zod for request validation
- Stripe (`stripe`: Checkout Sessions + signed webhooks)
- Google Gemini API (`@google/generative-ai`)
- Multer for product image uploads (forwarded to ImgBB image hosting)
- CORS, dotenv, cookie-parser

## NPM Packages Used

| Package | Purpose |
| --- | --- |
| express | REST API framework |
| mongoose | MongoDB ODM |
| jose | JWKS JWT verification |
| zod | Request/query validation |
| cookie-parser | httpOnly cookie support |
| cors | Cross-origin requests from the frontend |
| dotenv | Environment variables |
| multer | Product image upload (memory storage → ImgBB) |
| stripe | Stripe Checkout Sessions, webhook verification, refunds |
| @google/generative-ai | Gemini AI grocery assistant |
| @better-auth/utils | scrypt password hashing for seeded demo accounts |

## Project Structure

```text
greenbasket-server/
├── src/
│   ├── config/
│   │   ├── db.js              # Mongoose connection
│   │   └── stripe.js          # Stripe client, currency and client origin config
│   ├── middleware/
│   │   ├── auth.js            # protect (JWKS JWT) + allowRoles (role-based authorization)
│   │   └── error.js           # central error + 404 handlers
│   ├── models/                # User, Store, Category, Product, Order, Transaction
│   ├── validators/            # Zod schemas for body and query validation
│   ├── controllers/           # auth, user, store, category, product, order, dashboard, ai, upload
│   ├── services/              # stripePayment (checkout, webhook, status, refunds)
│   ├── routes/                # Express routers per resource
│   ├── utils/                 # helpers (JSON responses, ObjectId checks, store helpers)
│   └── server.js              # App entry point
├── scripts/
│   ├── seed.js                # Demo data seeder (users, stores, categories, 39 products)
│   └── init_replset.js        # Local single-node replica set setup (for transactions)
├── .env.example
└── package.json
```

## Installation

```bash
git clone <repository-url>
cd greenbasket-server
npm install
cp .env.example .env      # then edit the values
npm run seed              # optional: load demo data
npm run dev               # or: npm start
```

The server starts on `http://localhost:5000` (configurable via `PORT`). Order creation uses MongoDB transactions, so the local database must run as a replica set (`scripts/init_replset.js`) or use MongoDB Atlas.

## Environment Variables

Create a `.env` file based on `.env.example`:

| Variable | Description |
| --- | --- |
| `PORT` | Server port (default 5000) |
| `NODE_ENV` | `development` / `production` |
| `MONGODB_URI` | MongoDB connection string (local or MongoDB Atlas) |
| `DB_NAME` | Database name |
| `BETTER_AUTH_URL` | Client origin that publishes `/api/auth/jwks` (for JWKS JWT verification) |
| `CLIENT_URL` | Frontend origin for CORS and Stripe redirect URLs |
| `SERVER_URL` | Public backend URL (used for the Stripe webhook endpoint) |
| `GEMINI_API_KEY` | Google Gemini API key from Google AI Studio |
| `GEMINI_MODEL` | Gemini model for the assistant (default `gemini-3.8-flash`) |
| `IMGBB_API_KEY` | ImgBB API key for image hosting (https://api.imgbb.com/) |
| `STRIPE_SECRET_KEY` | Stripe test-mode secret key; leave empty to disable online payments |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for `POST /api/payments/stripe/webhook` |
| `STRIPE_CURRENCY` | Stripe currency (default `bdt`) |

**Never commit `.env` to Git.** It is listed in `.gitignore`.

## Demo Accounts (after `npm run seed`)

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@greenbasket.com | Admin123 |
| Store Manager (Dhaka Fresh Mart) | manager1@greenbasket.com | Manager123 |
| Store Manager (Chattogram Bazar Store) | manager2@greenbasket.com | Manager123 |
| Store Manager (Sylhet Organic House) | manager3@greenbasket.com | Manager123 |
| Customer | customer@greenbasket.com | Customer123 |

## Development Commands

```bash
npm start          # start the server
npm run dev        # start with auto-restart (node --watch)
npm run seed       # reset and load demo data
npm test           # end-to-end API + Stripe webhook test suites (needs servers + seed running)
npm run test:stripe  # Stripe payment flow suite only
```

## API Overview

Full endpoint documentation: see [API_DOCUMENTATION.md](./API_DOCUMENTATION.md).

- `GET /api/auth/me`
- `GET /api/users/admin/overview|admin/managers|admin/transactions-chart`
- `PATCH /api/users/admin/managers/:id/approve` (approve + assign store), `PATCH /api/users/admin/managers/:id/reject`
- `PATCH /api/users/admin/managers/:id/status` (activate / deactivate)
- `GET /api/users/manager/overview`, `GET /api/users/customer/overview`
- `GET|PUT /api/users/profile`
- `GET /api/categories`, `GET /api/stores` (public)
- `GET /api/products` with `?search=&category=&availability=&page=&limit=&sort=`
- `GET /api/products/featured`, `GET /api/products/offers`, `GET /api/products/:id`
- `GET /api/products/my/store`, `POST /api/products`, `PUT|DELETE /api/products/:id` (manager, store-scoped)
- `POST /api/upload` (authenticated, multipart `image` → ImgBB)
- `POST /api/orders`, `GET /api/orders/my`, `PATCH /api/orders/my/:id/cancel`
- `GET /api/orders/store`, `PATCH /api/orders/:id/status` (manager)
- `GET /api/transactions?status=` (admin)
- `POST /api/payments/stripe/checkout`, `GET /api/payments/stripe/status?session_id=...`
- `POST /api/payments/stripe/webhook` (Stripe-signed, no JWT)
- `POST /api/ai/chat` (Gemini assistant, authenticated + rate-limited)

## Security Notes

- Passwords hashed with scrypt (via `@better-auth/utils`) for seeded accounts; BetterAuth scrypt hashes in the client's MongoDB collections.
- New manager accounts stay **pending** until an admin approves them and assigns a store (`PATCH /api/users/admin/managers/:id/approve`); pending managers are blocked from all manager endpoints.
- `protect` verifies short-lived `Authorization: Bearer` JWTs issued by client-side BetterAuth (`/api/auth/token`) using `jose` + `createRemoteJWKSet` against `{BETTER_AUTH_URL}/api/auth/jwks`, then loads the current user from MongoDB. No BetterAuth package or shared JWT secret is needed on the server.
- Google OAuth runs entirely in `greenbasket-client` via BetterAuth (`/api/auth/sign-in/social`); this API has no Google login endpoint and never sees Google tokens or secrets.
- Role-based middleware (`allowRoles`) protects every private endpoint.
- Store managers can only read/modify products and orders of their own store (enforced in DB queries).
- Customers can only see and cancel their own orders.
- Order totals, discounts and delivery charges are computed on the backend from database prices — never trusted from the client.
- Stripe Checkout amounts come from server-computed orders; only the signature-verified `/api/payments/stripe/webhook` marks an order Paid after checking session status, amount, currency, customer and order association. Browser redirects are read-only.
- Paid Stripe orders are refunded through `stripe.refunds.create` on customer cancellation. COD remains `unpaid` until the manager marks the order delivered.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, the Gemini API key and DB credentials never leave the backend.

## Deployment (Render / Railway / similar Node host)

1. Create a MongoDB Atlas cluster and copy the connection string.
2. Create a new Web Service from this repository.
3. Set the environment variables from the table above (use production URLs for `CLIENT_URL` and `SERVER_URL`, `NODE_ENV=production`).
4. Configure the Stripe webhook endpoint as `https://<your-server>/api/payments/stripe/webhook` with `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, and `checkout.session.async_payment_failed` events; set `STRIPE_WEBHOOK_SECRET` to the endpoint's signing secret.
5. Build/start command: `npm install && npm start` (run `npm run seed` once if you want demo data).
6. Verify `https://<your-server>/api` returns the endpoint list and CORS works from the deployed frontend.
