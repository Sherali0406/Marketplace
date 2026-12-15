// OpenAPI 3 hujjati. http://localhost:3000/docs da Swagger UI sifatida ko'rinadi.
// Yangi endpoint qo'shsangiz — shu yerga ham qo'shing.

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema, example) => ({ content: { 'application/json': { schema, ...(example && { example }) } } });
const paged = (item) => ({
  type: 'object',
  required: ['data', 'meta'],
  properties: { data: { type: 'array', items: ref(item) }, meta: ref('PageMeta') },
});

const pageParams = [{ $ref: '#/components/parameters/page' }, { $ref: '#/components/parameters/limit' }];
const idParam = (what) => ({ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 }, description: `${what} ID si`, example: 1 });
const query = (name, schema, description, example) => ({ name, in: 'query', schema, description, ...(example !== undefined && { example }) });
const sortParam = (fields, def) => query('sort', { type: 'string', enum: fields.flatMap((f) => [f, `-${f}`]) },
  `Saralash. \`${fields[0]}\` — o'sish bo'yicha, \`-${fields[0]}\` — kamayish bo'yicha. Berilmasa: ${def}.`);
const err = (code) => ({ $ref: `#/components/responses/E${code}` });

function op({ tag, summary, description, params = [], body, ok, okCode = 200, errors = [] }) {
  return {
    tags: [tag], summary, description,
    parameters: params,
    ...(body && { requestBody: { required: true, ...body } }),
    responses: {
      [okCode]: okCode === 204 ? { description: "Muvaffaqiyatli, body yo'q" } : { description: 'Muvaffaqiyatli', ...ok },
      ...Object.fromEntries(errors.map((c) => [c, err(c)])),
      500: err(500),
    },
  };
}

const exampleProduct = {
  id: 1, name: 'Licensed Marble Chair', description: 'Ergonomic chair for all-day support',
  price: 562.59, stock: 12, rating: 4.33, reviewsCount: 3,
  imageUrl: 'https://picsum.photos/seed/1/400/300', categoryId: 7, createdAt: '2025-08-01T10:15:00.000Z',
};
const exampleCustomerRef = { id: 1, name: 'Blair Stiedemann' };

