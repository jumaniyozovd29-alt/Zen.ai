import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';

const app = express();
const port = Number(process.env.PORT || 3000);
const allowedOrigins = (process.env.ALLOWED_ORIGIN || '*').split(',').map(s => s.trim()).filter(Boolean);
const supabaseUrl = process.env.SUPABASE_URL;
// Prefer current Supabase key names; retain legacy aliases during migration.
const supabaseAnonKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabaseAdminKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const aiProvider = process.env.AI_PROVIDER || 'none';
const aiApiKey = process.env.AI_API_KEY || '';
const aiBaseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const aiModel = process.env.AI_MODEL || 'gpt-4o-mini';
const aiMaxTokens = Math.max(64, Math.min(4096, Number(process.env.AI_MAX_TOKENS || 1200)));
const aiSystemPrompt = process.env.AI_SYSTEM_PROMPT || 'Siz ZENAI platformasining o‘zbek tilidagi yordamchisisiz. Javoblarni aniq, foydali va imkon qadar o‘zbek tilida bering.';
const supportedAiProviders = new Set(['openai-compatible', 'openai', 'groq', 'openrouter']);
const aiProviderSupported = supportedAiProviders.has(aiProvider);
const aiTimeoutMs = Math.max(5000, Number(process.env.AI_TIMEOUT_MS || 45000));
const imageApiKey = process.env.IMAGE_API_KEY || '';
const imageBaseUrl = (process.env.IMAGE_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const imageProvider = process.env.IMAGE_PROVIDER || 'openai-compatible';
const imageModel = process.env.IMAGE_MODEL || 'gpt-image-1';
const imageSize = process.env.IMAGE_SIZE || '1024x1024';
const imageTimeoutMs = Math.max(5000, Number(process.env.IMAGE_TIMEOUT_MS || 60000));
const videoProvider = process.env.VIDEO_PROVIDER || 'fal';
const videoApiKey = process.env.VIDEO_API_KEY || '';
const videoModel = process.env.VIDEO_MODEL || 'fal-ai/sora-2/text-to-video';
const videoTimeoutMs = Math.max(10000, Number(process.env.VIDEO_TIMEOUT_MS || 120000));
const videoPollMs = Math.max(1000, Number(process.env.VIDEO_POLL_MS || 3000));
const videoMaxWaitMs = Math.max(videoPollMs, Number(process.env.VIDEO_MAX_WAIT_MS || 90000));
const video3dProvider = process.env.VIDEO3D_PROVIDER || 'fal';
const video3dApiKey = process.env.VIDEO3D_API_KEY || '';
const video3dModel = process.env.VIDEO3D_MODEL || 'fal-ai/wan/v2.1-14b/t2v';
const paymentProvider = process.env.PAYMENT_PROVIDER || 'none';
const premiumPriceUzs = 29000;
const paymeMerchantId = process.env.PAYME_MERCHANT_ID || '';
const paymeKey = process.env.PAYME_KEY || '';
const paymentCallbackUrl = process.env.PAYMENT_CALLBACK_URL || '';
const paymeCallbackUser = process.env.PAYME_CALLBACK_USER || 'Paycom';

function paymeError(id, code, message, data = null) {
  return { jsonrpc: '2.0', id, error: { code, message, data } };
}

function parsePaymeBasicAuth(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const [user, password] = decoded.split(':');
  return user === paymeCallbackUser && Boolean(paymeKey) && password === paymeKey;
}

function paymeAmountToUzs(amount) {
  const value = Number(amount);
  return Number.isFinite(value) ? Math.round(value / 100) : NaN;
}


const supabaseAdmin = supabaseUrl && supabaseAdminKey
  ? createClient(supabaseUrl, supabaseAdminKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

function getUserClient(token) {
  if (!supabaseUrl || !supabaseAnonKey || !token) return null;
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: 'Bearer ' + token } }
  });
}

app.use(cors({ origin: (requestOrigin, callback) => { if (!requestOrigin || allowedOrigins.includes('*') || allowedOrigins.includes(requestOrigin)) return callback(null, true); return callback(new Error('CORS_ORIGIN_NOT_ALLOWED')); } }));
app.use(express.json({ limit: '1mb' }));
app.use(express.static(process.cwd(), { index: 'index.html' }));

