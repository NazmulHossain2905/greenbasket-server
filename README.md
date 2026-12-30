# GreenBasket Server – Smart Grocery Marketplace

## Overview
The **GreenBasket Backend** is a production-ready Express.js + MongoDB REST API that powers the GreenBasket Smart Grocery Marketplace. It handles core business logic, secure authentication via JWKS-verified JWTs, Stripe payments (Checkout Sessions & signed webhooks), AI integrations (Google Gemini), product and order management, and role-based authorization for customers, store managers, and admins.

## Live Demo
- **Backend API:** [https://greenbasket-server-api.onrender.com/](https://greenbasket-server-api.onrender.com/)
- **Frontend App:** [https://greenbasket-client.vercel.app/](https://greenbasket-client.vercel.app/)

## Screenshots
- **API Health:** Successful `/api/health` health-check response.
- **Stripe Webhook:** Verified webhook event processing for payment completion.
- **Manager Dashboard:** Store-specific product and order management endpoints.

## Features
- **Authentication & Authorization:** JWKS-verified JWTs, role-based access control (`admin`, `storeManager`, `customer`), strict store ownership isolation.
- **Product Catalog:** Paginated, searchable, filterable product listing with featured and special-offer endpoints.
- **Order Management:** Cart-to-order creation with server-computed totals, stock validation, and lifecycle status updates.
- **Payments:** Stripe Checkout Sessions initialized from server-computed amounts, signature-verified webhook as source of truth, idempotent processing, and COD support.
- **AI Grocery Assistant:** Gemini-powered chat grounded in the live product catalogue with rate limiting.
- **Dashboards:** MongoDB aggregation pipelines for manager store stats and admin platform-wide analytics.
- **Image Uploads:** Multer + Cloudinary for product image management.

## Tech Stack
- **Runtime:** Node.js (ES Modules)
- **Framework:** Express.js 5
- **Database:** MongoDB + Mongoose
- **Security:** `jose` (JWKS-verified JWTs), bcrypt/scrypt
- **Payments:** Stripe API (Checkout Sessions & Webhooks)
- **AI:** Google Gemini API
- **Utilities:** Zod (Validation), Multer (Uploads), Cloudinary, CORS

## Project Architecture
GreenBasket Server follows a layered architecture with clearly separated controllers, routes, services, models, middleware, and validators. The Express API verifies short-lived JWTs issued by the client-side BetterAuth instance using JWKS (via `jose`), then loads fresh role/status from MongoDB. Business logic is enforced server-side, including stock validation, total calculation, role authorization, and store ownership isolation. MongoDB transactions ensure atomic order creation and stock updates.

## Project Structure
```text
greenbasket-server/
├── src/
│   ├── config/       # DB & Stripe initialization
│   ├── controllers/  # Business logic (auth, products, orders, users, stores, etc.)
│   ├── middleware/   # Auth, validation, error handling, product query
│   ├── models/       # Mongoose schemas (User, Store, Category, Product, Order, Transaction)
│   ├── routes/       # REST API endpoints
│   ├── services/     # Stripe payment & AI service integration
│   ├── utils/        # Helpers & response formatters
│   └── server.js     # Entry point
├── scripts/          # Seeders & setup scripts
├── .env.example      # Environment template
└── package.json
```

## Installation & Setup

### Prerequisites
- Node.js (v20 or higher)
- MongoDB (Atlas or local replica set)
- Stripe Account (test mode)
- Google Gemini API Key
- Cloudinary Account

### Clone Repository
```bash
git clone https://github.com/NazmulHossain2905/greenbasket-server
cd greenbasket-server
```

### Client Setup
*Note: The client application (`greenbasket-client`) must be running for full end-to-end authentication flow. See the client repository README.*

### Server Setup
```bash
npm install
cp .env.example .env
# Update .env with your MongoDB URI, Stripe keys, Gemini key, Cloudinary credentials, etc.
npm run seed   # Optional: initialize demo data
npm run dev
```

## Environment Variables

### Client Environment Variables
*(Configured in the client repository — see `greenbasket-client/.env.local`)*
- `NEXT_PUBLIC_API_URL`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`
- `MONGODB_URI`
- `DB_NAME`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

### Server Environment Variables (`greenbasket-server/.env`)
- `PORT` — Server port (e.g., `5000`)
- `NODE_ENV` — Environment (`development` or `production`)
- `MONGODB_URI` — MongoDB connection string
- `DB_NAME` — Database name
- `BETTER_AUTH_URL` — Client origin publishing `/api/auth/jwks`
- `CLIENT_URL` — Frontend origin URL for CORS
- `SERVER_URL` — Backend server public URL
- `GEMINI_API_KEY` — Google Gemini API key
- `STRIPE_SECRET_KEY` — Stripe secret key
- `STRIPE_WEBHOOK_SECRET` — Stripe webhook signing secret
- `STRIPE_CURRENCY` — Default payment currency (e.g., `usd`)
- `CLOUDINARY_CLOUD_NAME` — Cloudinary cloud name
- `CLOUDINARY_API_KEY` — Cloudinary API key
- `CLOUDINARY_API_SECRET` — Cloudinary API secret
- `GOOGLE_CLIENT_ID` — Google OAuth client ID

## API Documentation

### API Base URL
`https://greenbasket-server-api.onrender.com/api` (or `http://localhost:5000/api` locally)

### API Endpoints

#### Authentication
- `GET /api/auth/me` — Get authenticated user profile

#### Products
- `GET /api/products` — List products (pagination, search, filter, sort)
- `GET /api/products/featured` — Featured products
- `GET /api/products/offers` — Special offer products
- `GET /api/products/:id` — Product details
- `GET /api/products/my/store` — Store manager's own products
- `POST /api/products` — Create product (Manager)
- `PUT /api/products/:id` — Update product (Manager)
- `DELETE /api/products/:id` — Delete product (Manager)

#### Categories
- `GET /api/categories` — List categories
- `POST /api/categories` — Create category (Admin/Manager)

#### Orders
- `POST /api/orders` — Create order (Customer, COD or Stripe init)
- `GET /api/orders/my` — Customer's orders
- `PATCH /api/orders/my/:id/cancel` — Cancel pending order
- `GET /api/orders/store` — Store manager's incoming orders
- `PATCH /api/orders/:id/status` — Update order status (Manager)
- `GET /api/transactions` — Admin transaction list (with filters)

#### Payments
- `POST /api/payments/stripe/checkout` — Create Stripe Checkout Session
- `GET /api/payments/stripe/status` — Verify payment status (read-only)
- `POST /api/payments/stripe/webhook` — Signed Stripe webhook (no JWT)

#### AI Assistant
- `POST /api/ai/chat` — Gemini grocery assistant (authenticated, rate-limited)

#### Dashboard & Analytics
- `GET /api/dashboard/manager` — Store-specific stats & aggregations
- `GET /api/dashboard/admin` — Platform-wide stats & revenue

#### Users & Stores
- `GET /api/users` — List users (Admin)
- `PATCH /api/users/:id` — Update user (Admin)
- `GET /api/stores` — List stores
- `POST /api/stores` — Create store (Admin)
- `PATCH /api/stores/:id` — Update store (Admin)

#### Uploads
- `POST /api/upload` — Upload product image to Cloudinary

## Authentication & Authorization
- **Authentication:** BetterAuth handles scrypt password hashing, session cookies, and short-lived JWT issuance on the client. The server verifies JWTs against `BETTER_AUTH_URL` JWKS endpoint using `jose` (zero shared secrets).
- **Authorization:** Strict role-based middleware (`allowRoles`) enforces `admin`, `storeManager`, and `customer` access. Store managers are isolated to their assigned store's resources; ownership is validated in controllers, not just routes.

## Database Schema
Mongoose models with references, indexes, and timestamps:
- **User:** Authentication profiles, roles, store assignment, approval status.
- **Store:** Grocery store locations managed by store managers.
- **Category:** Product departments with slug-based lookup.
- **Product:** Inventory, pricing, stock levels, store & category references, image URLs.
- **Order:** Items, delivery address, payment method, status lifecycle, customer reference, Stripe session references.
- **Transaction:** Stripe payment intent/session IDs, amounts, currency, status, timestamps.

## Usage
1. Start MongoDB and ensure the client app is running.
2. Run `npm run dev` to start the Express server on `http://localhost:5000`.
3. Use the API endpoints with a valid `Bearer` token (obtained via BetterAuth on the client) for protected routes.
4. Test Stripe webhooks locally using the Stripe CLI: `stripe listen --forward-to localhost:5000/api/payments/stripe/webhook`.

## Testing
- **API Smoke Tests:**
  ```bash
  npm run test:smoke
  ```
- **Stripe Flow Tests:**
  ```bash
  npm run test:stripe
  ```
- **Syntax & Startup Checks:**
  ```bash
  node --check src/server.js
  npm run dev
  ```

## Deployment
- **Backend Hosting:** Deployed on Render (`https://greenbasket-server-api.onrender.com/`).
- **Database:** MongoDB Atlas.
- **Webhooks:** Configure Stripe webhook endpoint to point to `https://<your-domain>/api/payments/stripe/webhook`.

## Contributing
*This project was built as an academic assignment (Assignment 10, Category 07). Contributions are currently closed.*

## License
MIT License

## Author
Nazmul Hossain — [github.com/NazmulHossain2905](https://github.com/NazmulHossain2905)

## Acknowledgements
- Assignment 10, Category 07 requirements & specifications.
- OpenCode agent harness and tooling ecosystem.
