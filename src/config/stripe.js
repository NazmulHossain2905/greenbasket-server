import Stripe from 'stripe';

// Stripe credentials stay on the backend only. When STRIPE_SECRET_KEY is empty
// the server still boots, and payment routes return a clear 503 response.
export const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

export const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
export const stripeCurrency = (process.env.STRIPE_CURRENCY || 'bdt').toLowerCase();

/** First configured client origin, used for Stripe Checkout redirects. */
export const clientOrigin = (process.env.CLIENT_URL || 'http://localhost:3000')
  .split(',')[0]
  .trim()
  .replace(/\/+$/, '');