const requestBuckets = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = Number(process.env.RATE_LIMIT_PER_MINUTE || 30);
function rateLimit(req, res, next) {
  const key = req.headers.authorization || req.ip || 'anonymous';
  const now = Date.now();
  const bucket = requestBuckets.get(key) || { start: now, count: 0 };
  if (now - bucket.start >= RATE_WINDOW_MS) { bucket.start = now; bucket.count = 0; }
  bucket.count += 1; requestBuckets.set(key, bucket);
  if (bucket.count > RATE_MAX) return res.status(429).json({ error: 'RATE_LIMITED', message: 'Juda ko‘p so‘rov. Bir daqiqadan keyin qayta urinib ko‘ring.' });
  return next();
}
app.use('/api/', rateLimit);

function requireConfig(res) {
  if (!supabaseUrl || !supabaseAnonKey || !supabaseAdmin) {
    res.status(503).json({ error: 'SUPABASE_NOT_CONFIGURED', message: 'Supabase environment variables hali sozlanmagan.' });
    return false;
  }
  return true;
}

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

async function getUserFromBearer(req, res) {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'MISSING_BEARER_TOKEN', message: 'Authorization: Bearer <token> kerak.' });
    return null;
  }
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) {
    res.status(401).json({ error: 'INVALID_TOKEN', message: 'Token yaroqsiz yoki muddati tugagan.' });
    return null;
  }
  return data.user;
}

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'zenai-api',
    supabaseConfigured: Boolean(supabaseAdmin),
    aiProvider,
    aiConfigured: Boolean(aiApiKey && aiProviderSupported),
    aiProviderSupported
  });
});

app.get('/api/status', (_req, res) => {
  const supabaseReady = Boolean(supabaseAdmin && supabaseUrl && supabaseAnonKey);
  const aiReady = Boolean(aiApiKey && aiProviderSupported);
  const imageReady = Boolean(imageApiKey && imageProvider === 'openai-compatible');
  const videoReady = Boolean(videoApiKey && videoProvider === 'fal' && videoModel);
  const video3dReady = Boolean(video3dApiKey && video3dProvider === 'fal' && video3dModel);
  res.json({
    service: 'zenai',
    ready: supabaseReady && aiReady,
    modules: {
      chat: aiReady && supabaseReady,
      image: imageReady,
      video: videoReady,
      video3d: video3dReady,
      payments: paymentProvider === 'payme' && Boolean(paymeMerchantId && paymeKey && paymentCallbackUrl)
    },
    missing: [
      ...(!supabaseReady ? ['supabase'] : []),
      ...(!aiReady ? ['ai_provider'] : []),
      ...(!imageReady ? ['image_provider'] : []),
      ...(!videoReady ? ['video_provider'] : []),
      ...(!video3dReady ? ['3d_video_provider'] : []),
      ...(paymentProvider !== 'payme' || !paymeMerchantId || !paymeKey || !paymentCallbackUrl ? ['payment_provider'] : [])
    ]
  });
});

app.post('/api/billing/checkout', async (req, res) => {
  if (!requireConfig(res)) return;
  const user = await getUserFromBearer(req, res);
  if (!user) return;
  const plan = req.body?.plan || 'premium';
  if (plan !== 'premium') return res.status(400).json({ error: 'PLAN_NOT_SUPPORTED', message: 'Hozircha faqat PREMIUM tarifi mavjud.' });
  const db = getUserClient(getBearerToken(req));
  const orderId = 'ZENAI-' + user.id.slice(0, 8) + '-' + Date.now();
  const { error: insertError } = await db.from('payment_orders').insert({ id: orderId, user_id: user.id, provider: paymentProvider, plan: 'premium', amount_uzs: premiumPriceUzs, status: 'pending' });
  if (insertError) return res.status(500).json({ error: 'PAYMENT_ORDER_CREATE_FAILED', message: 'To‘lov buyurtmasini yaratib bo‘lmadi.', details: process.env.NODE_ENV === 'production' ? undefined : insertError.message });
  if (paymentProvider !== 'payme' || !paymeMerchantId || !paymeKey || !paymentCallbackUrl) {
    return res.status(503).json({ error: 'PAYMENT_PROVIDER_NOT_CONFIGURED', message: 'Payme merchant ID, maxfiy kalit va callback URL hali sozlanmagan. Buyurtma pending holatda saqlandi.', orderId });
  }
  const amountTiyin = premiumPriceUzs * 100;
  const checkoutPayload = 'm=' + paymeMerchantId + ';ac.order_id=' + orderId + ';a=' + amountTiyin;
  const checkoutToken = Buffer.from(checkoutPayload, 'utf8').toString('base64url');
  const checkoutUrl = 'https://checkout.paycom.uz/' + checkoutToken;
  return res.json({ orderId, plan: 'premium', amountUzs: premiumPriceUzs, checkoutUrl });
});

