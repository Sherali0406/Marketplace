import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { PGlite } from '@electric-sql/pglite';
import swaggerUi from 'swagger-ui-express';
import { randomUUID } from 'node:crypto';
import openapi from './openapi.js';
import { seed } from './seed.js';

// PGlite — Node ichida ishlaydigan haqiqiy PostgreSQL. Ma'lumot ./data papkasida saqlanadi.
const db = await PGlite.create('./data');
const app = express();
app.use(cors(), express.json());
app.use('/uploads', express.static('uploads'));

// --- Hujjat: /docs (Swagger UI), /openapi.json (xom spec) ----------------------
app.get('/', (req, res) => res.redirect('/docs'));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, {
  customSiteTitle: 'Marketplace API',
  swaggerOptions: { docExpansion: 'none', tryItOutEnabled: true, displayRequestDuration: true, filter: true },
}));

// --- Helpers ---------------------------------------------------------------
class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
const notFound = (what) => new HttpError(404, `${what} not found`);

function paging(q) {
  const page = Math.max(1, parseInt(q.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit) || 20));
  return { page, limit, offset: (page - 1) * limit };
}
const pageMeta = ({ page, limit }, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

// Dinamik WHERE: add('price >= ?', 10) -> "price >= $1", params [10]
function whereBuilder() {
  const parts = [], params = [];
  return {
    params,
    add(sql, value) { params.push(value); parts.push(sql.replaceAll('?', `$${params.length}`)); },
    raw(sql) { parts.push(sql); },
    toString() { return parts.length ? `WHERE ${parts.join(' AND ')}` : ''; },
  };
}

// ?sort=price yoki ?sort=-price (kamayish bo'yicha)
function orderBy(sort, allowed, fallback, idCol = 'id') {
  if (!sort) return `ORDER BY ${fallback}`;
  const desc = sort.startsWith('-');
  const col = allowed[desc ? sort.slice(1) : sort];
  if (!col) throw new HttpError(400, `Invalid sort. Allowed: ${Object.keys(allowed).join(', ')} (prefix "-" for desc)`);
  return `ORDER BY ${col} ${desc ? 'DESC' : 'ASC'}, ${idCol}`;
}

// Body validatsiyasi: { field: [required, check, message] }
function validate(body, rules, partial = false) {
  const errors = {};
  for (const [field, [required, ok, msg]] of Object.entries(rules)) {
    if (body?.[field] === undefined) { if (required && !partial) errors[field] = 'required'; }
    else if (!ok(body[field])) errors[field] = msg;
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'Validation failed', errors);
}
const isStr = (min, max) => (v) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const isInt = (min, max = Infinity) => (v) => Number.isInteger(v) && v >= min && v <= max;

// --- Categories --------------------------------------------------------------
app.get('/categories', async (req, res) => {
  const { rows } = await db.query(`
    SELECT c.id, c.name, COUNT(p.id)::int AS "productCount"
    FROM categories c LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id ORDER BY c.name`);
  res.json(rows);
});

// --- Products ----------------------------------------------------------------
const PRODUCT = `p.id, p.name, p.description, p.price::float AS price, p.stock, p.rating::float AS rating,
  p.reviews_count AS "reviewsCount", p.image_url AS "imageUrl", p.category_id AS "categoryId", p.created_at AS "createdAt"`;
const PRODUCT_RULES = {
  name: [true, isStr(2, 200), 'string, 2-200 chars'],
  price: [true, (v) => typeof v === 'number' && v > 0 && v < 1e8, 'positive number'],
  stock: [true, isInt(0), 'integer >= 0'],
  categoryId: [true, isInt(1), 'integer'],
  description: [false, isStr(0, 5000), 'string, max 5000 chars'],
  imageUrl: [false, isStr(0, 1000), 'string'],
};
const PRODUCT_COLUMNS = { name: 'name', price: 'price', stock: 'stock', categoryId: 'category_id', description: 'description', imageUrl: 'image_url' };

app.get('/products', async (req, res) => {
  const q = req.query, pager = paging(q), w = whereBuilder();
  if (q.category) w.add('p.category_id = ?', q.category);
  if (q.minPrice) w.add('p.price >= ?', q.minPrice);
  if (q.maxPrice) w.add('p.price <= ?', q.maxPrice);
  if (q.minRating) w.add('p.rating >= ?', q.minRating);
  if (q.q) w.add('p.name ILIKE ?', `%${q.q}%`);
  if (q.inStock === 'true') w.raw('p.stock > 0');
  const order = orderBy(q.sort, { price: 'price', rating: 'rating', name: 'name', createdAt: 'created_at' }, 'id');

  // ponytail: OFFSET katta sahifalarda sekinlashadi — chuqur scroll uchun /products/cursor
  const [{ rows }, count] = await Promise.all([
    db.query(`SELECT ${PRODUCT} FROM products p ${w} ${order} LIMIT ${pager.limit} OFFSET ${pager.offset}`, w.params),
    db.query(`SELECT COUNT(*)::int AS n FROM products p ${w}`, w.params),
  ]);
  res.json({ data: rows, meta: pageMeta(pager, count.rows[0].n) });
});

// Infinite scroll uchun: ?after=<oxirgi id>&limit=20
app.get('/products/cursor', async (req, res) => {
  const { limit } = paging(req.query);
  const { rows } = await db.query(
    `SELECT ${PRODUCT} FROM products p WHERE p.id > $1 ORDER BY p.id LIMIT ${limit + 1}`, [req.query.after || 0]);
  const hasMore = rows.length > limit;
  const data = rows.slice(0, limit);
  res.json({ data, nextCursor: hasMore ? data.at(-1).id : null });
});

app.get('/products/:id', async (req, res) => {
  const { rows: [product] } = await db.query(`
    SELECT ${PRODUCT}, json_build_object('id', c.id, 'name', c.name) AS category
    FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = $1`, [req.params.id]);
  if (!product) throw notFound('Product');
  const { rows: reviews } = await db.query(`
    SELECT r.id, r.rating, r.text, r.created_at AS "createdAt",
           json_build_object('id', cu.id, 'name', cu.name) AS customer
    FROM reviews r JOIN customers cu ON cu.id = r.customer_id
    WHERE r.product_id = $1 ORDER BY r.created_at DESC LIMIT 5`, [req.params.id]);
  res.json({ ...product, latestReviews: reviews });
});

app.post('/products', async (req, res) => {
  validate(req.body, PRODUCT_RULES);
  const fields = Object.keys(PRODUCT_COLUMNS).filter((f) => req.body[f] !== undefined);
  const { rows } = await db.query(
    `INSERT INTO products AS p (${fields.map((f) => PRODUCT_COLUMNS[f])})
     VALUES (${fields.map((_, i) => `$${i + 1}`)}) RETURNING ${PRODUCT}`,
    fields.map((f) => req.body[f]));
  res.status(201).json(rows[0]);
});

// PUT — hamma majburiy maydonlar kerak, PATCH — faqat o'zgarganlari
const updateProduct = (partial) => async (req, res) => {
  validate(req.body, PRODUCT_RULES, partial);
  const fields = Object.keys(PRODUCT_COLUMNS).filter((f) => req.body[f] !== undefined);
  if (!fields.length) throw new HttpError(422, 'No fields to update');
  const { rows } = await db.query(
    `UPDATE products p SET ${fields.map((f, i) => `${PRODUCT_COLUMNS[f]} = $${i + 2}`)}
     WHERE p.id = $1 RETURNING ${PRODUCT}`,
    [req.params.id, ...fields.map((f) => req.body[f])]);
  if (!rows[0]) throw notFound('Product');
  res.json(rows[0]);
};
app.put('/products/:id', updateProduct(false));
app.patch('/products/:id', updateProduct(true));

app.delete('/products/:id', async (req, res) => {
  const { affectedRows } = await db.query('DELETE FROM products WHERE id = $1', [req.params.id]);
  if (!affectedRows) throw notFound('Product');
  res.status(204).end();
});

// --- Reviews -----------------------------------------------------------------
app.get('/products/:id/reviews', async (req, res) => {
  const pager = paging(req.query);
  const order = orderBy(req.query.sort, { rating: 'r.rating', createdAt: 'r.created_at' }, 'r.created_at DESC', 'r.id');
  const [{ rows }, count] = await Promise.all([
    db.query(`
      SELECT r.id, r.rating, r.text, r.created_at AS "createdAt",
             json_build_object('id', cu.id, 'name', cu.name) AS customer
      FROM reviews r JOIN customers cu ON cu.id = r.customer_id
      WHERE r.product_id = $1 ${order} LIMIT ${pager.limit} OFFSET ${pager.offset}`, [req.params.id]),
    db.query('SELECT COUNT(*)::int AS n FROM reviews WHERE product_id = $1', [req.params.id]),
  ]);
  res.json({ data: rows, meta: pageMeta(pager, count.rows[0].n) });
});

app.post('/products/:id/reviews', async (req, res) => {
  validate(req.body, {
    customerId: [true, isInt(1), 'integer'],
    rating: [true, isInt(1, 5), 'integer 1-5'],
    text: [false, isStr(0, 2000), 'string, max 2000 chars'],
  });
  const { rows: [review] } = await db.query(`
    INSERT INTO reviews (product_id, customer_id, rating, text) VALUES ($1, $2, $3, $4)
    RETURNING id, product_id AS "productId", customer_id AS "customerId", rating, text, created_at AS "createdAt"`,
    [req.params.id, req.body.customerId, req.body.rating, req.body.text]);
  await db.query(`
    UPDATE products SET (rating, reviews_count) =
      (SELECT ROUND(AVG(rating), 2), COUNT(*) FROM reviews WHERE product_id = $1) WHERE id = $1`, [req.params.id]);
  res.status(201).json(review);
});

// --- Customers ---------------------------------------------------------------
app.get('/customers', async (req, res) => {
  const q = req.query, pager = paging(q), w = whereBuilder();
  if (q.q) w.add('(name ILIKE ? OR email ILIKE ?)', `%${q.q}%`);
  if (q.city) w.add('city = ?', q.city);
  const order = orderBy(q.sort, { name: 'name', createdAt: 'created_at' }, 'id');
  const [{ rows }, count] = await Promise.all([
    db.query(`SELECT id, name, email, city, created_at AS "createdAt" FROM customers ${w} ${order}
              LIMIT ${pager.limit} OFFSET ${pager.offset}`, w.params),
    db.query(`SELECT COUNT(*)::int AS n FROM customers ${w}`, w.params),
  ]);
  res.json({ data: rows, meta: pageMeta(pager, count.rows[0].n) });
});

app.get('/customers/:id', async (req, res) => {
  const { rows: [customer] } = await db.query(`
    SELECT c.id, c.name, c.email, c.city, c.created_at AS "createdAt",
           COUNT(o.id)::int AS "ordersCount", COALESCE(SUM(o.total), 0)::float AS "totalSpent"
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status <> 'cancelled'
    WHERE c.id = $1 GROUP BY c.id`, [req.params.id]);
  if (!customer) throw notFound('Customer');
  res.json(customer);
});

// --- Orders ------------------------------------------------------------------
const STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
const ORDER = `o.id, o.status, o.total::float AS total, o.created_at AS "createdAt"`;

app.get('/orders', async (req, res) => {
  const q = req.query, pager = paging(q), w = whereBuilder();
  if (q.status) w.add('o.status = ?', q.status);
  if (q.customerId) w.add('o.customer_id = ?', q.customerId);
  if (q.from) w.add('o.created_at >= ?', q.from);
  if (q.to) w.add('o.created_at < ?', q.to);
  const order = orderBy(q.sort, { total: 'o.total', createdAt: 'o.created_at' }, 'o.created_at DESC', 'o.id');
  const [{ rows }, count] = await Promise.all([
    db.query(`
      SELECT ${ORDER}, json_build_object('id', c.id, 'name', c.name) AS customer
      FROM orders o JOIN customers c ON c.id = o.customer_id
      ${w} ${order} LIMIT ${pager.limit} OFFSET ${pager.offset}`, w.params),
    db.query(`SELECT COUNT(*)::int AS n FROM orders o ${w}`, w.params),
  ]);
  res.json({ data: rows, meta: pageMeta(pager, count.rows[0].n) });
});

app.get('/orders/:id', async (req, res) => {
  const { rows: [order] } = await db.query(`
    SELECT ${ORDER}, json_build_object('id', c.id, 'name', c.name, 'email', c.email) AS customer,
      (SELECT json_agg(json_build_object('productId', p.id, 'name', p.name, 'imageUrl', p.image_url,
                                         'qty', oi.qty, 'price', oi.price::float) ORDER BY oi.id)
       FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) AS items
    FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [req.params.id]);
  if (!order) throw notFound('Order');
  res.json(order);
});

// { customerId, items: [{ productId, qty }] } — stock kamayadi, yetmasa 409
app.post('/orders', async (req, res) => {
  validate(req.body, {
    customerId: [true, isInt(1), 'integer'],
    items: [true, (v) => Array.isArray(v) && v.length > 0 && v.length <= 50 &&
      v.every((i) => isInt(1)(i?.productId) && isInt(1, 1000)(i?.qty)), 'array of { productId, qty } (1-50 items)'],
  });
  // Ichida xato (throw) bo'lsa — hamma o'zgarishlar bekor qilinadi (ROLLBACK)
  const order = await db.transaction(async (tx) => {
    let total = 0;
    const lines = [];
    for (const { productId, qty } of req.body.items) {
      const { rows: [p] } = await tx.query(
        'SELECT price, stock FROM products WHERE id = $1 FOR UPDATE', [productId]);
      if (!p) throw new HttpError(422, `Product ${productId} not found`);
      if (p.stock < qty) throw new HttpError(409, `Not enough stock for product ${productId}`, { available: p.stock });
      await tx.query('UPDATE products SET stock = stock - $2 WHERE id = $1', [productId, qty]);
      total += Number(p.price) * qty;
      lines.push([productId, qty, p.price]);
    }
    const { rows: [order] } = await tx.query(
      `INSERT INTO orders AS o (customer_id, total) VALUES ($1, $2) RETURNING ${ORDER}`,
      [req.body.customerId, total.toFixed(2)]);
    for (const [productId, qty, price] of lines)
      await tx.query('INSERT INTO order_items (order_id, product_id, qty, price) VALUES ($1, $2, $3, $4)',
        [order.id, productId, qty, price]);
    return order;
  });
  res.status(201).json(order);
});

// ponytail: cancelled bo'lganda stock qaytarilmaydi — kerak bo'lsa shu yerga qo'shiladi
app.patch('/orders/:id', async (req, res) => {
  validate(req.body, { status: [true, (v) => STATUSES.includes(v), `one of: ${STATUSES.join(', ')}`] });
  const { rows } = await db.query(
    `UPDATE orders o SET status = $2 WHERE o.id = $1 RETURNING ${ORDER}`, [req.params.id, req.body.status]);
  if (!rows[0]) throw notFound('Order');
  res.json(rows[0]);
});

// --- Stats (dashboard / grafiklar uchun) -------------------------------------
app.get('/stats/summary', async (req, res) => {
  const { rows: [s] } = await db.query(`
    SELECT (SELECT COUNT(*)::int FROM products) AS products,
           (SELECT COUNT(*)::int FROM customers) AS customers,
           (SELECT COUNT(*)::int FROM orders) AS orders,
           (SELECT COALESCE(SUM(total), 0)::float FROM orders WHERE status <> 'cancelled') AS revenue`);
  res.json(s);
});

// ?groupBy=day|week|month&from=2026-01-01&to=2026-06-01
app.get('/stats/sales', async (req, res) => {
  const groupBy = req.query.groupBy || 'month';
  if (!['day', 'week', 'month'].includes(groupBy)) throw new HttpError(400, 'groupBy: day | week | month');
  const w = whereBuilder();
  w.raw(`status <> 'cancelled'`);
  if (req.query.from) w.add('created_at >= ?', req.query.from);
  if (req.query.to) w.add('created_at < ?', req.query.to);
  const { rows } = await db.query(`
    SELECT to_char(date_trunc('${groupBy}', created_at), 'YYYY-MM-DD') AS period, COUNT(*)::int AS orders, SUM(total)::float AS revenue
    FROM orders ${w} GROUP BY 1 ORDER BY 1`, w.params);
  res.json(rows);
});

app.get('/stats/top-products', async (req, res) => {
  const { limit } = paging(req.query);
  const { rows } = await db.query(`
    SELECT p.id, p.name, SUM(oi.qty)::int AS sold, SUM(oi.qty * oi.price)::float AS revenue
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    GROUP BY p.id ORDER BY sold DESC LIMIT ${limit}`);
  res.json(rows);
});

app.get('/stats/by-category', async (req, res) => {
  const { rows } = await db.query(`
    SELECT c.id, c.name, COALESCE(SUM(oi.qty * oi.price), 0)::float AS revenue
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    LEFT JOIN order_items oi ON oi.product_id = p.id
    GROUP BY c.id ORDER BY revenue DESC`);
  res.json(rows);
});

// --- Upload: form-data, field nomi "file" -> { url } ---------------------------
const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: 'uploads',
    filename: (req, file, cb) => cb(null, `${randomUUID()}.${IMAGE_EXT[file.mimetype]}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(IMAGE_EXT[file.mimetype] ? null : new HttpError(422, 'Only jpg, png, webp, gif'), true),
});
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(422, 'Field "file" is required');
  res.status(201).json({ url: `/uploads/${req.file.filename}`, size: req.file.size });
});

// --- Errors ------------------------------------------------------------------
app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.message });
  if (err.status) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err.code === '22P02' || err.code === '22003' || err.code === '22007' || err.code === '22008')
    return res.status(400).json({ error: 'Invalid parameter value' }); // masalan /products/abc
  if (err.code === '23503') return res.status(409).json({ error: err.detail }); // FK: bog'liq yozuv bor/yo'q
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

// Birinchi ishga tushishda baza bo'sh — avtomatik to'ldiramiz
const { rows: [{ ready }] } = await db.query(`SELECT to_regclass('products') IS NOT NULL AS ready`);
if (!ready) {
  console.log('⏳ Baza birinchi marta to\'ldirilmoqda...');
  // Transaction: seed oxirigacha tugamasa (masalan Ctrl+C), hech narsa saqlanmaydi va keyingi safar qaytadan boshlanadi
  console.log(`✅ Seeded: ${await db.transaction((tx) => seed(tx))}`);
}
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`✅ API:  http://localhost:${port}\n📖 Docs: http://localhost:${port}/docs`));
