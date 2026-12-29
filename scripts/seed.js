// Seed script: populates the database with categories, users, stores and products
// so every dashboard has real data. Run: npm run seed
import 'dotenv/config';
import mongoose from 'mongoose';
import { hashPassword } from '@better-auth/utils/password';
import User from '../src/models/User.js';
import Store from '../src/models/Store.js';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/greenbasket';

const img = (key) => {
  const v = IMAGES[key];
  if (!v) return '';
  if (v.startsWith('http')) return v;
  return `https://images.unsplash.com/photo-${v}?auto=format&fit=crop&w=800&q=70`;
};

// Verified reachable Unsplash photo ids (checked before seeding)
const IMAGES = {
  tomato: '1584270354949-c26b0d5b4a0c',
  carrot: '1518977676601-b53f82aba655',
  broccoli: '1587735243615-c03f25aaff15',
  spinach: '1576045057995-568f588f82fb',
  potato: '1447175008436-054170c2e979',
  onion: '1550583724-b2692b85b150',
  banana: '1571771894821-ce9b6c11b08e',
  apple: '1560806887-1e4cd0b6cbd6',
  orange: '1542838132-92c53300491e',
  mango: '1553279768-865429fa0078',
  grapes: '1537640538966-79f369143f8f',
  strawberry: '1464965911861-746a04b4bca6',
  milk: '1449300079323-02e209d9d3a6',
  yogurt: '1571212515416-fef01fc43637',
  cheese: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/60de8fec1a60.png',
  butter: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/32c9cb42b3d8.jpg',
  eggs: '1511381939415-e44015466834',
  chicken: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/ea2d167b81e4.jpg',
  fish: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/e5cffd3c9f8d.jpg',
  beef: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/67c68961e26a.webp',
  rice: '1586201375761-83865001e31c',
  lentils: '1541544741938-0af808871cc0',
  bread: '1509440159596-0249088772ff',
  flour: '1540914124281-4bd1ea207475',
  oil: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/30bec576b13d.jpg',
  salt: '1596040033229-a9821ebd058d',
  sugar: '1601050690597-df0568f70950',
  tea: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/8cff3dd51614.jpg',
  juice: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/42700a1da206.jpg',
  water: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/a4f341952c9c.jpg',
  snacks: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/a71b42c5acfe.jpg',
  biscuits: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/998180330ccd.jpg',
  noodles: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/a6670539ec09.jpg',
  honey: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/81239852dbf1.jpg',
  coffee: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/89f67004a788.jpg',
  shampoo: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/c95653993374.jpg',
  soap: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/d2cbe7e55103.jpg',
  detergent: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/61bb32b80ded.jpg',
};

const CATEGORIES = [
  { name: 'Fruits', slug: 'fruits' },
  { name: 'Vegetables', slug: 'vegetables' },
  { name: 'Dairy & Eggs', slug: 'dairy-eggs' },
  { name: 'Meat & Fish', slug: 'meat-fish' },
  { name: 'Rice & Grains', slug: 'rice-grains' },
  { name: 'Bakery', slug: 'bakery' },
  { name: 'Pantry', slug: 'pantry' },
  { name: 'Beverages', slug: 'beverages' },
  { name: 'Snacks', slug: 'snacks' },
  { name: 'Household', slug: 'household' },
];

const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');

