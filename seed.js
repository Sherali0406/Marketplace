import { readFileSync } from 'node:fs';
import { faker } from '@faker-js/faker';

const N = { categories: 20, products: 10_000, customers: 2_000, reviews: 30_000, orders: 20_000 };
const rand = (min, max) => faker.number.int({ min, max });
const pastDate = (days) => faker.date.recent({ days });

// Bo'sh bazada jadvallarni yaratib, soxta ma'lumot bilan to'ldiradi. server.js baza bo'sh bo'lsa chaqiradi.
export async function seed(db) {
  faker.seed(42); // har safar bir xil ma'lumot

  // Bitta so'rovda minglab qator: har ustun massiv bo'lib unnest() ga beriladi
  const bulk = (table, cols, types, rows) =>
    db.query(
      `INSERT INTO ${table} (${cols.join(',')}) SELECT * FROM unnest(${types.map((t, i) => `$${i + 1}::${t}[]`).join(',')})`,
      cols.map((_, i) => rows.map((r) => r[i])),
    );

  await db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

  const categories = faker.helpers.uniqueArray(faker.commerce.department, N.categories);
  await bulk('categories', ['name'], ['text'], categories.map((c) => [c]));

  const products = Array.from({ length: N.products }, (_, i) => [
    rand(1, categories.length),
    faker.commerce.productName(),
    faker.commerce.productDescription(),
    faker.commerce.price({ min: 1, max: 2000 }),
    faker.helpers.weightedArrayElement([{ weight: 1, value: 0 }, { weight: 9, value: rand(1, 500) }]),
    `https://picsum.photos/seed/${i + 1}/400/300`,
    pastDate(730),
  ]);
  await bulk('products',
    ['category_id', 'name', 'description', 'price', 'stock', 'image_url', 'created_at'],
    ['int', 'text', 'text', 'numeric', 'int', 'text', 'timestamptz'], products);

  await bulk('customers', ['name', 'email', 'city', 'created_at'], ['text', 'text', 'text', 'timestamptz'],
    Array.from({ length: N.customers }, (_, i) => {
      const [first, last] = [faker.person.firstName(), faker.person.lastName()];
      return [`${first} ${last}`, `${first}.${last}${i}@example.com`.toLowerCase(), faker.location.city(), pastDate(730)];
    }));

  await bulk('reviews', ['product_id', 'customer_id', 'rating', 'text', 'created_at'],
    ['int', 'int', 'int', 'text', 'timestamptz'],
    Array.from({ length: N.reviews }, () => [
      rand(1, N.products), rand(1, N.customers),
      faker.helpers.weightedArrayElement([1, 2, 3, 4, 5].map((v) => ({ value: v, weight: v }))),
      faker.lorem.sentences({ min: 1, max: 3 }), pastDate(365),
    ]));

  const statuses = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
  await bulk('orders', ['customer_id', 'status', 'created_at'], ['int', 'text', 'timestamptz'],
    Array.from({ length: N.orders }, () => [rand(1, N.customers), faker.helpers.arrayElement(statuses), pastDate(365)]));

  const items = [];
  for (let o = 1; o <= N.orders; o++)
    for (let k = rand(1, 5); k > 0; k--) {
      const pid = rand(1, N.products);
      items.push([o, pid, rand(1, 4), products[pid - 1][3]]);
    }
  await bulk('order_items', ['order_id', 'product_id', 'qty', 'price'], ['int', 'int', 'int', 'numeric'], items);

  // Hosilaviy maydonlarni SQL bilan hisoblash
  await db.exec(`
    UPDATE orders o SET total = s.sum FROM
      (SELECT order_id, SUM(qty * price) AS sum FROM order_items GROUP BY order_id) s WHERE s.order_id = o.id;
    UPDATE products p SET rating = s.avg, reviews_count = s.cnt FROM
      (SELECT product_id, ROUND(AVG(rating), 2) AS avg, COUNT(*) AS cnt FROM reviews GROUP BY product_id) s
      WHERE s.product_id = p.id;
  `);

  return `${categories.length} categories, ${N.products} products, ${N.customers} customers, ` +
    `${N.reviews} reviews, ${N.orders} orders, ${items.length} order items`;
}
