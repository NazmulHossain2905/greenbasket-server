import { z } from 'zod';
import { isValidObjectId } from '../utils/helpers.js';

const objectId = z.string().refine(isValidObjectId, 'Invalid ID format');

export const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: objectId,
        quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
      })
    )
    .min(1, 'Your cart is empty')
    .max(100, 'Too many items in the cart'),
  deliveryInfo: z.object({
    name: z.string().trim().min(2, 'Customer name is required').max(120),
    phone: z.string().trim().regex(/^[0-9+\-\s]{6,20}$/, 'Enter a valid contact number'),
    address: z.string().trim().min(10, 'Please enter your full address').max(500),
  }),
  paymentMethod: z.enum(['cod', 'stripe']),
});

export const checkoutSchema = z.object({
  orderIds: z.array(objectId).min(1, 'At least one order is required').max(20),
});

export const statusQuerySchema = z.object({
  session_id: z.string().trim().min(1, 'session_id is required').max(255),
});

export const transactionFilterSchema = z.object({
  status: z.enum(['Paid', 'Pending', 'Failed', 'Cancelled', 'Refunded']).optional(),
});

/** Throws an error with HTTP status 400 when validation fails. */
export const validate = (schema, data) => {
  const result = schema.safeParse(data);
  if (!result.success) {
    const err = new Error(result.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '));
    err.status = 400;
    throw err;
  }
  return result.data;
};

// Admin -> approve a pending store manager with a store assignment
export const approveManagerSchema = z
  .object({
    storeId: objectId.optional(), // assign an existing (unclaimed) store
    newStoreName: z.string().trim().min(2, 'Store name is too short').max(120).optional(),
    storeAddress: z.string().trim().max(300).optional(),
    storePhone: z.string().trim().max(30).optional(),
  })
  .refine((v) => v.storeId || v.newStoreName, {
    message: 'Select an existing store or provide a new store name',
  });