app.post('/api/payments/payme', async (req, res) => {
  const { id, method, params = {} } = req.body || {};
  if (!parsePaymeBasicAuth(req)) return res.status(401).json(paymeError(id ?? null, -32504, 'Unauthorized'));
  if (!paymentCallbackUrl || paymentProvider !== 'payme' || !paymeKey) return res.status(503).json(paymeError(id ?? null, -31050, 'Payment provider is not configured'));
  if (!supabaseAdmin) return res.status(503).json(paymeError(id ?? null, -31008, 'Database is not configured'));
  try {
    if (method === 'CheckPerformTransaction') {
      const amountUzs = paymeAmountToUzs(params.amount);
      const orderId = String(params.account?.order_id || '');
      const { data: order, error } = await supabaseAdmin.from('payment_orders').select('id, user_id, amount_uzs, status, plan').eq('id', orderId).maybeSingle();
      if (error || !order || order.status !== 'pending' || order.amount_uzs !== amountUzs) return res.json(paymeError(id, -31001, 'Order is invalid'));
      return res.json({ jsonrpc: '2.0', id, result: { allow: true } });
    }
    if (method === 'CreateTransaction') {
      const amountUzs = paymeAmountToUzs(params.amount);
      const orderId = String(params.account?.order_id || '');
      const providerPaymentId = String(params.id || '');
      const { data: order, error } = await supabaseAdmin.from('payment_orders').select('id, user_id, amount_uzs, status, provider_payment_id, provider_create_time').eq('id', orderId).maybeSingle();
      if (error || !order || order.amount_uzs !== amountUzs) return res.json(paymeError(id, -31001, 'Order is invalid'));
      if (order.status !== 'pending') return res.json(paymeError(id, -31008, 'Order is not pending'));
      if (order.provider_payment_id && order.provider_payment_id !== providerPaymentId) return res.json(paymeError(id, -31002, 'Transaction is already created'));
      if (order.provider_payment_id === providerPaymentId && order.provider_create_time) {
        return res.json({ jsonrpc: '2.0', id, result: { create_time: Number(order.provider_create_time), transaction: order.id, state: 1 } });
      }
      const createTime = Date.now();
      const { data: saved, error: updateError } = await supabaseAdmin
        .from('payment_orders')
        .update({ provider_payment_id: providerPaymentId, provider_create_time: createTime })
        .eq('id', order.id)
        .eq('status', 'pending')
        .is('provider_create_time', null)
        .select('provider_payment_id, provider_create_time')
        .maybeSingle();
      if (updateError) return res.json(paymeError(id, -31008, 'Could not save transaction'));
      if (saved) return res.json({ jsonrpc: '2.0', id, result: { create_time: Number(saved.provider_create_time), transaction: order.id, state: 1 } });
      const { data: current, error: readError } = await supabaseAdmin.from('payment_orders').select('provider_payment_id, provider_create_time, status').eq('id', order.id).maybeSingle();
      if (readError || !current || current.status !== 'pending' || current.provider_payment_id !== providerPaymentId || !current.provider_create_time) {
        return res.json(paymeError(id, -31002, 'Transaction state changed'));
      }
      return res.json({ jsonrpc: '2.0', id, result: { create_time: Number(current.provider_create_time), transaction: order.id, state: 1 } });
    }
    if (method === 'PerformTransaction') {
      const providerPaymentId = String(params.id || '');
      const { data: order, error } = await supabaseAdmin.from('payment_orders').select('id, user_id, amount_uzs, status, provider_payment_id').eq('provider_payment_id', providerPaymentId).maybeSingle();
      if (error || !order) return res.json(paymeError(id, -31003, 'Transaction not found'));
      // Payme Merchant API PerformTransaction sends only params.id.
      // Amount was validated in CheckPerformTransaction/CreateTransaction;
      // use the persisted order amount for the atomic activation RPC.
      const verifiedAmountUzs = order.amount_uzs;
      const { data: performTime, error: activationError } = await supabaseAdmin.rpc('activate_premium_from_payme', {
        p_provider_payment_id: providerPaymentId,
        p_amount_uzs: verifiedAmountUzs
      });
      if (activationError || !Number.isFinite(Number(performTime))) return res.json(paymeError(id, -31008, 'Could not atomically activate Premium'));
      return res.json({ jsonrpc: '2.0', id, result: { transaction: order.id, perform_time: Number(performTime), state: 2 } });
    }
    if (method === 'CancelTransaction') {
      const providerPaymentId = String(params.id || '');
      const { data: order, error: findError } = await supabaseAdmin.from('payment_orders').select('id, status').eq('provider_payment_id', providerPaymentId).maybeSingle();
      if (findError || !order) return res.json(paymeError(id, -31003, 'Transaction not found'));
      const { error } = await supabaseAdmin.from('payment_orders').update({ status: 'cancelled' }).eq('id', order.id).eq('status', 'pending');
      if (error) return res.json(paymeError(id, -31008, 'Could not cancel transaction'));
      return res.json({ jsonrpc: '2.0', id, result: { transaction: order.id, cancel_time: Date.now(), state: -1 } });
    }
    if (method === 'ChangePassword') return res.json({ jsonrpc: '2.0', id, result: { success: true } });
    return res.json(paymeError(id, -32601, 'Method not found'));
  } catch (error) {
    return res.status(500).json(paymeError(id ?? null, -31008, 'Internal payment error', process.env.NODE_ENV === 'production' ? null : error.message));
  }
});

