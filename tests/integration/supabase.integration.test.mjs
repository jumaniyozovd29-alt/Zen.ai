import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const configured = Boolean(url && anonKey && serviceKey);

test('Supabase integration: authenticated FREE limit and atomic Payme Premium activation', {
  skip: !configured ? 'SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (yoki eski SUPABASE_ANON_KEY), SUPABASE_SECRET_KEY (yoki eski SUPABASE_SERVICE_ROLE_KEY) kerak' : false
}, async t => {
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const email = `zenai-test-${randomUUID()}@example.invalid`;
  const password = `Z9!${randomUUID()}aA`;
  let userId;
  let orderId;

  t.after(async () => {
    if (orderId) await admin.from('payment_orders').delete().eq('id', orderId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  userId = created.data.user.id;

  const userClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const signedIn = await userClient.auth.signInWithPassword({ email, password });
  assert.ifError(signedIn.error);

  const profile = await admin.from('profiles').select('id, plan, monthly_limit, usage_count').eq('id', userId).single();
  assert.ifError(profile.error);
  assert.equal(profile.data.plan, 'free');
  assert.equal(profile.data.monthly_limit, 250);

  const reserve = await userClient.rpc('reserve_usage', { p_user_id: userId });
  assert.ifError(reserve.error);
  const reservation = Array.isArray(reserve.data) ? reserve.data[0] : reserve.data;
  assert.equal(reservation.allowed, true);
  assert.equal(reservation.remaining, 249);

  const clientRefundAttempt = await userClient.rpc('refund_usage', { p_user_id: userId });
  assert.ok(clientRefundAttempt.error, 'foydalanuvchi o‘z limitini o‘zi qaytara olmasligi kerak');
  const afterBlockedRefund = await admin.from('profiles').select('usage_count').eq('id', userId).single();
  assert.ifError(afterBlockedRefund.error);
  assert.equal(afterBlockedRefund.data.usage_count, 1);

  const serviceRefund = await admin.rpc('refund_usage', { p_user_id: userId });
  assert.ifError(serviceRefund.error);
  const afterServiceRefund = await admin.from('profiles').select('usage_count').eq('id', userId).single();
  assert.ifError(afterServiceRefund.error);
  assert.equal(afterServiceRefund.data.usage_count, 0);

  const wrongOwner = await userClient.rpc('reserve_usage', { p_user_id: randomUUID() });
  assert.ok(wrongOwner.error, 'boshqa foydalanuvchi nomidan limit band qilish rad etilishi kerak');

  const setNearLimit = await admin.from('profiles').update({ usage_count: 249 }).eq('id', userId);
  assert.ifError(setNearLimit.error);
  const lastFree = await userClient.rpc('reserve_usage', { p_user_id: userId });
  assert.ifError(lastFree.error);
  const lastFreeRow = Array.isArray(lastFree.data) ? lastFree.data[0] : lastFree.data;
  assert.equal(lastFreeRow.allowed, true);
  assert.equal(lastFreeRow.remaining, 0);
  const exhausted = await userClient.rpc('reserve_usage', { p_user_id: userId });
  assert.ifError(exhausted.error);
  const exhaustedRow = Array.isArray(exhausted.data) ? exhausted.data[0] : exhausted.data;
  assert.equal(exhaustedRow.allowed, false);
  assert.equal(exhaustedRow.remaining, 0);

  orderId = `ZENAI-IT-${randomUUID()}`;
  const providerPaymentId = `payme-it-${randomUUID()}`;
  const inserted = await admin.from('payment_orders').insert({
    id: orderId, user_id: userId, provider: 'payme', plan: 'premium',
    amount_uzs: 29000, status: 'pending',
    provider_payment_id: providerPaymentId, provider_create_time: Date.now()
  });
  assert.ifError(inserted.error);

  const activated = await admin.rpc('activate_premium_from_payme', {
    p_provider_payment_id: providerPaymentId, p_amount_uzs: 29000
  });
  assert.ifError(activated.error);
  assert.ok(Number.isFinite(Number(activated.data)) && Number(activated.data) > 0);

  const repeated = await admin.rpc('activate_premium_from_payme', {
    p_provider_payment_id: providerPaymentId, p_amount_uzs: 29000
  });
  assert.ifError(repeated.error);
  assert.equal(Number(repeated.data), Number(activated.data), 'takroriy callback avvalgi perform_time qiymatini qaytarishi kerak');

  const premium = await admin.from('profiles').select('plan, monthly_limit, premium_until').eq('id', userId).single();
  assert.ifError(premium.error);
  assert.equal(premium.data.plan, 'premium');
  assert.equal(premium.data.monthly_limit, 1500);
  assert.ok(Date.parse(premium.data.premium_until) > Date.now(), 'Premium muddati kelajakda bo‘lishi kerak');

  const resetForPremiumCheck = await admin.from('profiles').update({ usage_count: 0 }).eq('id', userId);
  assert.ifError(resetForPremiumCheck.error);
  const premiumReservation = await userClient.rpc('reserve_usage', { p_user_id: userId });
  assert.ifError(premiumReservation.error);
  const premiumRow = Array.isArray(premiumReservation.data) ? premiumReservation.data[0] : premiumReservation.data;
  assert.equal(premiumRow.allowed, true);
  assert.equal(premiumRow.remaining, 1499);

  const expirePremium = await admin.from('profiles').update({ premium_until: new Date(Date.now() - 60_000).toISOString() }).eq('id', userId);
  assert.ifError(expirePremium.error);
  const downgradedReservation = await userClient.rpc('reserve_usage', { p_user_id: userId });
  assert.ifError(downgradedReservation.error);
  const downgradedRow = Array.isArray(downgradedReservation.data) ? downgradedReservation.data[0] : downgradedReservation.data;
  assert.equal(downgradedRow.allowed, true);
  assert.equal(downgradedRow.plan, 'free');
  assert.equal(downgradedRow.remaining, 248);
  const downgradedProfile = await admin.from('profiles').select('plan, monthly_limit, premium_until').eq('id', userId).single();
  assert.ifError(downgradedProfile.error);
  assert.equal(downgradedProfile.data.plan, 'free');
  assert.equal(downgradedProfile.data.monthly_limit, 250);
  assert.equal(downgradedProfile.data.premium_until, null);

  const paidOrder = await admin.from('payment_orders').select('status, paid_at, perform_time').eq('id', orderId).single();
  assert.ifError(paidOrder.error);
  assert.equal(paidOrder.data.status, 'paid');
  assert.ok(paidOrder.data.paid_at);
  assert.equal(Number(paidOrder.data.perform_time), Number(activated.data));
});
