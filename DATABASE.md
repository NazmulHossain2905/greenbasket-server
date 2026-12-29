# GreenBasket – MongoDB Database Structure

Database: `greenbasket` (configurable via `DB_NAME`)

## Collections

### users
| Field | Type | Notes |
| --- | --- | --- |
| _id | ObjectId | |
| name | String | required |
| email | String | required, unique, lowercase |
| password | String | bcrypt hash for legacy seeded Express users only |
| photo | String | URL |
| role | String | `admin` \| `storeManager` \| `customer` |
| status | String | `active` \| `inactive` (admin can deactivate managers) |
| phone, address | String | profile fields |
| resetToken, resetTokenExpires | String/Date | hashed forgot-password code |
| timestamps | Date | createdAt / updatedAt |

### stores
| Field | Type | Notes |
| --- | --- | --- |
| name | String | required, unique |
| slug | String | unique, generated |
| logo, address, phone | String | |
| manager | ObjectId → users | the assigned Store Manager (1 store per manager) |

### categories
| Field | Type | Notes |
| --- | --- | --- |
| name | String | required, unique (Fruits, Vegetables, Dairy & Eggs, Meat & Fish, Rice & Grains, Bakery, Pantry, Beverages, Snacks, Household) |
| slug | String | unique |
| image | String | |

### products
| Field | Type | Notes |
| --- | --- | --- |
| name, description, image | String | |
| category | ObjectId → categories | required |
| store | ObjectId → stores | required (enforced server-side from the manager's session) |
| price | Number | regular price |
| discountPrice | Number | active offer when < price, else null |
| unit | String | kg / piece / litre / dozen / bundle / box / gram |
| stock | Number | 0 = out of stock, ≤10 = low stock |
| featured | Boolean | shown on home page |
| virtuals | | hasDiscount, discountPercent, availability |

### orders
| Field | Type | Notes |
| --- | --- | --- |
| orderNumber | String | unique, `GB-YYMMDD-XXXXXX` |
| customer | ObjectId → users | |
| store | ObjectId → stores | one order per store per checkout |
| items[] | Array | { product, name, image, unit, price (charged), regularPrice, quantity, lineTotal } |
| deliveryInfo | Object | { name, phone, address } |
| subtotal, discount, deliveryCharge, totalAmount | Number | **computed on the backend only** (delivery 60 BDT, free ≥1000 BTT) |
| paymentMethod | String | `cod` \| `stripe` |
| paymentStatus | String | `unpaid` → `paid` (COD marked paid on delivery; Stripe after signed webhook), `failed` / `cancelled` / `refunded` |
| paymentTime | Date | |
| orderStatus | String | `pending` → `confirmed` → `ready` → `out-for-delivery` → `delivered` / `cancelled` |
| stripeSessionId, stripePaymentIntentId | String | Stripe Checkout Session (`cs_...`) and PaymentIntent (`pi_...`) IDs |
| stockRestored | Boolean | Guards against restoring stock twice |

### transactions
| Field | Type | Notes |
| --- | --- | --- |
| transactionId | String | unique: `<cs_id>:<orderNumber>` (Stripe) or `COD-GB-...` (cash) |
| order | ObjectId → orders | |
| orderNumber, customerName, customerEmail | String | display copies |
| customer | ObjectId → users | |
| amount, currency | Number, String | Amount and `BDT` / Stripe currency |
| status | String | `Pending` \| `Paid` \| `Failed` \| `Cancelled` \| `Refunded` |
| method | String | `stripe` \| `cod` |
| stripeSessionId, stripePaymentIntentId | String | Stripe session and payment intent IDs |
| paymentTime | Date | |

## Relationships

- One **Store Manager** → one **store** (`stores.manager`)
- One **store** → many **products** (`products.store`)
- One **category** → many **products** (`products.category`)
- One **customer** → many **orders** (`orders.customer`)
- One **order** → many **items** (embedded), belongs to one **store** (`orders.store`)
- One **order** → one/many **transactions** (`transactions.order`)

## Dashboard Analytics (Challenge 3 – aggregation pipelines)

- Admin: counts by role (`$group` on users), store/product `$count`, order status counters via `$cond` inside `$group`, revenue from `paymentStatus: 'Paid'`, orders-per-day (`$dateToString`), revenue by store (`$lookup` stores).
- Manager: product stock buckets (`$cond`), store-scoped order counters, total sales from non-cancelled orders, sales-by-day, top products (`$unwind` items).
- Customer: order status counters, total spent on delivered orders, orders-by-status for the pie chart.