app.get('/api/config', (_req, res) => {
  res.json({
    freeLimit: 250,
    premiumLimit: 1500,
    premiumPriceUzs: 29000,
    integrations: {
      auth: Boolean(supabaseAdmin),
      database: Boolean(supabaseAdmin),
      ai: Boolean(aiApiKey && aiProviderSupported),
      payments: paymentProvider === 'payme' && Boolean(paymeMerchantId && paymeKey && paymentCallbackUrl)
    }
  });
});

app.get('/api/me', async (req, res) => {
  if (!requireConfig(res)) return;
  const user = await getUserFromBearer(req, res);
  if (!user) return;
  const db = getUserClient(getBearerToken(req));
  const { data, error } = await db.from('profiles').select('id, plan, monthly_limit, usage_count, usage_month').eq('id', user.id).single();
  if (error) return res.status(500).json({ error: 'PROFILE_READ_FAILED', details: process.env.NODE_ENV === 'production' ? undefined : error.message });
  res.json({ user: { id: user.id, email: user.email }, profile: data });
});

app.post('/api/usage/reserve', async (req, res) => {
  if (!requireConfig(res)) return;
  const user = await getUserFromBearer(req, res);
  if (!user) return;
  const db = getUserClient(getBearerToken(req));
  const { data, error } = await db.rpc('reserve_usage', { p_user_id: user.id });
  if (error) return res.status(500).json({ error: 'USAGE_RESERVE_FAILED', details: process.env.NODE_ENV === 'production' ? undefined : error.message });
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.allowed) return res.status(429).json({ error: 'MONTHLY_LIMIT_REACHED', message: 'Oylik limit tugagan.', plan: row?.plan || null, remaining: 0 });
  res.json({ allowed: true, plan: row.plan, remaining: row.remaining });
});

