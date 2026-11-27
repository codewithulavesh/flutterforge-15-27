/**
 * Razorpay Standard Checkout — order creation and payment verification.
 *
 * Security notes:
 * - KEY_ID goes to the browser (it's the public key); KEY_SECRET never does.
 * - The amount is always resolved on the SERVER from a plan table. Orders are
 *   plan-only: there is no raw/client-priced amount path, so a ₹1 checkout
 *   can never unlock a paid plan.
 * - On signature mismatch the payment is rejected and NOT marked paid.
 * - The database records a verified capture, the subscription and plan credits
 *   together. Checkout and webhook retries share the same payment record.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import { getPaymentLedger } from './paymentLedger.js';

const KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';

export function isRazorpayConfigured(): boolean {
  return Boolean(KEY_ID && KEY_SECRET);
}

/** Server-authoritative price table, in paise. Monthly / yearly-billed price. */
const PLAN_PRICES: Record<string, { monthly: number; yearly: number; label: string }> = {
  pro: { monthly: 199900, yearly: 159900, label: 'FlutterForge Pro' },   // ₹1,999 /mo · ₹1,599 yrly
  team: { monthly: 499900, yearly: 399900, label: 'FlutterForge Team' }, // ₹4,999 /mo · ₹3,999 yrly
};

const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export function isKnownPlan(plan: string): plan is 'pro' | 'team' {
  return plan === 'pro' || plan === 'team';
}

export interface CreateOrderInput {
  plan?: string;
  period?: string;
  userId?: string;
}

export interface OrderResult {
  statusCode: number;
  body: Record<string, unknown>;
}

export async function createOrder(input: CreateOrderInput): Promise<OrderResult> {
  if (!isRazorpayConfigured()) {
    return {
      statusCode: 503,
      body: { error: 'Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env.local.' },
    };
  }

  // Resolve server-side pricing — never the client's claim about the price.
  // Orders are plan-only by design: a client-priced ("custom amount") order
  // could never unlock a plan, so we don't offer one at all.
  const plan = (input.plan || '').toLowerCase();
  const period = (input.period || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';

  if (!plan) {
    return { statusCode: 400, body: { error: "Provide a plan ('pro'|'team' with optional period 'monthly'|'yearly')." } };
  }
  const entry = PLAN_PRICES[plan];
  if (!entry) {
    return { statusCode: 400, body: { error: `Unknown plan '${plan}'. Expected 'pro' or 'team'.` } };
  }
  const amount = entry[period];
  const currency = 'INR';

  const userId = String(input.userId || '').trim();
  if (!USER_ID_PATTERN.test(userId)) {
    return { statusCode: 400, body: { error: 'A valid userId (the signed-in Supabase user id) is required to create a plan order.' } };
  }

  const receipt = `rcpt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 40);

  try {
    const razorpay = new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET });
    const order = await razorpay.orders.create({
      amount,
      currency,
      receipt,
      payment_capture: 1,
      notes: {
        plan,
        period,
        user_id: userId,
      },
    } as never);

    return {
      statusCode: 200,
      body: {
        order_id: (order as { id: string }).id,
        amount: (order as { amount: number }).amount,
        currency: (order as { currency: string }).currency,
        plan,
        period,
      },
    };
  } catch (error) {
    const status = Number((error as { statusCode?: number; status_code?: number })?.statusCode
      ?? (error as { status_code?: number })?.status_code
      ?? 0);
    const description = String(
      (error as { error?: { description?: string }; message?: string })?.error?.description
        ?? (error as { message?: string })?.message
        ?? '',
    );
    console.error('[razorpay] create order failed:', status, description);

    if (status === 401) {
      return { statusCode: 401, body: { error: 'Razorpay authentication failed. Check RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET.' } };
    }
    return { statusCode: 500, body: { error: `Could not create Razorpay order${description ? `: ${description}` : '.'}` } };
  }
}

export function verifyPayment(input: {
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
}): OrderResult {
  if (!input.razorpay_order_id || !input.razorpay_payment_id || !input.razorpay_signature) {
    return {
      statusCode: 400,
      body: {
        success: false,
        error: 'razorpay_order_id, razorpay_payment_id and razorpay_signature are all required.',
      },
    };
  }

  if (!isRazorpayConfigured()) {
    return { statusCode: 503, body: { success: false, error: 'Razorpay is not configured on this deployment.' } };
  }

  // Razorpay signs `${order_id}|${payment_id}` with HMAC-SHA256(secret), hex digest.
  const expected = createHmac('sha256', KEY_SECRET)
    .update(`${input.razorpay_order_id}|${input.razorpay_payment_id}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(String(input.razorpay_signature), 'utf8');
  const match = expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);

  if (!match) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Signature verification failed — payment was NOT marked as paid.' },
    };
  }

  return { statusCode: 200, body: { success: true, payment_id: input.razorpay_payment_id } };
}