async function main() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI, { dbName: process.env.DB_NAME || 'greenbasket' });
  console.log('Connected. Clearing old data...');
  await Promise.all([
    User.deleteMany({}),
    Store.deleteMany({}),
    Category.deleteMany({}),
    Product.deleteMany({}),
    mongoose.connection.db.collection('account').deleteMany({}),
    mongoose.connection.db.collection('session').deleteMany({}),
    mongoose.connection.db.collection('verification').deleteMany({}),
  ]);

  // BetterAuth stores credentials in its `account` collection (scrypt hashes),
  // while `users` holds profile/role fields shared with the Mongoose model.
  const createAuthUser = async ({ name, email, password, photo, role, managerStatus = 'none', isActive = true, phone = '', address = '' }) => {
    const user = await User.create({ name, email, photo, role, managerStatus, isActive, phone, address, emailVerified: true });
    await mongoose.connection.db.collection('account').insertOne({
      userId: user._id, // ObjectId, matching @better-auth/mongo-adapter lookups
      providerId: 'credential',
      accountId: String(user._id),
      password: await hashPassword(password),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return user;
  };

  // ---------- Users ----------
  const admin = await createAuthUser({
    name: 'GreenBasket Admin',
    email: 'admin@greenbasket.com',
    password: 'Admin123',
    photo: 'https://ui-avatars.com/api/?name=GreenBasket+Admin&background=16a34a&color=fff',
    role: 'admin',
  });

  const managersData = [
    { name: 'Rahim Uddin', email: 'manager1@greenbasket.com', store: 'Dhaka Fresh Mart', address: 'House 12, Road 5, Dhanmondi, Dhaka', phone: '01711-000001' },
    { name: 'Karim Miah', email: 'manager2@greenbasket.com', store: 'Chattogram Bazar Store', address: 'GEC Circle, Chattogram', phone: '01711-000002' },
    { name: 'Salma Khatun', email: 'manager3@greenbasket.com', store: 'Sylhet Organic House', address: 'Zindabazar, Sylhet', phone: '01711-000003' },
  ];
  const managers = [];
  for (const m of managersData) {
    const user = await createAuthUser({
      name: m.name,
      email: m.email,
      password: 'Manager123',
      photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(m.name)}&background=0d9488&color=fff`,
      role: 'storeManager',
      managerStatus: 'approved',
      isActive: true,
    });
    const store = await Store.create({
      name: m.store,
      slug: slugify(m.store),
      address: m.address,
      phone: m.phone,
      manager: user._id,
      logo: `https://ui-avatars.com/api/?name=${encodeURIComponent(m.store)}&background=16a34a&color=fff&size=128`,
    });
    user.assignedStore = store._id;
    await user.save();
    managers.push({ user, store });
  }

  const customersData = [
    { name: 'Test Customer', email: 'customer@greenbasket.com' },
    { name: 'Nusrat Jahan', email: 'nusrat@example.com' },
    { name: 'Tanvir Hasan', email: 'tanvir@example.com' },
  ];
  const customers = [];
  for (const c of customersData) {
    customers.push(
      await createAuthUser({
        name: c.name,
        email: c.email,
        password: 'Customer123',
        photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(c.name)}&background=6366f1&color=fff`,
        role: 'customer',
        address: 'Mirpur 10, Dhaka',
        phone: '01811-000000',
      })
    );
  }

  // ---------- Categories ----------
  const categories = [];
  for (const c of CATEGORIES) {
    categories.push(await Category.create({ name: c.name, slug: c.slug }));
  }
  const cat = (slug) => categories.find((c) => c.slug === slug)._id;

  // ---------- Products ----------
  // [name, categorySlug, imageKey, unit, price, discountPrice|null, stock, featured, description]
  const productsData = [
    ['Fresh Tomato', 'vegetables', 'tomato', 'kg', 60, 45, 80, true, 'Farm-fresh ripe tomatoes, perfect for curries and salads. Hand-picked every morning.'],
    ['Organic Carrot', 'vegetables', 'carrot', 'kg', 90, 70, 60, true, 'Sweet, crunchy organic carrots rich in Vitamin A. Great for salads, soups and juices.'],
    ['Green Broccoli', 'vegetables', 'broccoli', 'kg', 120, null, 45, true, 'Fresh green broccoli heads full of fibre and vitamins. Ideal for stir-fry and soups.'],
    ['Baby Spinach', 'vegetables', 'spinach', 'bundle', 40, 30, 70, false, 'Tender baby spinach leaves, washed and ready to cook. Rich in iron.'],
    ['Golden Potato', 'vegetables', 'potato', 'kg', 35, 28, 150, true, 'Versatile golden potatoes, great for fries, curries and mash.'],
    ['Red Onion', 'vegetables', 'onion', 'kg', 55, null, 120, false, 'Pungent red onions, an everyday kitchen essential.'],
    ['Farm Banana (Sagar)', 'fruits', 'banana', 'dozen', 90, 75, 50, true, 'Naturally ripened Sagar bananas. A healthy snack for the whole family.'],
    ['Red Apple (Imported)', 'fruits', 'apple', 'kg', 260, 220, 40, true, 'Crisp, juicy imported red apples. Great for lunchboxes and desserts.'],
    ['Valencia Orange', 'fruits', 'orange', 'kg', 180, null, 55, false, 'Sweet and tangy Valencia oranges, full of Vitamin C.'],
    ['Himsagar Mango', 'fruits', 'mango', 'kg', 220, 180, 35, false, 'Seasonal Himsagar mangoes, famous for their sweet aroma and taste.'],
    ['Black Grapes', 'fruits', 'grapes', 'kg', 200, 160, 30, false, 'Seedless black grapes, sweet and juicy.'],
    ['Strawberry', 'fruits', 'strawberry', 'box', 150, 120, 25, false, 'Fresh strawberries in a 250g box. Perfect for smoothies and desserts.'],
    ['Full Cream Milk 1L', 'dairy-eggs', 'milk', 'litre', 95, null, 100, true, 'Pasteurised full cream milk from trusted local dairy farms.'],
    ['Sweet Yogurt 500g', 'dairy-eggs', 'yogurt', 'gram', 90, 75, 60, false, 'Creamy sweet yogurt (mishti doi style), made fresh daily.'],
    ['Cheddar Cheese 200g', 'dairy-eggs', 'cheese', 'gram', 320, null, 35, false, 'Aged cheddar cheese block, perfect for sandwiches and pasta.'],
    ['Butter 100g', 'dairy-eggs', 'butter', 'gram', 160, 135, 50, false, 'Smooth salted butter made from fresh cream.'],
    ['Farm Eggs', 'dairy-eggs', 'eggs', 'dozen', 140, 120, 80, true, 'Fresh brown eggs from free-range hens, checked for quality.'],
    ['Chicken Breast', 'meat-fish', 'chicken', 'kg', 320, 290, 40, true, 'Skinless, boneless chicken breast, fresh and hygienically packed.'],
    ['Rui Fish (Cleaned)', 'meat-fish', 'fish', 'kg', 350, null, 20, false, 'Fresh Rui fish, cleaned and cut on request. Sourced from Padma river.'],
    ['Beef Boneless', 'meat-fish', 'beef', 'kg', 750, 700, 15, false, 'Premium boneless beef, freshly cut and packed.'],
    ['Miniket Rice 5kg', 'rice-grains', 'rice', 'kg', 82, 72, 200, true, 'Premium Miniket rice, polished and stone-free. 5kg bag.'],
    ['Red Lentil (Masoor) 1kg', 'rice-grains', 'lentils', 'kg', 130, 115, 100, false, 'High-quality red lentils, perfect for everyday dal.'],
    ['Fresh Bread', 'bakery', 'bread', 'piece', 60, null, 40, false, 'Soft white sandwich bread, baked fresh every morning.'],
    ['All Purpose Flour (Moida) 1kg', 'bakery', 'flour', 'kg', 75, null, 90, false, 'Fine all purpose flour for rotis, cakes and pastries.'],
    ['Soybean Oil 1L', 'pantry', 'oil', 'litre', 190, 175, 110, true, 'Refined soybean cooking oil, cholesterol free.'],
    ['Iodized Salt 1kg', 'pantry', 'salt', 'kg', 30, null, 150, false, 'Pure iodized salt for everyday cooking.'],
    ['Sugar 1kg', 'pantry', 'sugar', 'kg', 135, 120, 120, false, 'Refined white sugar, free flowing.'],
    ['Tea Leaves 400g', 'pantry', 'tea', 'gram', 240, 200, 70, false, 'Premium blended tea leaves for perfect cups of cha.'],
    ['Orange Juice 1L', 'beverages', 'juice', 'litre', 220, null, 45, false, '100% orange juice with no added sugar. Keep refrigerated.'],
    ['Mineral Water 1L', 'beverages', 'water', 'litre', 20, 15, 300, false, 'Purified mineral water, safe for drinking.'],
    ['Potato Chips', 'snacks', 'snacks', 'piece', 35, 30, 200, false, 'Crispy salted potato chips, family pack.'],
    ['Butter Biscuits', 'snacks', 'biscuits', 'piece', 50, null, 90, false, 'Rich butter biscuits, great with tea.'],
    ['Instant Noodles', 'snacks', 'noodles', 'piece', 25, 20, 250, false, 'Quick-cooking instant noodles, masala flavour.'],
    ['Pure Honey 500g', 'pantry', 'honey', 'gram', 450, 400, 30, false, '100% pure natural honey from Sundarbans apiaries.'],
    ['Ground Coffee 250g', 'beverages', 'coffee', 'gram', 550, null, 20, false, 'Arabica ground coffee, medium roast.'],
    ['Anti-Dandruff Shampoo', 'household', 'shampoo', 'piece', 280, 240, 40, false, 'Gentle anti-dandruff shampoo for all hair types.'],
    ['Bath Soap 3-Pack', 'household', 'soap', 'piece', 120, null, 80, false, 'Moisturising bath soap, pack of 3.'],
    ['Laundry Detergent 1kg', 'household', 'detergent', 'kg', 210, 185, 60, false, 'Tough on stains, gentle on clothes. 1kg powder.'],
  ];

  // distribute products across the three stores
  const products = [];
  for (let i = 0; i < productsData.length; i++) {
    const [name, categorySlug, imgKey, unit, price, discountPrice, stock, featured, description] = productsData[i];
    const store = managers[i % 3].store;
    products.push(
      await Product.create({
        name,
        description,
        image: img(imgKey),
        category: cat(categorySlug),
        store: store._id,
        price,
        discountPrice,
        unit,
        stock,
        featured,
      })
    );
  }

  // out-of-stock example so dashboards show real variety
  await Product.create({
    name: 'Imported Avocado',
    description: 'Creamy Hass avocados, imported and fresh.',
    image: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/f613c2d843cb.jpeg',
    category: cat('fruits'),
    store: managers[0].store._id,
    price: 400,
    discountPrice: null,
    unit: 'kg',
    stock: 0,
    featured: false,
  });

  console.log('Seed complete:');
  console.log('  Admin       : admin@greenbasket.com / Admin123');
  console.log('  Manager 1   : manager1@greenbasket.com / Manager123 (Dhaka Fresh Mart)');
  console.log('  Manager 2   : manager2@greenbasket.com / Manager123 (Chattogram Bazar Store)');
  console.log('  Manager 3   : manager3@greenbasket.com / Manager123 (Sylhet Organic House)');
  console.log('  Customer    : customer@greenbasket.com / Customer123');
  console.log(`  Created: ${categories.length} categories, ${managers.length} stores, ${products.length + 1} products, ${customers.length + 1} customers + admin + 3 managers`);

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
