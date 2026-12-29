# GreenBasket – Deployment Guide

## 1. MongoDB Atlas
1. Create a free cluster at https://cloud.mongodb.com.
2. Create a database user, allow network access (or your host's egress IPs).
3. Copy the connection string: `mongodb+srv://<user>:<pass>@cluster.xxx.mongodb.net/greenbasket`.

## 2. Backend (Render / Railway / any Node host)
1. Create a Web Service from the greenbasket-server GitHub repo.
2. Environment variables:
   - `NODE_ENV=production`
   - `PORT` (Render injects it; keep 5000 elsewhere)
   - `MONGODB_URI` = Atlas connection string
   - `BETTER_AUTH_URL` = deployed client origin (publishes `/api/auth/jwks`)
   - `CLIENT_URL` = `https://your-app.vercel.app` (no trailing slash)
   - `SERVER_URL` = `https://your-server.onrender.com` (no trailing slash)
      - `GEMINI_API_KEY` (from https://aistudio.google.com/app/apikey)
   - `STRIPE_SECRET_KEY` (start with a test-mode `sk_test_...` key)
   - `STRIPE_WEBHOOK_SECRET` (signing secret from the Stripe webhook endpoint)
   - `STRIPE_CURRENCY=bdt`
3. Build command: `npm install`; Start command: `npm start`.
4. (Optional) run `npm run seed` once for demo data.
5. Verify: `https://your-server/api` returns the endpoint list.

## 3. Frontend (Vercel)
1. Import the greenbasket-client GitHub repo.
2. Environment variables:
   - `NEXT_PUBLIC_API_URL` = `https://your-server.onrender.com`
   - `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (deployed client origin), `MONGODB_URI`, `DB_NAME`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (server-only, for BetterAuth social login)
3. Deploy, then add `https://your-app.vercel.app` to the Google OAuth **Authorized JavaScript origins** and `https://your-app.vercel.app/api/auth/callback/google` to **Authorized redirect URIs**.

## 4. Stripe
1. Create a Stripe account and get test-mode keys from https://dashboard.stripe.com/apikeys.
2. Set `STRIPE_SECRET_KEY` and `STRIPE_CURRENCY=bdt` in the backend env.
3. In Stripe Developers → Webhooks, add endpoint `https://your-server.onrender.com/api/payments/stripe/webhook` listening to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, and `checkout.session.async_payment_failed`.
4. Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`. Checkout redirects customers to `{CLIENT_URL}/payment/success` and `{CLIENT_URL}/payment/cancel`; these pages only read status from the backend and never mark an order paid locally.
5. For live mode, switch to live API keys and a live webhook signing secret after testing.

## 5. Production checklist
- CORS: backend allows only `CLIENT_URL` (and localhost for dev).
- Cookies: production uses `SameSite=None; Secure` — both sites must be HTTPS.
- Direct page reload works on every route; logged-in users stay logged in (httpOnly cookie + `/api/auth/me` restore).
- Stripe webhook needs the public `SERVER_URL`; on Render use the default on-render domain or add a custom domain with valid TLS.
- Never commit `.env` / `.env.local` (both are git-ignored).