/* ─────────────────────────────────────────────────────────────
   Fulfillment + webhook — grant plan credits, server-side only
   ───────────────────────────────────────────────────────────── */

interface RazorpayOrder {
  id: string;
  status: string;
  amount: number;
  currency: string;
  receipt?: string;
  notes?: Record<string, string>;
}

type RazorpayPayment = Record<string, unknown>;

async function fetchRazorpayEntity<T>(kind: 'orders' | 'payments', id: string): Promise<T | null> {
  const auth = Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64');
  try {
    const res = await fetch(`https://api.razorpay.com/v1/${kind}/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Basic ${auth}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    return res.ok ? await res.json() as T : null;
  } catch {
    return null;
  }
}

async function recordCapturedOrder(
  order: RazorpayOrder,
  payment: RazorpayPayment,
  paymentId: string,
  requestedPlan?: 'pro' | 'team',
): Promise<OrderResult> {
  if (order.status !== 'paid' || payment.status !== 'captured') {
    return { statusCode: 409, body: { ok: false, error: 'The order payment has not settled.' } };
  }
  const plan = order.notes?.plan;
  const userId = order.notes?.user_id;
  const period = order.notes?.period;
  if (!plan || !isKnownPlan(plan) || (requestedPlan && plan !== requestedPlan) ||
      typeof userId !== 'string' || !USER_ID_PATTERN.test(userId) || (period !== 'monthly' && period !== 'yearly')) {
    return { statusCode: 400, body: { ok: false, error: 'The paid order does not carry the expected checkout details.' } };
  }
  const createdAt = payment.created_at;
  if (payment.id !== paymentId || payment.order_id !== order.id || payment.amount !== PLAN_PRICES[plan][period] ||
      payment.amount !== order.amount || order.currency !== 'INR' || payment.currency !== order.currency ||
      typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > (Date.now() + 60000) / 1000) {
    return { statusCode: 400, body: { ok: false, error: 'The captured payment does not match the paid order.' } };
  }

  // Retain replay protection for payments credited by a server version that
  // predates the database ledger. Existing active periods require reconciliation.
  const legacy = getPaymentLedger().get(paymentId);
  if (legacy) {
    if (legacy.userId !== userId || legacy.plan !== plan) {
      return { statusCode: 409, body: { ok: false, error: 'The payment conflicts with an existing grant.' } };
    }
    return { statusCode: 200, body: { ok: true, duplicate: true, plan, balance: null } };
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return { statusCode: 503, body: { ok: false, error: 'Subscription recording is unavailable on this deployment.' } };
  }
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/record_verified_checkout`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        p_user_id: userId,
        p_order_id: order.id,
        p_payment_id: paymentId,
        p_plan: plan,
        p_period: period,
        p_amount_paise: order.amount,
        p_captured_at: new Date(createdAt * 1000).toISOString(),
        p_receipt: order.receipt ?? null,
      }),
    });
    if (res.ok) {
      const result = await res.json() as { ok?: boolean; duplicate?: boolean; applied?: boolean; balance?: number };
      if (result.ok === true) {
        return { statusCode: 200, body: { ok: true, plan, balance: result.balance ?? null, duplicate: result.duplicate === true, applied: result.applied === true } };
      }
    }
  } catch { /* A retry will use the same database idempotency key. */ }
  return { statusCode: 502, body: { ok: false, error: 'Could not record the paid subscription. Retry fulfillment.' } };
}

