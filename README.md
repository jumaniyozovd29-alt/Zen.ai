# ZENAI

O‘zbek tilidagi AI platforma: AI Chat, Image AI, Video AI va 3D Video AI.

## Hozirgi holat

- Frontend landing page: index.html
- Auth sahifasi: auth.html (Supabase email/password)
- Authenticated chat sahifasi: app.html
- Backend health/config endpointlari: mavjud
- AI provayderi: Chat adapteri kod orqali tayyor, lekin real API kaliti ulanmagan
- Image/Video/3D Video endpointlari kod darajasida ulangan; real provider kalitlari kerak
- Supabase schema va limit funksiyalari: mavjud, lekin Supabase project’da ishga tushirilishi kerak
- To‘lov tizimi: Payme checkout va callback kodlari mavjud; merchant ma’lumotlari kerak
- Backend statik frontend fayllarini ham serve qiladi; hosting va domen: ulanmagan

## Lokal ishga tushirish

1. Node.js 18+ o‘rnating.
2. npm install
3. .env.example faylidan .env yarating.
4. Supabase SQL Editor’da supabase/schema.sql ni ishga tushiring.
5. npm start
6. GET /health orqali tekshiring.

Frontend uchun `config.example.js` nusxasidan `config.js` yarating va `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `API_BASE` qiymatlarini kiriting. `auth.html` va `app.html` shu umumiy konfiguratsiyadan foydalanadi. Backend bir domen ichida serve qilinsa, `API_BASE` ni shu domen manziliga moslang.

API kalitlarini GitHub’ga yozmang. Ularni faqat hosting/server environment variables ichida saqlang.

## Tariflar

- FREE: oyiga 250 ta xabar
- PREMIUM: oyiga 29 000 so‘m, oyiga 1 500 ta xabar

Bu repo prototip va backend skeletini saqlaydi. Supabase, AI provider va hosting real sozlanmaguncha platforma ommaviy ishlab turgan deb hisoblanmaydi.

## API xavfsizlik himoyasi

- CORS: ALLOWED_ORIGIN orqali domenlar ro‘yxati bilan cheklanadi.
- Rate limit: API uchun bir IP/token bo‘yicha daqiqasiga 30 ta so‘rov (RATE_LIMIT_PER_MINUTE bilan o‘zgartiriladi).
- Chat xabari maksimal 8000 belgi.
- Production rejimida ichki xato tafsilotlari qaytarilmaydi.

## Frontend konfiguratsiyasi

config.example.js faylidan nusxa olib config.js yarating va Supabase URL, publishable key hamda backend API manzilini kiriting. service_role kalitini browser fayliga hech qachon qo‘ymang. Hozirgi auth.html va app.html ichidagi konfiguratsiya o‘zgaruvchilarini shu qiymatlar bilan moslang.


## Production deploy (Railway yoki Docker)

Repozitoriyada Dockerfile, .dockerignore va railway.toml mavjud. Railway’da GitHub repositoriyasini ulang; build avtomatik Dockerfile orqali ishlaydi. Service Variables bo‘limiga quyidagilarni kiriting:

- PORT=3000
- NODE_ENV=production
- ALLOWED_ORIGIN=https://zenai.uz
- RATE_LIMIT_PER_MINUTE=30
- SUPABASE_URL
- SUPABASE_PUBLISHABLE_KEY
- SUPABASE_SECRET_KEY
- AI_PROVIDER
- AI_BASE_URL
- AI_MODEL
- AI_API_KEY
- IMAGE_API_KEY (Image AI provayderi tanlanganda)
- IMAGE_PROVIDER=openai-compatible
- IMAGE_BASE_URL=https://api.openai.com/v1
- IMAGE_MODEL=gpt-image-1
- IMAGE_SIZE=1024x1024
- IMAGE_TIMEOUT_MS=60000
- VIDEO_API_KEY (Video AI provayderi tanlanganda)
- VIDEO3D_API_KEY (3D Video AI provayderi tanlanganda)

Railway deploy’dan keyin avval `/health` endpointini tekshiring. `supabaseConfigured:true` va `aiConfigured:true` chiqmasa, tashqi sozlama tugallanmagan bo‘ladi. Domen hali ulanmagan bo‘lsa, vaqtincha Railway URL’ini `ALLOWED_ORIGIN` ga qo‘ying.

Deploy’dan keyin asosiy tekshiruvlar: `/health`, `/`, `/auth.html`, `/app.html`. Backend endi `index.html`, `auth.html`, `app.html` fayllarini statik serve qiladi.

Docker bilan lokal tekshiruv:
```bash
docker build -t zenai-api .
docker run --env-file .env -p 3000:3000 zenai-api
curl http://localhost:3000/health
```

## Lokal smoke test

Serverni ishga tushirgandan keyin `npm run smoke` bu endpointlarni tekshiradi: `/health`, `/api/config`, `/api/status`, `/`, `/auth.html`, `/app.html`. `/api/status.ready:true` faqat Supabase va AI Chat sozlanganda chiqadi; Image AI, Video AI, 3D Video AI va to‘lovlar hali `false` bo‘ladi. Bu test tashqi Supabase yoki AI API ishlashini tasdiqlamaydi.

## Video AI adapteri

Video va 3D Video endpointlari fal queue API bilan ulanadi. Backend avval queue.fal.run/{model} ga so‘rov yuboradi, keyin status URL orqali natijani kutadi. Model natijasidan video URL olinib, frontendda HTML5 video playerda ko‘rsatiladi. Video ishlashi uchun fal API key, model ID va mos endpoint kerak. Video generatsiyasi uzoqroq davom etishi mumkin; vaqt tugasa limit avtomatik qaytariladi.

## Media endpoint holati

`POST /api/image` endi OpenAI-compatible Images API adapteri bilan ishlaydi: body `{ "prompt": "..." }`. So‘rov autentifikatsiyani tekshiradi, limitni band qiladi, provider xatosi yoki timeout bo‘lsa limitni qaytaradi va muvaffaqiyatli javobda `imageUrl` qaytaradi. `IMAGE_PROVIDER=openai-compatible`, `IMAGE_API_KEY`, `IMAGE_BASE_URL`, `IMAGE_MODEL` va `IMAGE_SIZE` kerak. Image API kaliti bo‘lmasa 503 qaytadi. `POST /api/video` va `POST /api/video3d` fal queue API adapteri bilan ishlaydi; fal API key, model ID va mos endpoint kerak.

## Supabase token oqimi (muhim)

Backend endi foydalanuvchining Bearer tokeni bilan user-scoped Supabase client yaratadi. Shu sababli `reserve_usage()`, `refund_usage()` va profil o‘qish RLS/auth.uid() bilan bir foydalanuvchi nomidan ishlaydi. Service-role client faqat tokenni tekshirish uchun ishlatiladi; u foydalanuvchi kontekstida RPC bajarish uchun ishlatilmaydi.

Bu o‘zgarishdan keyin Supabase SQL schema qayta ishga tushirilishi shart emas, ammo `reserve_usage` va `refund_usage` funksiyalaridagi auth tekshiruvi Supabase’da mavjud bo‘lishi kerak.

## AI Chat provider qarori

Chat backend OpenAI-compatible API formatidan foydalanadi. `AI_PROVIDER` qiymati `openai-compatible`, `openai`, `groq` yoki `openrouter` bo‘lishi mumkin; `AI_BASE_URL`, `AI_MODEL` va `AI_API_KEY` hosting environment variables ichida beriladi. Backend o‘zbekcha system prompt yuboradi va `AI_MAX_TOKENS` (64–4096, standart 1200) bilan javob hajmini cheklaydi. Noma’lum provider qiymati production’da ishlatilmaydi va chat 503 qaytaradi.

Tavsiya etilgan minimal sozlama:
- `AI_PROVIDER=openai-compatible`
- `AI_BASE_URL=https://api.openai.com/v1`
- `AI_MODEL=gpt-4o-mini`
- `AI_MAX_TOKENS=1200`
- `AI_TIMEOUT_MS=45000`