app.post('/api/image', async (req, res) => {
  if (!requireConfig(res)) return;
  const user = await getUserFromBearer(req, res);
  if (!user) return;
  const { prompt } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'PROMPT_REQUIRED', message: 'prompt matni kerak.' });
  if (prompt.length > 4000) return res.status(413).json({ error: 'PROMPT_TOO_LONG', message: 'prompt 4000 belgidan oshmasin.' });
  if (!imageApiKey || imageProvider !== 'openai-compatible') {
    return res.status(503).json({ error: 'IMAGE_PROVIDER_NOT_CONFIGURED', message: 'Image AI uchun IMAGE_PROVIDER=openai-compatible va IMAGE_API_KEY sozlanishi kerak.' });
  }
  const db = getUserClient(getBearerToken(req));
  const reservation = await db.rpc('reserve_usage', { p_user_id: user.id });
  if (reservation.error) return res.status(500).json({ error: 'USAGE_RESERVE_FAILED', message: 'Limitni tekshirishda xatolik yuz berdi.' });
  const row = Array.isArray(reservation.data) ? reservation.data[0] : reservation.data;
  if (!row?.allowed) return res.status(429).json({ error: 'MONTHLY_LIMIT_REACHED', message: 'Oylik limit tugagan.', remaining: 0 });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), imageTimeoutMs);
  try {
    const response = await fetch(imageBaseUrl + '/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + imageApiKey },
      body: JSON.stringify({ model: imageModel, prompt: prompt.trim(), size: imageSize }),
      signal: controller.signal
    });
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : { error: { message: await response.text() } };
    if (!response.ok) throw new Error(payload?.error?.message || 'Image provider request failed');
    const item = payload?.data?.[0];
    const imageUrl = item?.url || (item?.b64_json ? 'data:image/png;base64,' + item.b64_json : '');
    if (!imageUrl) throw new Error('Image provider returned no image');
    return res.json({ imageUrl, remaining: row.remaining, plan: row.plan, provider: imageProvider, model: imageModel });
  } catch (error) {
    await supabaseAdmin.rpc('refund_usage', { p_user_id: user.id });
    return res.status(502).json({
      error: error?.name === 'AbortError' ? 'IMAGE_PROVIDER_TIMEOUT' : 'IMAGE_PROVIDER_FAILED',
      message: error?.name === 'AbortError' ? 'Image AI javobi juda sekin keldi. Limit qaytarildi.' : 'Image AI javobida xatolik. Limit qaytarildi.',
      details: process.env.NODE_ENV === 'production' ? undefined : error.message
    });
  } finally {
    clearTimeout(timeout);
  }
});

async function generateFalVideo({ apiKey, model, prompt, timeoutMs, maxWaitMs }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const submit = await fetch('https://queue.fal.run/' + model, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Key ' + apiKey },
      body: JSON.stringify({ prompt }),
      signal: controller.signal
    });
    const submitPayload = await submit.json().catch(() => ({}));
    if (!submit.ok || !submitPayload.request_id) throw new Error(submitPayload?.detail || submitPayload?.error || 'Video queue submit failed');
    const statusUrl = submitPayload.status_url;
    const responseUrl = submitPayload.response_url;
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const statusResponse = await fetch(statusUrl, { headers: { 'Authorization': 'Key ' + apiKey }, signal: controller.signal });
      const statusPayload = await statusResponse.json().catch(() => ({}));
      if (statusPayload.status === 'COMPLETED') {
        const resultResponse = await fetch(responseUrl, { headers: { 'Authorization': 'Key ' + apiKey }, signal: controller.signal });
        const result = await resultResponse.json().catch(() => ({}));
        const videoUrl = result?.video?.url || result?.video_url || result?.videos?.[0]?.url || result?.data?.video?.url || '';
        if (!videoUrl) throw new Error('Video provider returned no video URL');
        return videoUrl;
      }
      if (statusPayload.status === 'FAILED' || statusPayload.status === 'ERROR') throw new Error('Video provider job failed');
      await new Promise(resolve => setTimeout(resolve, videoPollMs));
    }
    throw new Error('Video provider job timed out');
  } finally {
    clearTimeout(timeout);
  }
}

async function handleVideoRequest({ req, res, apiKey, provider, model, errorPrefix }) {
  if (!requireConfig(res)) return;
  const user = await getUserFromBearer(req, res);
  if (!user) return;
  const { prompt } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'PROMPT_REQUIRED', message: 'prompt matni kerak.' });
  if (prompt.length > 4000) return res.status(413).json({ error: 'PROMPT_TOO_LONG', message: 'prompt 4000 belgidan oshmasin.' });
  if (!apiKey || provider !== 'fal' || !model) return res.status(503).json({ error: errorPrefix + '_NOT_CONFIGURED', message: 'Video AI uchun fal provider, model va API key sozlanishi kerak.' });
  const db = getUserClient(getBearerToken(req));
  const reservation = await db.rpc('reserve_usage', { p_user_id: user.id });
  if (reservation.error) return res.status(500).json({ error: 'USAGE_RESERVE_FAILED', message: 'Limitni tekshirishda xatolik yuz berdi.' });
  const row = Array.isArray(reservation.data) ? reservation.data[0] : reservation.data;
  if (!row?.allowed) return res.status(429).json({ error: 'MONTHLY_LIMIT_REACHED', message: 'Oylik limit tugagan.', remaining: 0 });
  try {
    const videoUrl = await generateFalVideo({ apiKey, model, prompt: prompt.trim(), timeoutMs: videoTimeoutMs, maxWaitMs: videoMaxWaitMs });
    return res.json({ videoUrl, remaining: row.remaining, plan: row.plan, provider, model });
  } catch (error) {
    await supabaseAdmin.rpc('refund_usage', { p_user_id: user.id });
    return res.status(502).json({ error: error?.name === 'AbortError' ? errorPrefix + '_TIMEOUT' : errorPrefix + '_FAILED', message: 'Video AI javobida xatolik. Limit qaytarildi.', details: process.env.NODE_ENV === 'production' ? undefined : error.message });
  }
}