export default {
  openapi: '3.0.3',
  info: {
    title: 'Marketplace API',
    version: '1.0.0',
    description: `
Frontend mashqi uchun o'quv API. Bazada **10 000 mahsulot, 2 000 mijoz, 30 000 sharh, 20 000 buyurtma** bor.
**Auth yo'q** — token, login kerak emas. CORS hamma uchun ochiq.

### Qanday sinab ko'rish
Endpointni oching → **Try it out** → parametrlarni kiriting → **Execute**. Pastda so'rov URL'i, curl va javob chiqadi.

### Umumiy qoidalar
| Mavzu | Qoida |
|---|---|
| Ro'yxat javobi | \`{ data: [...], meta: { page, limit, total, totalPages } }\` |
| Pagination | \`?page=1&limit=20\`. \`limit\` max 100. Noto'g'ri qiymat bo'lsa default ishlatiladi |
| Saralash | \`?sort=price\` — o'sish, \`?sort=-price\` — kamayish |
| Maydon nomlari | camelCase: \`categoryId\`, \`createdAt\`, \`imageUrl\` |
| Sanalar | ISO 8601, UTC: \`2026-12-15T04:42:41.626Z\`. Filtrga \`YYYY-MM-DD\` berish mumkin |
| Pul | oddiy son, 2 xona: \`19.99\` |
| Xato javobi | \`{ error: "matn", details?: {...} }\` |
| Mijoz ID | Login yo'q, shuning uchun buyurtma/sharhda \`customerId\` ni o'zingiz berasiz (1 dan 2000 gacha bor) |

### Xato kodlari
| Kod | Qachon | Frontendda nima qilish kerak |
|---|---|---|
| 400 | URL parametri noto'g'ri (\`/products/abc\`, \`?minPrice=abc\`, noto'g'ri \`sort\`) yoki JSON buzuq | So'rovni tekshiring |
| 404 | Yozuv yoki route topilmadi | "Topilmadi" sahifasi |
| 409 | Konflikt: omborda yetarli emas, bog'liq yozuv bor (o'chirib bo'lmaydi) yoki mavjud bo'lmagan \`categoryId\`/\`customerId\` | \`error\` matnini foydalanuvchiga ko'rsating |
| 413 | Yuklangan fayl 2MB dan katta | "Fayl juda katta" |
| 422 | Body validatsiyadan o'tmadi. \`details\` da qaysi maydon xato ekani bor | Har bir input ostida \`details[maydon]\` ni ko'rsating |
| 500 | Server xatosi | "Nimadir xato ketdi, qayta urinib ko'ring" |
`,
  },
  servers: [{ url: '/', description: 'Shu server' }],
  tags: [
    { name: 'Categories', description: 'Kategoriyalar (20 ta). Filtr dropdown uchun' },
    { name: 'Products', description: "Mahsulotlar: ro'yxat, filtr, qidiruv, CRUD" },
    { name: 'Reviews', description: 'Mahsulot sharhlari' },
    { name: 'Customers', description: "Mijozlar (faqat o'qish)" },
    { name: 'Orders', description: 'Buyurtmalar. Yaratilganda mahsulot stock kamayadi' },
    { name: 'Stats', description: 'Dashboard va grafiklar uchun agregat ma\'lumot' },
    { name: 'Upload', description: 'Rasm yuklash' },
  ],

  paths: {
    '/categories': {
      get: op({
        tag: 'Categories', summary: "Barcha kategoriyalar",
        description: "Pagination yo'q — hammasi bir martada keladi. Har birida nechta mahsulot borligi ham qaytadi.",
        ok: json({ type: 'array', items: ref('Category') }, [{ id: 9, name: 'Automotive', productCount: 528 }, { id: 6, name: 'Baby', productCount: 488 }]),
      }),
    },

    '/products': {
      get: op({
        tag: 'Products', summary: "Mahsulotlar ro'yxati (filtr, qidiruv, saralash, pagination)",
        description: "Barcha filtrlar ixtiyoriy va birga ishlaydi (AND).\n\nMisol: `/products?category=3&minPrice=100&maxPrice=500&inStock=true&sort=-price&page=2`",
        params: [
          ...pageParams,
          sortParam(['price', 'rating', 'name', 'createdAt'], 'id bo\'yicha'),
          query('q', { type: 'string' }, "Nomi bo'yicha qidiruv (katta-kichik harf farqi yo'q, so'z ichidan ham topadi)", 'chair'),
          query('category', { type: 'integer' }, 'Kategoriya ID si (`/categories` dan oling)'),
          query('minPrice', { type: 'number' }, 'Minimal narx (shu qiymat ham kiradi)'),
          query('maxPrice', { type: 'number' }, 'Maksimal narx (shu qiymat ham kiradi)'),
          query('minRating', { type: 'number', minimum: 0, maximum: 5 }, 'Minimal reyting (0–5)'),
          query('inStock', { type: 'string', enum: ['true'] }, '`true` bo\'lsa faqat omborda bor (stock > 0) mahsulotlar'),
        ],
        ok: json(paged('Product'), { data: [exampleProduct], meta: { page: 1, limit: 20, total: 10000, totalPages: 500 } }),
        errors: [400],
      }),
      post: op({
        tag: 'Products', summary: 'Yangi mahsulot yaratish', okCode: 201,
        body: json(ref('ProductInput'), { name: 'Desk lamp', price: 19.99, stock: 25, categoryId: 1, description: 'LED, 3 rejim', imageUrl: '/uploads/abc.png' }),
        ok: json(ref('Product')),
        errors: [400, 409, 422],
      }),
    },

    '/products/cursor': {
      get: op({
        tag: 'Products', summary: 'Infinite scroll uchun (cursor pagination)',
        description: "Birinchi so'rov: `?after=0` (yoki umuman bermang). Keyingisi: `?after=<oldingi javobdagi nextCursor>`.\n\n`nextCursor === null` bo'lsa — boshqa ma'lumot yo'q, yuklashni to'xtating.\n\nNega `page` emas? Scroll paytida ro'yxat o'zgarsa ham takror/yo'qolgan element bo'lmaydi va chuqur sahifalarda tez.",
        params: [
          query('after', { type: 'integer', default: 0 }, 'Oxirgi ko\'rilgan mahsulot ID si', 0),
          { $ref: '#/components/parameters/limit' },
        ],
        ok: json({
          type: 'object', required: ['data', 'nextCursor'],
          properties: { data: { type: 'array', items: ref('Product') }, nextCursor: { type: 'integer', nullable: true, description: "Keyingi so'rov uchun `after`. `null` — oxiri" } },
        }, { data: [exampleProduct], nextCursor: 20 }),
        errors: [400],
      }),
    },

    '/products/{id}': {
      get: op({
        tag: 'Products', summary: 'Bitta mahsulot (kategoriya va oxirgi 5 sharh bilan)',
        description: "Barcha sharhlar uchun `GET /products/{id}/reviews` ishlating.",
        params: [idParam('Mahsulot')],
        ok: json(ref('ProductDetail')),
        errors: [400, 404],
      }),
      put: op({
        tag: 'Products', summary: "Mahsulotni to'liq yangilash",
        description: "PUT — majburiy maydonlarning **hammasi** kerak (`name, price, stock, categoryId`). Faqat bir-ikki maydonni o'zgartirish uchun PATCH ishlating.",
        params: [idParam('Mahsulot')],
        body: json(ref('ProductInput'), { name: 'Desk lamp v2', price: 24.5, stock: 10, categoryId: 1 }),
        ok: json(ref('Product')),
        errors: [400, 404, 409, 422],
      }),
      patch: op({
        tag: 'Products', summary: 'Mahsulotni qisman yangilash',
        description: "Faqat yuborilgan maydonlar o'zgaradi. Kamida bitta maydon bo'lishi kerak.",
        params: [idParam('Mahsulot')],
        body: json(ref('ProductPatch'), { price: 25, stock: 3 }),
        ok: json(ref('Product')),
        errors: [400, 404, 409, 422],
      }),
      delete: op({
        tag: 'Products', summary: "Mahsulotni o'chirish", okCode: 204,
        description: "Sharhlari ham o'chadi. Agar mahsulot biror buyurtmada bo'lsa — **409** (tarixni buzmaslik uchun o'chirilmaydi). Sinash uchun avval o'zingiz yaratgan mahsulotni o'chiring.",
        params: [idParam('Mahsulot')],
        errors: [400, 404, 409],
      }),
    },

    '/products/{id}/reviews': {
      get: op({
        tag: 'Reviews', summary: 'Mahsulot sharhlari (pagination bilan)',
        params: [idParam('Mahsulot'), ...pageParams, sortParam(['rating', 'createdAt'], 'eng yangilari birinchi')],
        ok: json(paged('Review')),
        errors: [400],
      }),
      post: op({
        tag: 'Reviews', summary: "Sharh qo'shish", okCode: 201,
        description: "Qo'shilgandan keyin mahsulotning `rating` va `reviewsCount` qiymatlari avtomatik qayta hisoblanadi.",
        params: [idParam('Mahsulot')],
        body: json(ref('ReviewInput'), { customerId: 1, rating: 5, text: 'Juda yaxshi!' }),
        ok: json(ref('ReviewCreated')),
        errors: [400, 409, 422],
      }),
    },

    '/customers': {
      get: op({
        tag: 'Customers', summary: "Mijozlar ro'yxati",
        params: [
          ...pageParams,
          sortParam(['name', 'createdAt'], "id bo'yicha"),
          query('q', { type: 'string' }, "Ism yoki email bo'yicha qidiruv", 'john'),
          query('city', { type: 'string' }, "Shahar (to'liq mos kelishi kerak)"),
        ],
        ok: json(paged('Customer')),
        errors: [400],
      }),
    },
    '/customers/{id}': {
      get: op({
        tag: 'Customers', summary: 'Bitta mijoz (buyurtmalar statistikasi bilan)',
        description: "Mijozning buyurtmalari uchun: `GET /orders?customerId={id}`",
        params: [idParam('Mijoz')],
        ok: json(ref('CustomerDetail')),
        errors: [400, 404],
      }),
    },

    '/orders': {
      get: op({
        tag: 'Orders', summary: "Buyurtmalar ro'yxati",
        params: [
          ...pageParams,
          sortParam(['total', 'createdAt'], 'eng yangilari birinchi'),
          query('status', { $ref: '#/components/schemas/OrderStatus' }, "Status bo'yicha filtr"),
          query('customerId', { type: 'integer' }, 'Faqat shu mijozning buyurtmalari'),
          query('from', { type: 'string', format: 'date' }, 'Shu sanadan (kiradi)', '2026-01-01'),
          query('to', { type: 'string', format: 'date' }, 'Shu sanagacha (KIRMAYDI). Dekabr oyi uchun: `from=2026-12-01&to=2027-01-01`'),
        ],
        ok: json(paged('Order')),
        errors: [400],
      }),
      post: op({
        tag: 'Orders', summary: 'Buyurtma berish', okCode: 201,
        description: "Narx va jami summa server tomonida hisoblanadi — frontend narx yubormaydi.\n\nHar bir mahsulotning `stock` i `qty` ga kamayadi. Bittasida ham yetmasa — **409** va hech narsa saqlanmaydi (`details.available` da qancha qolgani).\n\nYangi buyurtma statusi har doim `pending`.",
        body: json(ref('OrderInput'), { customerId: 1, items: [{ productId: 2, qty: 1 }, { productId: 3, qty: 2 }] }),
        ok: json(ref('Order')),
        errors: [400, 409, 422],
      }),
    },
    '/orders/{id}': {
      get: op({
        tag: 'Orders', summary: 'Bitta buyurtma (mijoz va mahsulotlar bilan)',
        params: [idParam('Buyurtma')],
        ok: json(ref('OrderDetail')),
        errors: [400, 404],
      }),
      patch: op({
        tag: 'Orders', summary: "Buyurtma statusini o'zgartirish",
        description: "Istalgan statusdan istalganiga o'tish mumkin. `cancelled` qilinganda stock qaytarilmaydi.",
        params: [idParam('Buyurtma')],
        body: json({ type: 'object', required: ['status'], properties: { status: ref('OrderStatus') } }, { status: 'shipped' }),
        ok: json(ref('Order')),
        errors: [400, 404, 422],
      }),
    },

    '/stats/summary': {
      get: op({
        tag: 'Stats', summary: 'Umumiy sonlar (dashboard kartochkalari uchun)',
        description: "`revenue` — bekor qilinmagan buyurtmalar summasi.",
        ok: json(ref('StatsSummary'), { products: 10000, customers: 2000, orders: 20000, revenue: 120252449.46 }),
      }),
    },
    '/stats/sales': {
      get: op({
        tag: 'Stats', summary: "Vaqt bo'yicha savdo (chiziqli/ustunli grafik uchun)",
        description: "Bekor qilingan buyurtmalar hisobga olinmaydi. Ma'lumot oxirgi 1 yil uchun bor. Buyurtma bo'lmagan davrlar javobda **bo'lmaydi** (0 bilan to'ldirish frontend vazifasi).",
        params: [
          query('groupBy', { type: 'string', enum: ['day', 'week', 'month'], default: 'month' }, "Guruhlash. `week` — dushanbadan boshlanadi"),
          query('from', { type: 'string', format: 'date' }, 'Shu sanadan (kiradi)', '2026-01-01'),
          query('to', { type: 'string', format: 'date' }, 'Shu sanagacha (kirmaydi)'),
        ],
        ok: json({ type: 'array', items: ref('SalesPoint') }, [{ period: '2026-10-01', orders: 1283, revenue: 9723382.58 }, { period: '2026-11-01', orders: 1396, revenue: 10530949.42 }]),
        errors: [400],
      }),
    },
    '/stats/top-products': {
      get: op({
        tag: 'Stats', summary: "Eng ko'p sotilgan mahsulotlar",
        params: [{ $ref: '#/components/parameters/limit' }],
        ok: json({ type: 'array', items: ref('TopProduct') }, [{ id: 5390, name: 'Gorgeous Bamboo Salad', sold: 45, revenue: 54374.4 }]),
      }),
    },
    '/stats/by-category': {
      get: op({
        tag: 'Stats', summary: "Kategoriyalar bo'yicha tushum (pie/bar grafik uchun)",
        description: 'Kattadan kichikka tartiblangan. Barcha statusdagi buyurtmalar hisoblanadi.',
        ok: json({ type: 'array', items: ref('CategoryRevenue') }, [{ id: 12, name: 'Clothing', revenue: 8440772.56 }]),
      }),
    },

    '/upload': {
      post: op({
        tag: 'Upload', summary: 'Rasm yuklash', okCode: 201,
        description: "`multipart/form-data`, maydon nomi **`file`**. Ruxsat: jpg, png, webp, gif. Maksimal 2MB.\n\nJavobdagi `url` nisbiy — to'liq manzil: `http://localhost:3000` + `url`. Uni mahsulotning `imageUrl` maydoniga saqlang.\n\n```js\nconst form = new FormData();\nform.append('file', input.files[0]);\nconst res = await fetch('http://localhost:3000/upload', { method: 'POST', body: form });\n// Content-Type headerini O'ZINGIZ QO'YMANG — brauzer o'zi qo'yadi\n```",
        body: { content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } },
        ok: json({ type: 'object', properties: { url: { type: 'string' }, size: { type: 'integer', description: 'baytlarda' } } }, { url: '/uploads/5464c6b6-5007-4e39-92d3-9aaf5329e4c0.png', size: 48213 }),
        errors: [413, 422],
      }),
    },
  },

  components: {
    parameters: {
      page: { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 }, description: 'Sahifa raqami (1 dan boshlanadi)' },
      limit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 }, description: 'Nechta element (max 100)' },
    },

    responses: {
      E400: { description: "Noto'g'ri parametr yoki buzuq JSON", ...json(ref('Error'), { error: 'Invalid parameter value' }) },
      E404: { description: 'Topilmadi', ...json(ref('Error'), { error: 'Product not found' }) },
      E409: { description: 'Konflikt (stock yetmaydi / bog\'liq yozuv bor / bog\'liq yozuv yo\'q)', ...json(ref('Error'), { error: 'Not enough stock for product 2', details: { available: 1 } }) },
      E413: { description: 'Fayl juda katta (> 2MB)', ...json(ref('Error'), { error: 'File too large' }) },
      E422: { description: 'Validatsiya xatosi — `details` da maydon → xato matni', ...json(ref('Error'), { error: 'Validation failed', details: { name: 'string, 2-200 chars', price: 'positive number', stock: 'required' } }) },
      E500: { description: 'Server xatosi', ...json(ref('Error'), { error: 'Internal server error' }) },
    },

    schemas: {
      Error: {
        type: 'object', required: ['error'],
        properties: {
          error: { type: 'string', description: "Inson o'qiy oladigan xato matni" },
          details: { type: 'object', additionalProperties: true, description: "422 da: `{ maydonNomi: 'xato sababi' }`. 409 da qo'shimcha ma'lumot" },
        },
      },
      PageMeta: {
        type: 'object', required: ['page', 'limit', 'total', 'totalPages'],
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 20 },
          total: { type: 'integer', description: 'Filtrga mos jami yozuvlar soni', example: 10000 },
          totalPages: { type: 'integer', example: 500 },
        },
      },
      Category: {
        type: 'object',
        properties: { id: { type: 'integer', example: 9 }, name: { type: 'string', example: 'Automotive' }, productCount: { type: 'integer', example: 528 } },
      },
      Product: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          name: { type: 'string', example: exampleProduct.name },
          description: { type: 'string', nullable: true },
          price: { type: 'number', example: 562.59 },
          stock: { type: 'integer', description: '0 bo\'lsa — "Tugagan"', example: 12 },
          rating: { type: 'number', description: "O'rtacha reyting 0–5. Sharh bo'lmasa 0", example: 4.33 },
          reviewsCount: { type: 'integer', example: 3 },
          imageUrl: { type: 'string', nullable: true, description: "To'liq URL (picsum) yoki `/uploads/...` (server manziliga qo'shib ishlating)", example: exampleProduct.imageUrl },
          categoryId: { type: 'integer', example: 7 },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ProductDetail: {
        allOf: [ref('Product'), {
          type: 'object',
          properties: {
            category: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } }, example: { id: 7, name: 'Garden' } },
            latestReviews: { type: 'array', items: ref('Review'), description: 'Oxirgi 5 ta sharh' },
          },
        }],
      },
      ProductInput: {
        type: 'object', required: ['name', 'price', 'stock', 'categoryId'],
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 200 },
          price: { type: 'number', exclusiveMinimum: true, minimum: 0, description: "Musbat son. String emas: `19.99`, `\"19.99\"` emas" },
          stock: { type: 'integer', minimum: 0 },
          categoryId: { type: 'integer', description: "Mavjud kategoriya ID si, aks holda 409" },
          description: { type: 'string', maxLength: 5000 },
          imageUrl: { type: 'string', maxLength: 1000, description: '`POST /upload` javobidagi `url`' },
        },
      },
      ProductPatch: {
        type: 'object', minProperties: 1, description: "ProductInput maydonlari, hammasi ixtiyoriy",
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 200 },
          price: { type: 'number' },
          stock: { type: 'integer', minimum: 0 },
          categoryId: { type: 'integer' },
          description: { type: 'string', maxLength: 5000 },
          imageUrl: { type: 'string', maxLength: 1000 },
        },
      },
      Review: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          text: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          customer: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } }, example: exampleCustomerRef },
        },
      },
      ReviewInput: {
        type: 'object', required: ['customerId', 'rating'],
        properties: {
          customerId: { type: 'integer', description: 'Sharh yozuvchi mijoz (1–2000)' },
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          text: { type: 'string', maxLength: 2000 },
        },
      },
      ReviewCreated: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, productId: { type: 'integer' }, customerId: { type: 'integer' },
          rating: { type: 'integer' }, text: { type: 'string', nullable: true }, createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 }, name: { type: 'string', example: 'Blair Stiedemann' },
          email: { type: 'string', example: 'blair.stiedemann0@example.com' }, city: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      CustomerDetail: {
        allOf: [ref('Customer'), {
          type: 'object',
          properties: {
            ordersCount: { type: 'integer', description: 'Bekor qilinmagan buyurtmalar soni', example: 11 },
            totalSpent: { type: 'number', description: 'Bekor qilinmagan buyurtmalar summasi', example: 79536.74 },
          },
        }],
      },
      OrderStatus: { type: 'string', enum: ['pending', 'paid', 'shipped', 'delivered', 'cancelled'] },
      Order: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 20001 },
          status: ref('OrderStatus'),
          total: { type: 'number', example: 3702.77 },
          createdAt: { type: 'string', format: 'date-time' },
          customer: { type: 'object', description: "Faqat ro'yxatda (GET /orders) keladi", properties: { id: { type: 'integer' }, name: { type: 'string' } }, example: exampleCustomerRef },
        },
      },
      OrderDetail: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, status: ref('OrderStatus'), total: { type: 'number' }, createdAt: { type: 'string', format: 'date-time' },
          customer: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, email: { type: 'string' } } },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                productId: { type: 'integer' }, name: { type: 'string' }, imageUrl: { type: 'string', nullable: true },
                qty: { type: 'integer' }, price: { type: 'number', description: 'Buyurtma paytidagi narx (keyin mahsulot narxi o\'zgarsa ham shu qoladi)' },
              },
            },
          },
        },
      },
      OrderInput: {
        type: 'object', required: ['customerId', 'items'],
        properties: {
          customerId: { type: 'integer', description: 'Mijoz ID si (1–2000)' },
          items: {
            type: 'array', minItems: 1, maxItems: 50,
            items: {
              type: 'object', required: ['productId', 'qty'],
              properties: { productId: { type: 'integer' }, qty: { type: 'integer', minimum: 1, maximum: 1000 } },
            },
          },
        },
      },
      StatsSummary: {
        type: 'object',
        properties: { products: { type: 'integer' }, customers: { type: 'integer' }, orders: { type: 'integer' }, revenue: { type: 'number' } },
      },
      SalesPoint: {
        type: 'object',
        properties: {
          period: { type: 'string', format: 'date', description: 'Davr boshlanish sanasi `YYYY-MM-DD`' },
          orders: { type: 'integer' }, revenue: { type: 'number' },
        },
      },
      TopProduct: {
        type: 'object',
        properties: { id: { type: 'integer' }, name: { type: 'string' }, sold: { type: 'integer', description: 'Sotilgan dona' }, revenue: { type: 'number' } },
      },
      CategoryRevenue: {
        type: 'object',
        properties: { id: { type: 'integer' }, name: { type: 'string' }, revenue: { type: 'number' } },
      },
    },
  },
};
