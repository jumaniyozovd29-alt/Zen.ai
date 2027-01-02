import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [server, schema, appHtml] = await Promise.all([
  readFile(new URL('../server.js', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'),
  readFile(new URL('../app.html', import.meta.url), 'utf8')
]);

test('tariflar server va schema bilan mos', () => {
  assert.match(server, /freeLimit:\s*250/);
  assert.match(server, /premiumLimit:\s*1500/);
  assert.match(server, /premiumPriceUzs\s*=\s*29000/);
  assert.match(schema, /monthly_limit integer not null default 250 check \(monthly_limit in \(250,1500\)\)/);
});

test('oylik limit faqat autentifikatsiyalangan egasi uchun band qilinadi', () => {
  assert.match(schema, /auth\.uid\(\) <> p_user_id/);
  assert.match(schema, /usage_month <> v_month/);
  assert.match(schema, /for update/);
  assert.match(schema, /grant execute on function public\.reserve_usage\(uuid\) to authenticated/);
});

test('Payme Premium aktivlashtirish atomik RPC orqali bajariladi', () => {
  assert.match(server, /rpc\('activate_premium_from_payme'/);
  assert.match(schema, /create (?:or replace )?function public\.activate_premium_from_payme/);
  assert.match(schema, /v_order\.status <> 'pending'/);
  assert.match(schema, /set status = 'paid', paid_at = now\(\)/);
  assert.match(schema, /grant execute on function public\.activate_premium_from_payme\(text, integer\) to service_role/);
});

test('Payme narxi serverda qat’iy tekshiriladi', () => {
  assert.match(server, /const premiumPriceUzs = 29000/);
  assert.match(schema, /p_amount_uzs <> 29000/);
});

test('frontendda barcha AI modullari va Premium checkout mavjud', () => {
  for (const route of ['/api/image', '/api/video', '/api/video3d', '/api/chat', '/api/billing/checkout']) {
    assert.ok(server.includes(route), `Backend route topilmadi: ${route}`);
  }
  assert.match(appHtml, /buyPremium/);
});


test('Payme CreateTransaction timestamp is persisted and reused on retries', () => {
  assert.match(schema, /provider_create_time bigint/);
  assert.match(server, /provider_create_time/);
  assert.match(server, /\.is\('provider_create_time', null\)/);
  assert.match(server, /Transaction state changed/);
  assert.doesNotMatch(server, /create_time: Date\.now\(\), transaction: order\.id/);
});

test('Payme retry query reads the persisted creation timestamp', () => {
  assert.match(server, /select\('id, user_id, amount_uzs, status, provider_payment_id, provider_create_time'\)/);
});


test('Payme SQL function uses matching PostgreSQL dollar delimiters', () => {
  assert.ok(schema.includes('\nas $$\ndeclare'));
  assert.ok(schema.includes('\nend;\n$$;'));
  assert.ok(!schema.includes('\nas $\ndeclare'));
});


test('limit refund is service-role only; clients cannot refund their own usage', () => {
  assert.match(schema, /auth\.role\(\) <> 'service_role'/);
  assert.match(schema, /revoke all on function public\.refund_usage\(uuid\) from public, anon, authenticated/);
  assert.match(schema, /grant execute on function public\.refund_usage\(uuid\) to service_role/);
  assert.match(server, /supabaseAdmin\.rpc\('refund_usage'/);
  assert.doesNotMatch(server, /db\.rpc\('refund_usage'/);
});


test('Payme PerformTransaction accepts protocol request containing only transaction id', () => {
  const start = server.indexOf("if (method === 'PerformTransaction')");
  const end = server.indexOf("if (method === 'CancelTransaction')", start);
  assert.ok(start >= 0 && end > start, 'PerformTransaction handler topilmadi');
  const handler = server.slice(start, end);
  assert.match(handler, /p_amount_uzs:\s*verifiedAmountUzs/);
  assert.match(handler, /const verifiedAmountUzs = order\.amount_uzs/);
  assert.doesNotMatch(handler, /params\.amount/);
});


test('Supabase yangi publishable/secret kalit nomlarini qo‘llaydi va eski nomlar bilan moslikni saqlaydi', () => {
  assert.match(server, /SUPABASE_PUBLISHABLE_KEY \|\| process\.env\.SUPABASE_ANON_KEY/);
  assert.match(server, /SUPABASE_SECRET_KEY \|\| process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
});


test('Premium muddati bir oyga uzaytiriladi va tugaganda FREE tarifga qaytadi', () => {
  assert.match(schema, /premium_until timestamptz/);
  assert.match(schema, /premium_until = greatest\(coalesce\(premium_until, now\(\)\), now\(\)\) \+ interval '1 month'/);
  assert.match(schema, /premium_until <= now\(\)/);
  assert.match(schema, /set plan = 'free', monthly_limit = 250, premium_until = null/);
});
