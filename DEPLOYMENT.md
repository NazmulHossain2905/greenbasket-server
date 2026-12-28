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
   - `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD` (sandbox first, then live)
   - `SSLCOMMERZ_SANDBOX=true` (set `false` only with live credentials)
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

## 4. SSLCommerz
1. Register at https://developer.sslcommerz.com/registration/ (free sandbox credentials).
2. Put the sandbox Store ID / Password in the backend env; set `SSLCOMMERZ_SANDBOX=true`.
3. In the SSLCommerz merchant panel, set the validated URLs if required.
4. Callbacks used: `POST {SERVER_URL}/api/payments/success|fail|cancel|ipn`. Only `success` calls the SSLCommerz validator API (`val_id`) before marking an order Paid; `fail`, `cancel`, and `ipn` currently trust the callback body without validator re-checks (known gap — see `docs/STATUS.md`). Callbacks then redirect the customer to `{CLIENT_URL}/dashboard/customer/payment-result`.
5. For live mode: apply for a live store, then set `SSLCOMMERZ_SANDBOX=false`.

## 5. Production checklist
- CORS: backend allows only `CLIENT_URL` (and localhost for dev).
- Cookies: production uses `SameSite=None; Secure` — both sites must be HTTPS.
- Direct page reload works on every route; logged-in users stay logged in (httpOnly cookie + `/api/auth/me` restore).
- Payment callbacks need the public `SERVER_URL`; on Render use the default on-render domain or add a custom domain with valid TLS.
- Never commit `.env` / `.env.local` (both are git-ignored).
