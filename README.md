# GreenBasket Server – Smart Grocery Marketplace & Delivery System (Backend)

Live URL: _(deploy the server and add the URL here)_
GitHub Repository: _(add your GitHub repository URL here)_

> Documentation map: start at `../docs/STATUS.md` for actual implementation status, `AGENTS.md` for engineering rules, `../docs/ASSIGNMENT-10-REQUIREMENTS.md` for the plain-text assignment spec, and `API_DOCUMENTATION.md` / `DATABASE.md` for the current `/api` contract.

## Project Purpose

GreenBasket is an online grocery ordering and delivery platform. This repository contains the **Express.js + MongoDB backend** that powers the GreenBasket marketplace: JWT authentication with three roles (Admin, Store Manager, Customer), grocery product management, shopping orders with backend-calculated pricing, SSLCommerz payment integration, MongoDB aggregation dashboard analytics, and a Google Gemini AI grocery shopping assistant.

## Technology Stack

- Node.js
- Express.js (REST API, ES Modules)
- MongoDB + Mongoose
- JWT (jsonwebtoken) for authentication
- bcryptjs for password hashing
- SSLCommerz payment gateway (`sslcommerz-lts`)
- Google Gemini API (`@google/generative-ai`)
- Google Sign-In verification (`google-auth-library`)
- Multer for product image uploads
- CORS, dotenv, cookie-parser, uuid

## NPM Packages Used

| Package | Purpose |
| --- | --- |
| express | REST API framework |
| mongoose | MongoDB ODM |
| bcryptjs | Password hashing |
| jsonwebtoken | JWT issue/verify |
| cookie-parser | httpOnly auth cookie support |
| cors | Cross-origin requests from the frontend |
| dotenv | Environment variables |
| multer | Product image upload |
| uuid | Unique transaction IDs |
| sslcommerz-lts | SSLCommerz payment gateway (init + server-side validation) |
| @google/generative-ai | Gemini AI grocery assistant |
| google-auth-library | Google OAuth ID token verification |

## Project Structure

```text
greenbasket-server/
├── src/
│   ├── config/db.js           # Mongoose connection
│   ├── middleware/
│   │   ├── auth.js            # protect (JWT) + allowRoles (role-based authorization)
│   │   └── error.js           # central error + 404 handlers
│   ├── models/                # User, Store, Category, Product, Order, Transaction
│   ├── controllers/           # auth, user, store, category, product, order, dashboard, ai, upload
│   ├── routes/                # Express routers per resource
│   ├── utils/                 # helpers (JSON responses, ObjectId checks, store helpers)
│   └── server.js              # App entry point
├── scripts/
│   ├── seed.js                # Demo data seeder (users, stores, categories, 39 products)
│   └── test_sslcommerz.js     # Manual payment initialization test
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

The server starts on `http://localhost:5000` (configurable via `PORT`).

## Environment Variables

Create a `.env` file based on `.env.example`:

| Variable | Description |
| --- | --- |
| `PORT` | Server port (default 5000) |
| `NODE_ENV` | `development` / `production` |
| `MONGODB_URI` | MongoDB connection string (local or MongoDB Atlas) |
| `DB_NAME` | Database name |
| `BETTER_AUTH_URL` | Client origin that publishes `/api/auth/jwks` (for JWKS JWT verification) |
| `CLIENT_URL` | Frontend origin for CORS and payment redirects |
| `SERVER_URL` | Public backend URL used in SSLCommerz callbacks |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID (same as frontend) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GEMINI_API_KEY` | Google Gemini API key from Google AI Studio |
| `SSLCOMMERZ_STORE_ID` | SSLCommerz store id (sandbox or live) |
| `SSLCOMMERZ_STORE_PASSWORD` | SSLCommerz store password |
| `SSLCOMMERZ_SANDBOX` | `true` for sandbox, `false` for live |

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
npm start        # start the server
npm run dev      # start with auto-restart (node --watch)
npm run seed     # reset and load demo data
```

## API Overview

Full endpoint documentation: see [API_DOCUMENTATION.md](./API_DOCUMENTATION.md).

- `POST /api/auth/register|login|google|forgot-password|reset-password|logout`, `GET /api/auth/me`
- `GET /api/users/admin/overview|admin/managers|admin/transactions-chart`
- `PATCH /api/users/admin/managers/:id/status`
- `GET /api/users/manager/overview`, `GET /api/users/customer/overview`
- `GET|PUT /api/users/profile`
- `GET /api/categories`, `GET /api/stores` (public)
- `GET /api/products` with `?search=&category=&availability=&page=&limit=&sort=`
- `GET /api/products/featured`, `GET /api/products/offers`, `GET /api/products/:id`
- `GET /api/products/my/store`, `POST /api/products`, `PUT|DELETE /api/products/:id` (manager, store-scoped)
- `POST /api/upload` (manager, multipart `image`)
- `POST /api/orders`, `GET /api/orders/my`, `PATCH /api/orders/my/:id/cancel`
- `GET /api/orders/store`, `PATCH /api/orders/:id/status` (manager)
- `GET /api/transactions?status=` (admin)
- `POST /api/payments/success|fail|cancel|ipn` (SSLCommerz callbacks)
- `POST /api/ai/chat` (Gemini assistant)

## Security Notes

- Passwords hashed with bcrypt (10 rounds); password policy enforced server-side.
- `protect` verifies short-lived `Authorization: Bearer` JWTs issued by client-side BetterAuth (`/api/auth/token`) using `jose` + `createRemoteJWKSet` against `{BETTER_AUTH_URL}/api/auth/jwks`, then loads the current user from MongoDB. No BetterAuth package or shared JWT secret is needed on the server.
- Role-based middleware (`allowRoles`) protects every private endpoint.
- Store managers can only read/modify products and orders of their own store (enforced in DB queries).
- Customers can only see and cancel their own orders.
- Order totals, discounts and delivery charges are computed on the backend from database prices — never trusted from the client.
- SSLCommerz payment results are verified server-side with the validator API before marking an order Paid.
- The Gemini API key, JWT secret, DB credentials and SSLCommerz credentials never leave the backend.

## Deployment (Render / Railway / similar Node host)

1. Create a MongoDB Atlas cluster and copy the connection string.
2. Create a new Web Service from this repository.
3. Set the environment variables from the table above (use production URLs for `CLIENT_URL` and `SERVER_URL`, `NODE_ENV=production`, `SSLCOMMERZ_SANDBOX=false` when going live).
4. Build/start command: `npm install && npm start` (run `npm run seed` once if you want demo data).
5. Verify `https://<your-server>/api` returns the endpoint list and CORS works from the deployed frontend.
