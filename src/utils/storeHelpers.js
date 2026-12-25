// Simple in-memory store manager registration queue.
// When a user registers as a Store Manager, a store is created and assigned
// automatically with a pending status, so managers always have a store to manage.
import Store from '../models/Store.js';

const slugify = (name) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-') + '-' + Math.random().toString(36).slice(2, 7);

const createStoreForManager = async (managerId, storeName) => {
  const base = (storeName || `GreenBasket Store ${Math.floor(Math.random() * 900 + 100)}`).trim();
  let name = base;
  // ensure unique name + slug
  for (let i = 0; i < 5; i++) {
    const slug = slugify(name);
    const exists = await Store.findOne({ $or: [{ name }, { slug }] });
    if (!exists) {
      return await Store.create({ name, slug, manager: managerId });
    }
    name = `${base} ${Math.floor(Math.random() * 900 + 100)}`;
  }
  return await Store.create({ name: base + ' ' + Date.now(), slug: slugify(base + Date.now()), manager: managerId });
};

export { createStoreForManager };
