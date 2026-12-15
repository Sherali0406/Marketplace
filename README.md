# Marketplace API — frontend mashqi uchun backend

Haqiqiy internet-do'kon backendiga o'xshagan o'quv API. Bazada **10 000 mahsulot, 2 000 mijoz, 30 000 sharh va 20 000 buyurtma** bor. Shuning uchun pagination, filtr, qidiruv, grafiklar va xatolar bilan ishlashni real hajmdagi ma'lumot ustida mashq qilasiz.

**Auth yo'q.** Token va login kerak emas, CORS hamma uchun ochiq.

> 📖 **Asosiy hujjat: http://localhost:3000/docs** (Swagger). U yerda har bir endpoint, parametr, javob namunasi va xato yozilgan. Har birini **Try it out → Execute** bilan brauzerning o'zida sinab ko'rsangiz bo'ladi.

---

## 1. Ishga tushirish

**Faqat Node.js 20+ kerak** (`node -v` bilan tekshiring). Docker yoki PostgreSQL o'rnatish shart emas: baza (PGlite, Node ichida ishlaydigan haqiqiy PostgreSQL) loyihaning o'zida.

```bash
npm install
npm run dev
```

Birinchi ishga tushishda baza avtomatik to'ldiriladi (~5 soniya):
```
⏳ Baza birinchi marta to'ldirilmoqda...
✅ Seeded: 20 categories, 10000 products, 2000 customers, 30000 reviews, 20000 orders, 60073 order items
✅ API:  http://localhost:3000
📖 Docs: http://localhost:3000/docs
```

Ma'lumotlar `data/` papkasida saqlanadi. Qo'shgan va o'zgartirgan narsalaringiz server qayta ishga tushganda ham saqlanib qoladi.

| Buyruq | Nima qiladi |
|---|---|
| `npm run dev` | Serverni ishga tushiradi |
| `npm run reset` | **Bazani o'chiradi.** Keyingi `npm run dev` uni boshlang'ich holatda qayta to'ldiradi. Ma'lumotni buzib qo'ysangiz shuni ishlating. Avval serverni to'xtating (Ctrl+C) |

### Muammo chiqsa