export interface FulfillInput {
  plan?: string;
  orderId?: string;
  paymentId?: string;
  signature?: string;
}

/**
 * Server-authoritative fulfillment — re-verifies the signature locally,
 * re-fetches the order from Razorpay with Basic Auth, and only then grants
 * credits through the service-role RPC. A browser cannot abuse this as a
 * free-credit path.
 */
export async function fulfillPayment(input: FulfillInput): Promise<OrderResult> {
  const plan = (input.plan || '').toLowerCase();
  if (plan !== 'pro' && plan !== 'team') {
    return { statusCode: 400, body: { ok: false, error: "plan must be 'pro' or 'team'" } };
  }
  if (!input.orderId || !input.paymentId || !input.signature) {
    return { statusCode: 400, body: { ok: false, error: 'orderId, paymentId and signature are required' } };
  }

  const sig = verifyPayment({
    razorpay_order_id: input.orderId,
    razorpay_payment_id: input.paymentId,
    razorpay_signature: input.signature,
  });
  if (sig.statusCode !== 200) {
    return { statusCode: sig.statusCode, body: { ok: false, error: 'Signature verification failed' } };
  }

  const [order, payment] = await Promise.all([
    fetchRazorpayEntity<RazorpayOrder>('orders', input.orderId),
    fetchRazorpayEntity<RazorpayPayment>('payments', input.paymentId),
  ]);
  if (order?.id !== input.orderId || !payment) {
    return { statusCode: 502, body: { ok: false, error: 'Could not verify the order and payment with Razorpay.' } };
  }
  return recordCapturedOrder(order, payment, input.paymentId, plan);
}

/* ── Webhook ───────────────────────────────────────────────────────── */

const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';

/**
 * Razorpay webhook (payment.captured). Verifies the signature with
 * RAZORPAY_WEBHOOK_SECRET. Configure this in the Razorpay dashboard pointed
 * at your tunnel/hosting URL — see docs/CREDITS.md.
 */
export async function handleRazorpayWebhook(rawBody: Buffer, signature: string | undefined): Promise<OrderResult> {
  if (!WEBHOOK_SECRET) {
    return { statusCode: 501, body: { error: 'RAZORPAY_WEBHOOK_SECRET is not set on this engine.' } };
  }
  if (!signature) {
    return { statusCode: 400, body: { error: 'Missing x-razorpay-signature header.' } };
  }

  const expected = createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { statusCode: 400, body: { error: 'Webhook signature mismatch.' } };
  }

  let event: { event?: string; payload?: { payment?: { entity?: Record<string, unknown> } } };
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return { statusCode: 400, body: { error: 'Webhook body is not valid JSON.' } };
  }

  if (event?.event !== 'payment.captured') {
    return { statusCode: 200, body: { ok: true, note: `ignored event ${event?.event}` } };
  }

  const entity = event.payload?.payment?.entity;
  if (!entity) {
    return { statusCode: 200, body: { ok: true, note: 'payment entity missing, nothing granted' } };
  }
  if (String(entity.status || '').toLowerCase() !== 'captured') {
    return { statusCode: 200, body: { ok: true, note: `payment status is '${String(entity.status)}', not captured; nothing granted` } };
  }

  const paymentId = entity.id;
  const orderId = entity.order_id;
  if (typeof paymentId !== 'string' || !paymentId || typeof orderId !== 'string' || !orderId) {
    return { statusCode: 200, body: { ok: true, note: 'Capture without checkout identifiers ignored.' } };
  }
  const order = await fetchRazorpayEntity<RazorpayOrder>('orders', orderId);
  if (order?.id !== orderId) {
    return { statusCode: 502, body: { ok: false, error: 'Could not verify the order with Razorpay.' } };
  }
  return recordCapturedOrder(order, entity, paymentId);
}
