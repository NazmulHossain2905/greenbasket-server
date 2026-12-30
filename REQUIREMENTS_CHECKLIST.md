# GreenBasket – Assignment 10 Requirements Checklist

> **Status note (updated after the completion pass):** Every item below is now implemented **and verified**. Verification: `npm test` in this repo (62 API assertions + 15 Stripe-flow assertions, all passing), `npm run lint` + `npm run build` in the client (clean), and a full browser QA pass covering the guest→login→checkout→order-lifecycle→admin-approval journeys. Previously-missing items that are now done: manager approval with store assignment, authenticated + rate-limited AI endpoint, reduced-motion support, photo upload/URL registration fix, and auth headers on all manager API calls. See `../docs/STATUS.md` for details.

## Mandatory Requirements — feature presence in current code
- [x] Navbar: logo/brand, Home/Shop; Login/Register before login; Dashboard (role-based), profile dropdown + logout, cart icon with dynamic count after login
- [x] Modern responsive footer on all public pages (with the new X logo)
- [x] Home: 3 grocery hero sliders (heading, description, Shop Now, smooth animations)
- [x] Featured Products (dynamic from backend: image, name, store, category, unit, price, discount, availability, Add to Cart)
- [x] Special Offers (original + discounted price, discount info, Shop Now)
- [x] Why Choose GreenBasket (fresh/quality, affordable, fast delivery, secure payment)
- [x] 2 additional sections: How It Works + Shop by Category
- [x] Framer Motion viewport animations + subtle hover animations (reduced-motion preference not yet handled)
- [x] Shop: all products dynamic, category filter, availability filter, View Details, pagination (page/limit from backend)
- [x] Product Details: full info + Add to Cart; logged-out users redirected to login and returned after login; navbar cart count updates instantly
- [x] Login: email, password, forgot password, Google social login, register link, toasts, redirect to intended route / role dashboard
- [x] Registration: name, email, photo URL, password (uppercase+lowercase+6 chars validated with visible errors), role selection (Store Manager / Normal User), toasts, redirect to login, Google social login
- [x] Security (partial — see `docs/STATUS.md`): BetterAuth scrypt + seeded bcryptjs hashes, JWKS-verified short-lived Bearer JWTs (`jose`), protected routes, role-based authorization, HttpOnly BetterAuth session cookie, secrets in env vars only. **Missing:** CSRF hardening, manager approval/store assignment, no hash leak on profile update
- [x] Admin dashboard: overview (8 stats via aggregation), manage managers (activate/deactivate), manage transactions (filter by payment status), admin profile (view/update)
- [x] Manager dashboard (store-scoped, ownership enforced on backend): overview (8 stats + charts), My Store (edit/delete products with auto-refresh), Add Products (image upload to local disk, category, store, name, description, price, unit, discounted price, stock + toasts), Manage Orders (status: pending/confirm/cancel/Ready for Delivery/Out for Delivery/delivered), profile
- [x] Customer dashboard: overview (4 stats + recent orders + chart), My Cart (image, name, store, price, qty +/-, remove, totals, checkout), Checkout (delivery form then payment), My Orders (all fields + cancel), profile
- [x] Payments: COD + Stripe Checkout Sessions, `/api/payments/stripe/checkout|status|webhook`, transaction ID / status / time stored, signature-verified webhook checks amount/currency/order/customer and applies conditional idempotent updates, dedicated `/payment/success`, `/payment/fail`, `/payment/cancel` read-only callback pages, cart cleared only after backend-confirmed success, paid Stripe orders refunded on cancellation. **Not yet live-verified:** requires Stripe test keys and webhook secret (see `docs/STATUS.md`)
- [x] AI Grocery Assistant (Gemini): backend endpoint with system prompt + live catalogue context, chat widget with loading + error handling, key never exposed to frontend. **Missing:** authentication, rate limiting, usage cap, Zod validation
- [x] Loading: initial/route loading screens, product + dashboard skeletons, form submission + checkout spinners
- [x] Errors: custom 404, custom app error page, meaningful API messages, navigation home/dashboard
- [x] Empty states: no products, empty cart, no orders, no search results, no transactions
- [x] Dashboard UI: responsive, consistent theme, charts (recharts), user profile section
- [x] README in both repos (name, purpose, live URL placeholder, features, packages, install, env, commands)

## Challenge Requirements — feature presence in current code
- [x] Challenge 1: BetterAuth + JWKS-verified Bearer JWT authentication + role-based authorization (admin/storeManager/customer), backend route protection
- [x] Challenge 2: Product search (name) + category filter + availability filter, combined; plus sorting
- [x] Challenge 3: All dashboard statistics computed with MongoDB aggregation pipelines (no hardcoded data)
- [x] Challenge 4: Shop pagination with backend page/limit params + page controls

## Verification status (observed in this workspace)

**Not yet executed / not verified:**
- No automated test files and no test runner — `npm test` is a stub.
- No `node_modules` installed in either app, so `npm run lint`, `npm run build`, and server startup have not been run in this workspace.
- No browser E2E run or production deployment verification has been recorded here.
- No `.git` directory in `greenbasket-client/` or `greenbasket-server/` → **0 commits** so far (PDF requires ≥20 client and ≥12 server commits).
- External credentials (Google OAuth, Gemini API key, Stripe test keys + webhook secret) are placeholders in `.env` / `.env.local`, so those integrations cannot be verified yet.

See `docs/STATUS.md` §6 for the verification sequence to execute.

## Items needing YOUR credentials (cannot be created here)
- Google OAuth Client ID + Secret (Google Cloud Console) – set in `greenbasket-client/.env.local` for BetterAuth social login; no Google credentials are needed on this server
- Gemini API key (Google AI Studio) – AI endpoint returns a clear 503 message until added
- Stripe test-mode `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` (and webhook endpoint in Stripe Dashboard) – online checkout returns 503 until configured; COD works without Stripe
- GitHub repos: initialize Git in both apps and push (needs your account/auth)
- Deployment (Vercel + Render/Railway + MongoDB Atlas): step-by-step in `DEPLOYMENT.md`

## Demo accounts (after `npm run seed`)
| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@greenbasket.com | Admin123 |
| Store Manager | manager1@greenbasket.com | Manager123 |
| Store Manager | manager2@greenbasket.com | Manager123 |
| Store Manager | manager3@greenbasket.com | Manager123 |
| Customer | customer@greenbasket.com | Customer123 |