| Xabar | Yechim |
|---|---|
| `EADDRINUSE: address already in use :::3000` | 3000-port band. Boshqa portda ishga tushiring: `PORT=3001 npm run dev` (Windows PowerShell'da: `$env:PORT=3001; npm run dev`) |
| Server ishga tushganda baza bilan bog'liq g'alati xato chiqyapti | Serverni to'xtating, keyin `npm run reset` va `npm run dev` |
| Mahsulot rasmlari chiqmayapti | Rasmlar `picsum.photos` dan keladi, internet kerak |

> ⚠️ Serverni **bir vaqtda faqat bitta** oynada ishga tushiring. Ikkita server bitta `data/` papkasiga yozsa, baza buzilishi mumkin (keyin `npm run reset` qilish kerak bo'ladi).

---

## 2. Bilish kerak bo'lgan hamma narsa

### Javob formatlari
```jsonc
// Ro'yxat (GET /products, /orders, /customers, /products/:id/reviews)
{
  "data": [ { "id": 1, "name": "..." } ],
  "meta": { "page": 1, "limit": 20, "total": 10000, "totalPages": 500 }
}

// Bitta yozuv (GET /products/1)
{ "id": 1, "name": "...", "category": { "id": 7, "name": "Garden" }, "latestReviews": [ ... ] }

// Xato (har qanday 4xx/5xx)
{ "error": "Validation failed", "details": { "price": "positive number", "stock": "required" } }
```

### Qoidalar
- **Pagination:** `?page=1&limit=20`. `limit` ko'pi bilan 100.
- **Saralash:** `?sort=price` o'sish bo'yicha, `?sort=-price` kamayish bo'yicha.
- **Maydon nomlari** camelCase'da: `categoryId`, `createdAt`, `imageUrl`.
- **Sanalar** ISO formatida va UTC'da keladi: `2026-12-15T04:42:41.626Z`. Ko'rsatishda `new Date(x).toLocaleString()` ishlating.
- **Narxlar** string emas, son: `19.99`.
- **Mijoz kim?** Login yo'q, shuning uchun buyurtma va sharh yuborganda `customerId` ni o'zingiz berasiz. 1 dan 2000 gacha bo'lgan istalgan ID mavjud. Masalan, "joriy foydalanuvchi" sifatida `customerId: 1` ni olib, uni o'zgarmas qilib saqlang.

### Xato kodlari
| Kod | Qachon chiqadi | Frontendda nima qilish kerak |
|---|---|---|
| **400** | URL parametri noto'g'ri (`/products/abc`, `?minPrice=abc`, noma'lum `sort`) yoki buzuq JSON | Bu sizning kodingizdagi xato. So'rovni tekshiring |
| **404** | Bunday ID yoki route yo'q | "Topilmadi" sahifasi |
| **409** | Omborda yetarli emas (`details.available` qancha qolganini ko'rsatadi), mahsulot buyurtmada bor bo'lgani uchun o'chirib bo'lmaydi, yoki `categoryId`/`customerId` mavjud emas | `error` matnini toast qilib ko'rsating |
| **413** | Fayl 2MB dan katta | "Fayl juda katta" |
| **422** | Forma validatsiyadan o'tmadi | `details` dagi har bir xatoni tegishli input ostida ko'rsating |
| **500** | Server xatosi | "Nimadir xato ketdi" |

---

## 3. Ma'lumotlar tuzilishi

```mermaid
erDiagram
    categories ||--o{ products : "1 kategoriyada ko'p mahsulot"
    products   ||--o{ reviews : ""
    customers  ||--o{ reviews : ""
    customers  ||--o{ orders : ""
    orders     ||--|{ order_items : "buyurtma qatorlari"
    products   ||--o{ order_items : ""

    categories {
        int id
        string name
    }
    products {
        int id
        int categoryId
        string name
        string description
        number price
        int stock
        number rating
        int reviewsCount
        string imageUrl
        date createdAt
    }
    customers {
        int id
        string name
        string email
        string city
        date createdAt
    }
    reviews {
        int id
        int productId
        int customerId
        int rating
        string text
        date createdAt
    }
    orders {
        int id
        int customerId
        string status
        number total
        date createdAt
    }
    order_items {
        int orderId
        int productId
        int qty
        number price
    }
```

- `rating` va `reviewsCount` sharh qo'shilganda avtomatik qayta hisoblanadi.
- Buyurtma statuslari: `pending` → `paid` → `shipped` → `delivered`, yoki `cancelled`.
- `order_items.price` buyurtma berilgan paytdagi narxni saqlaydi. Keyin mahsulot narxi o'zgarsa ham eski buyurtma o'zgarmaydi.
- Mahsulotlarning ~10% ida `stock: 0` ("Tugagan" holatini mashq qilish uchun).

---

## 4. Kod namunalari

```js
const API = 'http://localhost:3000';

// Barcha so'rovlar uchun bitta yordamchi funksiya
async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
    body: options.body instanceof FormData ? options.body : options.body && JSON.stringify(options.body),
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status, details: data.details });
  return data;
}

// Filtrlangan ro'yxat — URLSearchParams bo'sh bo'lmagan qiymatlarni qo'shadi
const params = new URLSearchParams({ page: 1, limit: 20, sort: '-price', category: 3, q: 'chair' });
const { data, meta } = await api(`/products?${params}`);

// Yaratish + 422 xatolarini formaga chiqarish
try {
  await api('/products', { method: 'POST', body: { name: 'Lamp', price: 19.99, stock: 5, categoryId: 1 } });
} catch (e) {
  if (e.status === 422) setFieldErrors(e.details); // { price: 'positive number', ... }
  else toast(e.message);
}

// Rasm yuklash, keyin mahsulotga ulash
const form = new FormData();
form.append('file', fileInput.files[0]);
const { url } = await api('/upload', { method: 'POST', body: form });
await api('/products/1', { method: 'PATCH', body: { imageUrl: url } });
// <img src={url.startsWith('/') ? API + url : url} />

// Infinite scroll
let cursor = 0;
async function loadMore() {
  if (cursor === null) return;              // oxiriga yetdik
  const res = await api(`/products/cursor?after=${cursor}&limit=20`);
  appendToList(res.data);
  cursor = res.nextCursor;
}

// Buyurtma — narxni server hisoblaydi, siz faqat id va sonini yuborasiz
await api('/orders', { method: 'POST', body: { customerId: 1, items: [{ productId: 2, qty: 1 }] } });
```

---

## 5. Topshiriqlar (osondan qiyinga)

Har bir topshiriq **"Tayyor bo'ldi"** ro'yxatidagi hamma narsa ishlaganda bajarilgan hisoblanadi.

**1. Mahsulotlar ro'yxati.** `GET /products`
Tayyor bo'ldi: kartochkalarda rasm, nom, narx va reyting ko'rinadi; raqamli pagination bor; `stock === 0` bo'lsa "Tugagan" belgisi chiqadi.

**2. Filtr va qidiruv.** `GET /categories`, `GET /products?...`
Tayyor bo'ldi: kategoriya dropdown, narx oralig'i, minimal reyting, "Faqat omborda bori" belgisi va saralash bor; qidiruvda 300ms debounce ishlaydi; **hamma filtrlar URL'da saqlanadi**, ya'ni sahifani yangilaganda yoki linkni ulashganda filtrlar saqlanib qoladi; filtr o'zgarganda `page` 1 ga qaytadi.

**3. Loading va error holatlari.**
Tayyor bo'ldi: yuklash paytida skeleton ko'rinadi (Chrome DevTools → Network → "Slow 3G" bilan tekshiring); xatoda "Qayta urinish" tugmasi chiqadi (serverni to'xtatib tekshiring); bo'sh natija uchun "Hech narsa topilmadi" yozuvi bor (`?q=zzzz` bilan tekshiring).

**4. Mahsulot sahifasi.** `GET /products/:id`, `GET /products/:id/reviews`, `POST /products/:id/reviews`
Tayyor bo'ldi: `/products/abc` va `/products/999999` uchun 404 sahifasi chiqadi; sharhlar "Ko'proq yuklash" tugmasi bilan yuklanadi; sharh formasi yulduzcha reyting bilan ishlaydi va yuborilgandan keyin reyting yangilanadi.

**5. Infinite scroll.** `GET /products/cursor`
Tayyor bo'ldi: pastga yetganda keyingi qism avtomatik yuklanadi (IntersectionObserver); `nextCursor === null` bo'lganda to'xtaydi; 10 000 element yuklanganda ham sahifa qotmaydi (virtual list).

**6. Savat va buyurtma.** `POST /orders`
Tayyor bo'ldi: savat localStorage'da saqlanadi; buyurtma 409 qaytarsa, qaysi mahsulot yetishmayotgani va qancha qolgani ko'rsatiladi; muvaffaqiyatli bo'lsa buyurtma sahifasiga o'tadi (`GET /orders/:id`).

**7. Admin: mahsulotlar.** `POST/PUT/PATCH/DELETE /products`, `POST /upload`
Tayyor bo'ldi: yaratish va tahrirlash formasida 422 xatolari maydonlar ostida chiqadi; rasm yuklashda preview va progress ko'rinadi (progress uchun `XMLHttpRequest` kerak, `fetch` upload progress bermaydi); o'chirishdan oldin tasdiqlash so'raladi va 409 tushunarli qilib ko'rsatiladi; narxni o'zgartirish optimistic update bilan ishlaydi.

**8. Admin: buyurtmalar jadvali.** `GET /orders`, `PATCH /orders/:id`
Tayyor bo'ldi: status bo'yicha filtr, sana oralig'i va summa bo'yicha saralash bor; statusni jadvaldagi dropdown orqali o'zgartirsa bo'ladi; mijoz nomini bossangiz mijoz sahifasiga o'tadi (`GET /customers/:id` + `GET /orders?customerId=`).

**9. Dashboard.** `GET /stats/*`
Tayyor bo'ldi: 4 ta kartochka (`summary`); savdo grafigi kun/hafta/oy almashtirgichi bilan (`sales`); top mahsulotlar jadvali; kategoriyalar bo'yicha pie chart.

**10. TanStack Query.**
Tayyor bo'ldi: hamma so'rovlar `useQuery`/`useMutation` orqali ketadi; mutatsiyadan keyin tegishli keshlar invalidate qilinadi; keyingi sahifa oldindan yuklanadi (prefetch); kartochka ustiga sichqoncha borganda mahsulot ma'lumoti prefetch qilinadi.

---

## Fayllar
| Fayl | Nima |
|---|---|
| `server.js` | Butun API (Express) |
| `openapi.js` | Swagger hujjati (`/docs`, `/openapi.json`) |
| `schema.sql` | Jadvallar |
| `seed.js` | Soxta ma'lumot generatori (baza bo'sh bo'lsa server o'zi chaqiradi) |
| `data/` | Baza fayllari (avtomatik yaratiladi, git'ga kirmaydi) |

`/openapi.json` dan TypeScript tiplarini avtomatik generatsiya qilish mumkin: `npx openapi-typescript http://localhost:3000/openapi.json -o api.d.ts`
