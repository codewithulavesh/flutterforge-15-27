-- Record a verified capture, its subscription and its credit grant together.
-- Checkout and payment.captured can arrive concurrently or on separate hosts.
CREATE OR REPLACE FUNCTION public.record_verified_checkout(
  p_user_id uuid,
  p_order_id text,
  p_payment_id text,
  p_plan text,
  p_period text,
  p_amount_paise bigint,
  p_captured_at timestamptz,
  p_receipt text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  recorded public.payments%ROWTYPE;
  subscription public.subscriptions%ROWTYPE;
  latest_capture timestamptz;
  period_end_at timestamptz;
  credits json;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF p_captured_at IS NULL OR p_captured_at > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'invalid_capture_time' USING ERRCODE = '22023';
  END IF;

  -- Serialize distinct orders for one account before applying plan changes.
  PERFORM 1 FROM auth.users WHERE id = p_user_id FOR UPDATE;
  SELECT max(paid_at) INTO latest_capture FROM public.payments WHERE user_id = p_user_id AND status = 'paid';

  INSERT INTO public.payments (user_id, razorpay_order_id, razorpay_payment_id, plan, period,
    amount_paise, currency, status, signature_verified, receipt, paid_at)
  VALUES (p_user_id, p_order_id, p_payment_id, p_plan, p_period,
    p_amount_paise, 'INR', 'paid', true, p_receipt, p_captured_at)
  ON CONFLICT (razorpay_order_id) DO NOTHING
  RETURNING * INTO recorded;

  IF recorded.id IS NULL THEN
    SELECT * INTO recorded FROM public.payments WHERE razorpay_order_id = p_order_id;
    IF recorded.razorpay_payment_id IS DISTINCT FROM p_payment_id
      OR recorded.user_id IS DISTINCT FROM p_user_id OR recorded.plan IS DISTINCT FROM p_plan
      OR recorded.period IS DISTINCT FROM p_period OR recorded.amount_paise IS DISTINCT FROM p_amount_paise
      OR recorded.status IS DISTINCT FROM 'paid' THEN
      RAISE EXCEPTION 'payment_record_mismatch' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('ok', true, 'duplicate', true);
  END IF;

  period_end_at := p_captured_at + CASE WHEN p_period = 'yearly' THEN interval '1 year' ELSE interval '1 month' END;
  IF period_end_at <= now() OR latest_capture >= p_captured_at THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', false, 'applied', false);
  END IF;

  INSERT INTO public.subscriptions (user_id, plan, status, period_start, period_end)
  VALUES (p_user_id, p_plan, 'active', p_captured_at, period_end_at)
  ON CONFLICT (user_id) WHERE status = 'active' DO UPDATE
    SET plan = EXCLUDED.plan,
        period_start = EXCLUDED.period_start,
        period_end = EXCLUDED.period_end,
        cancel_at_period_end = false
    WHERE public.subscriptions.period_start < EXCLUDED.period_start
  RETURNING * INTO subscription;
  IF subscription.id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', false, 'applied', false);
  END IF;

  UPDATE public.profiles SET plan = p_plan WHERE id = p_user_id;
  credits := public.grant_plan_credits(p_user_id, p_plan, 0);
  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'applied', true, 'balance', credits -> 'balance');
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_checkout(uuid, text, text, text, text, bigint, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_checkout(uuid, text, text, text, text, bigint, timestamptz, text)
  TO service_role;
