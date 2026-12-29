import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';
import { checkoutSchema, statusQuerySchema, validate } from '../validators/orderValidator.js';
import {
  createCheckoutSession,
  getPaymentStatus,
  handleWebhookEvent,
  verifyWebhookSignature,
} from '../services/stripePayment.js';

const router = Router();

// Stripe calls this URL directly (no JWT auth). The signed Stripe-Signature
// header, verified against the raw request body, proves authenticity.
router.post(
  '/payments/stripe/webhook',
  asyncHandler(async (req, res) => {
    let event;
    try {
      event = verifyWebhookSignature(req.rawBody, req.headers['stripe-signature']);
    } catch (err) {
      return errorResponse(res, err.message, err.status || 400);
    }

    try {
      await handleWebhookEvent(event);
      return res.status(200).json({ received: true });
    } catch (err) {
      console.error(`Stripe webhook handler failed: ${err.message}`);
      return errorResponse(res, 'Webhook handler failed', 500);
    }
  })
);

// Customer: start a hosted Stripe Checkout session for unpaid orders.
router.post(
  '/payments/stripe/checkout',
  protect,
  asyncHandler(async (req, res) => {
    const { orderIds } = validate(checkoutSchema, req.body);
    const checkout = await createCheckoutSession({ orderIds, user: req.user });
    return success(
      res,
      { sessionId: checkout.sessionId, url: checkout.url },
      'Stripe Checkout session created'
    );
  })
);

// Customer / admin: read-only payment status for the result pages.
router.get(
  '/payments/stripe/status',
  protect,
  asyncHandler(async (req, res) => {
    const { session_id } = validate(statusQuerySchema, req.query);
    const result = await getPaymentStatus(session_id, req.user);
    return success(res, result, 'Payment status fetched');
  })
);

export default router;