app.post('/api/video', (req, res) => handleVideoRequest({ req, res, apiKey: videoApiKey, provider: videoProvider, model: videoModel, errorPrefix: 'VIDEO_PROVIDER' }));
app.post('/api/video3d', (req, res) => handleVideoRequest({ req, res, apiKey: video3dApiKey, provider: video3dProvider, model: video3dModel, errorPrefix: 'VIDEO3D_PROVIDER' }));

app.post('/api/chat', async (req, res) => {
  if (!requireConfig(res)) return;
  const user = await getUserFromBearer(req, res);
  if (!user) return;
  const { message } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'MESSAGE_REQUIRED', message: 'message matni kerak.' });
  if (message.length > 8000) return res.status(413).json({ error: 'MESSAGE_TOO_LONG', message: 'Xabar 8000 belgidan oshmasin.' });
  const db = getUserClient(getBearerToken(req));
  const reservation = await db.rpc('reserve_usage', { p_user_id: user.id });
  if (reservation.error) return res.status(500).json({ error: 'USAGE_RESERVE_FAILED', message: 'Limitni tekshirishda xatolik yuz berdi.', details: process.env.NODE_ENV === 'production' ? undefined : reservation.error.message });
  const row = Array.isArray(reservation.data) ? reservation.data[0] : reservation.data;
  if (!row?.allowed) return res.status(429).json({ error: 'MONTHLY_LIMIT_REACHED', message: 'Oylik limit tugagan.', remaining: 0 });
  if (!aiApiKey || !aiProviderSupported) {
    await supabaseAdmin.rpc('refund_usage', { p_user_id: user.id });
    return res.status(503).json({ error: 'AI_PROVIDER_NOT_CONFIGURED', message: 'AI provayder sozlanmagan yoki qo‘llab-quvvatlanmaydi. Limit qaytarildi.', remaining: row.remaining + 1 });
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), aiTimeoutMs);
  try {
    const response = await fetch(aiBaseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + aiApiKey },
      body: JSON.stringify({
        model: aiModel,
        messages: [
          { role: 'system', content: aiSystemPrompt },
          { role: 'user', content: message.trim() }
        ],
        temperature: 0.7,
        max_tokens: aiMaxTokens
      }),
      signal: controller.signal
    });
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : { error: { message: await response.text() } };
    if (!response.ok) throw new Error(payload?.error?.message || 'AI provider request failed');
    const reply = payload?.choices?.[0]?.message?.content || '';
    if (!reply) throw new Error('AI provider returned an empty response');
    return res.json({ reply, remaining: row.remaining, plan: row.plan, provider: aiProvider, model: aiModel });
  } catch (error) {
    await supabaseAdmin.rpc('refund_usage', { p_user_id: user.id });
    const messageText = error?.name === 'AbortError'
      ? 'AI provayder javobi juda sekin keldi. Limit qaytarildi.'
      : 'AI provayderdan javob olishda xatolik. Limit qaytarildi.';
    return res.status(502).json({ error: error?.name === 'AbortError' ? 'AI_PROVIDER_TIMEOUT' : 'AI_PROVIDER_FAILED', message: messageText, details: process.env.NODE_ENV === 'production' ? undefined : error.message });
  } finally {
    clearTimeout(timeout);
  }
});

app.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
app.listen(port, () => console.log('ZENAI API listening on :' + port));