API kaliti bu repozitoriyga yozilmaydi.


## Premium to‘lovi: callback va aktivlashtirish

- payment_orders jadvali va RLS siyosatlari qo‘shildi.
- POST /api/billing/checkout autentifikatsiyalangan foydalanuvchi uchun 29 000 so‘mlik PREMIUM buyurtmasini pending holatda yaratadi.
- `POST /api/payments/payme` Payme JSON-RPC callback usullarini qabul qiladi: `CheckPerformTransaction`, `CreateTransaction`, `PerformTransaction`, `CancelTransaction`, `ChangePassword`.
- `PerformTransaction` muvaffaqiyatli bo‘lsa `payment_orders.status='paid'` va foydalanuvchi `profiles.plan='premium'`, `monthly_limit=1500` ga o‘tkaziladi.
- Callback Basic Auth bilan himoyalangan: `PAYME_CALLBACK_USER` (standart `Paycom`) va `PAYME_KEY` kerak.
- `POST /api/billing/checkout` endi Payme hosted checkout URL qaytaradi. Buyurtma pending holatda yaratiladi; Premium faqat Payme callback'dagi `PerformTransaction` dan keyin yoqiladi.

Tavsiya etilgan environment variables:
- PAYMENT_PROVIDER=payme
- PAYME_MERCHANT_ID
- PAYME_KEY
- PAYME_CALLBACK_USER=Paycom
- PAYMENT_CALLBACK_URL=https://zenai.uz/api/payments/payme

