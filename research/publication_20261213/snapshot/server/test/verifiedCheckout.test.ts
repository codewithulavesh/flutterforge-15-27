import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { __resetPaymentLedgerForTests, getPaymentLedger } from '../paymentLedger.js';

const userId = 'c19efc52-2589-4945-85b8-fde9cb5312f7';
const order = {
  id: 'order_team',
  amount: 499900,
  currency: 'INR',
  status: 'paid',
  receipt: 'test-receipt',
  notes: { plan: 'team', period: 'monthly', user_id: userId },
};
const payment = {
  id: 'pay_team',
  order_id: order.id,
  amount: order.amount,
  currency: order.currency,
  status: 'captured',
  created_at: Math.floor(Date.now() / 1000) - 60,
};

test('checkout and webhook share the verified subscription RPC, and mismatches cannot record a subscription', async t => {
  const originalEnv = { ...process.env };
  const directory = await mkdtemp(join(tmpdir(), 'flutterforge-checkout-'));
  t.after(async () => {
    process.env = originalEnv;
    __resetPaymentLedgerForTests();
    await rm(directory, { recursive: true, force: true });
  });
  __resetPaymentLedgerForTests(join(directory, 'legacy.json'));
  Object.assign(process.env, {
    RAZORPAY_KEY_ID: 'test-key-id',
    RAZORPAY_KEY_SECRET: 'test-key-secret',
    RAZORPAY_WEBHOOK_SECRET: 'test-webhook-secret',
    SUPABASE_URL: 'https://supabase.example',
    SUPABASE_SERVICE_ROLE_KEY: 'test-server-key',
  });
  const { fulfillPayment, handleRazorpayWebhook } = await import('../razorpay.js');
  const records: unknown[] = [];
  let remotePayment = { ...payment };
  t.mock.method(globalThis, 'fetch', async (resource: string, init?: RequestInit) => {
    const url = new URL(resource);
    if (url.href === `https://api.razorpay.com/v1/orders/${order.id}`) return Response.json(order);
    if (url.href === `https://api.razorpay.com/v1/payments/${payment.id}`) return Response.json(remotePayment);
    assert.equal(url.href, 'https://supabase.example/rest/v1/rpc/record_verified_checkout');
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-server-key');
    records.push(JSON.parse(String(init?.body)));
    return Response.json({ ok: true, duplicate: records.length !== 1, applied: records.length === 1, balance: 800 });
  });

  const signature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!).update(`${order.id}|${payment.id}`).digest('hex');
  const input = { plan: 'team', orderId: order.id, paymentId: payment.id, signature };
  const fulfilled = await fulfillPayment(input);
  assert.equal(fulfilled.statusCode, 200);
  assert.equal(fulfilled.body.duplicate, false);
  assert.deepEqual(records[0], {
    p_user_id: userId, p_order_id: order.id, p_payment_id: payment.id, p_plan: 'team',
    p_period: 'monthly', p_amount_paise: order.amount, p_captured_at: new Date(payment.created_at * 1000).toISOString(),
    p_receipt: order.receipt,
  });

  const raw = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } }));
  const webhookSignature = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!).update(raw).digest('hex');
  const webhook = await handleRazorpayWebhook(raw, webhookSignature);
  assert.equal(webhook.statusCode, 200);
  assert.equal(webhook.body.duplicate, true);
  assert.deepEqual(records[1], records[0]);

  remotePayment = { ...payment, amount: 1 };
  assert.equal((await fulfillPayment(input)).statusCode, 400);
  remotePayment = { ...payment, order_id: 'order_other' };
  assert.equal((await fulfillPayment(input)).statusCode, 400);
  remotePayment = payment;
  assert.equal((await fulfillPayment({ ...input, plan: 'pro' })).statusCode, 400);
  assert.equal((await fulfillPayment({ ...input, signature: 'invalid' })).statusCode, 400);
  assert.equal(records.length, 2);

  await getPaymentLedger().grantOnce(payment.id, async () => ({ paymentId: payment.id, plan: 'team', userId, grantedAt: Date.now() }));
  assert.equal((await fulfillPayment(input)).body.duplicate, true);
  assert.equal(records.length, 2);
});
