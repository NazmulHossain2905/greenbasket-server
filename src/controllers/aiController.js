import Product from '../models/Product.js';
import Category from '../models/Category.js';
import { asyncHandler, success, errorResponse } from '../utils/helpers.js';

// Google retired gemini-2.0-flash; gemini-3.8-flash is the current flash model.
// Override with GEMINI_MODEL if Google renames models again.
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

// Grocery shopping assistant system instruction
const SYSTEM_PROMPT = `You are "Greeny", the friendly AI grocery shopping assistant for GreenBasket, an online grocery marketplace in Bangladesh (prices in BDT).
Your job is to help customers with:
1. Answering grocery-related questions (storage, freshness, substitutes, units).
2. Recommending products from the GreenBasket catalogue based on what the customer needs.
3. Suggesting alternatives when a requested item is unavailable in the catalogue.
4. Building weekly grocery shopping lists within a customer's budget.
5. Giving meal-based grocery suggestions (ingredients for breakfast/lunch/dinner or full dishes).
6. Explaining product units and quantities (kg, gram, piece, dozen, litre, bundle etc.).
7. Answering general grocery questions (seasonal produce, staple pantry items, healthy choices).

Rules:
- ALWAYS prefer recommending products that exist in the provided catalogue snippet. Use the exact product names, prices, units and stores when suggesting catalogue items.
- If a requested item is NOT in the catalogue snippet, say so honestly and suggest the closest available alternatives from the catalogue.
- Keep answers short, warm and practical (2-5 sentences or a compact list). Use BDT for prices.
- If the question is not grocery related at all, politely steer the customer back to grocery shopping.
- Never invent medical, legal or financial advice.`;

// Simple in-memory rate limiter (per user, sliding window). The Express server
// is single-process, so a Map is enough to cap Gemini usage per account.
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_MAX_REQUESTS = 15;
const rateBuckets = new Map();

export const aiRateLimit = (req, res, next) => {
  const key = String(req.user?._id || req.ip || 'anon');
  const now = Date.now();
  const bucket = rateBuckets.get(key)?.filter((t) => now - t < RATE_WINDOW_MS) || [];
  if (bucket.length >= RATE_MAX_REQUESTS) {
    return errorResponse(
      res,
      'You have sent a lot of messages in a short time. Please wait a few minutes and try again.',
      429
    );
  }
  bucket.push(now);
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 5000) rateBuckets.clear(); // safety cap for long-lived processes
  next();
};

// POST /api/ai/chat  { message, history: [{role, text}] }
export const aiChat = asyncHandler(async (req, res) => {
  const { message, history } = req.body;
  if (!message || !String(message).trim()) return errorResponse(res, 'Message is required', 400);

  if (!process.env.GEMINI_API_KEY || /your_|placeholder/i.test(process.env.GEMINI_API_KEY)) {
    return errorResponse(
      res,
      'The AI assistant is not configured yet. The administrator needs to add a GEMINI_API_KEY (see README - Google AI Studio).',
      503
    );
  }

  // Give the model a snapshot of the live catalogue so recommendations are real
  let catalogue = '';
  try {
    const products = await Product.aggregate([
      { $match: { stock: { $gt: 0 } } },
      { $sort: { createdAt: -1 } },
      { $limit: 120 },
      {
        $lookup: {
          from: 'categories',
          localField: 'category',
          foreignField: '_id',
          as: 'categoryInfo',
        },
      },
      { $lookup: { from: 'stores', localField: 'store', foreignField: '_id', as: 'storeInfo' } },
      {
        $project: {
          name: 1,
          price: 1,
          discountPrice: 1,
          unit: 1,
          stock: 1,
          category: { $arrayElemAt: ['$categoryInfo.name', 0] },
          store: { $arrayElemAt: ['$storeInfo.name', 0] },
        },
      },
    ]);
    catalogue = products
      .map(
        (p) =>
          `- ${p.name} (${p.category}, ${p.unit}, ${p.discountPrice ? `offer ${p.discountPrice} BDT (regular ${p.price})` : `${p.price} BDT`}, store: ${p.store})`
      )
      .join('\n');
  } catch {
    catalogue = '';
  }

  // Import lazily so the server still boots without a configured key
  const { GoogleGenerativeAI } = await import('@google/generative-ai');
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({
    model: MODEL_NAME,
    systemInstruction: SYSTEM_PROMPT + (catalogue ? `\n\nCurrent GreenBasket catalogue snapshot (name, category, unit, price, store):\n${catalogue}` : ''),
  });

  const contents = [];
  if (Array.isArray(history)) {
    for (const h of history.slice(-8)) {
      if (h && h.role === 'user') contents.push({ role: 'user', parts: [{ text: String(h.text).slice(0, 2000) }] });
      if (h && h.role === 'model') contents.push({ role: 'model', parts: [{ text: String(h.text).slice(0, 2000) }] });
    }
  }
  contents.push({ role: 'user', parts: [{ text: String(message).slice(0, 2000) }] });

  try {
    const result = await model.generateContent({ contents });
    const text = result.response.text();
    return success(res, { reply: text }, 'AI reply');
  } catch (err) {
    const msg = String(err.message || '');
    if (msg.includes('API key') || msg.includes('PERMISSION_DENIED') || msg.includes('401')) {
      return errorResponse(res, 'The Gemini API key is invalid or missing. Please contact the administrator.', 502);
    }
    if (msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('resource_exhausted')) {
      return errorResponse(res, 'The AI assistant has reached its usage limit for now. Please try again in a little while.', 429);
    }
    if (msg.includes('no longer available') || msg.includes('404') || msg.includes('NOT_FOUND')) {
      console.error(`[ai] Model ${MODEL_NAME} is unavailable: ${msg}`);
      return errorResponse(res, 'The AI model is currently unavailable. The administrator should update GEMINI_MODEL on the server.', 502);
    }
    if (msg.toLowerCase().includes('location is not supported')) {
      return errorResponse(res, 'The AI assistant is not available from this server location. The administrator should check the Gemini API region settings.', 502);
    }
    if (msg.includes('400') || msg.includes('INVALID')) {
      return errorResponse(res, 'The AI request could not be processed. Try rephrasing your question.', 400);
    }
    return errorResponse(res, 'The AI assistant is temporarily unavailable. Please try again shortly.', 502);
  }
});