Payme hosted checkout va imzolash tartibi rasmiy API hujjatlariga asoslanadi.


## Premium frontend oqimi

`app.html` dagi Premium tugmasi autentifikatsiyalangan foydalanuvchi nomidan `POST /api/billing/checkout` ga murojaat qiladi va qaytgan `checkoutUrl` bo‘yicha Payme sahifasiga yo‘naltiradi. Payme merchant sozlamalari bo‘lmasa backend 503 qaytaradi.


## Payme callback tuzatishlari (2026-12-14)

## Smoke test yangilanishi (2026-12-15)

- `npm run smoke` endi umumiy endpointlar bilan birga Payme callback’ining autentifikatsiyasiz so‘rovini ham tekshiradi.
- Kutilgan javob: HTTP 401 va Payme JSON-RPC `-32504` kodi.
- Bu test tashqi Payme merchant yoki Supabase tranzaksiyasini tasdiqlamaydi.

- Payme `CreateTransaction` dagi `params.id` provider tranzaksiya ID sifatida saqlanadi.
- `PerformTransaction` va `CancelTransaction` buyurtmani ichki `order_id` bilan emas, `provider_payment_id` bilan topadi.
- `provider_payment_id` bazada unique bo‘lishi kerak; bu takroriy yoki noto‘g‘ri callback’larning oldini oladi.
- Supabase schema’dagi payment_orders service-role policy jadval yaratilgandan keyin e’lon qilinadigan qilindi. Shu sababli schema yangi project’da ketma-ket ishlashi mumkin.


### Supabase API key migration

Backend `SUPABASE_PUBLISHABLE_KEY` va `SUPABASE_SECRET_KEY` nomlarini afzal ko‘radi. Eski `SUPABASE_ANON_KEY` va `SUPABASE_SERVICE_ROLE_KEY` nomlari vaqtinchalik moslik uchun qo‘llab-quvvatlanadi. Brauzerda faqat publishable key ishlatiladi; secret key hech qachon frontendga, `config.js` ga yoki GitHub'ga qo‘yilmaydi. Supabase 2026-yil 16-dekabrda yangilangan hujjatlarida eski kalitlarni 2027-yil boshida eskirtirishini bildirgan.
